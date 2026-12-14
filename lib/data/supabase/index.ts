"use client";
import { lockedRetryDelay } from "./lockRetry";
import { settlePoker, clearPokerSessionOperations, type PokerRequest } from "../sharedPoker";

import { loadWorkspaceMembers } from "../../workspaces";
import { profileSaves } from "../profileSaves";
import type { Member, Task } from "../../types";
const withOwnEdits = (startedAt: number, members: Member[]) => members.map((m) => (m.id === userId ? profileSaves.overlay(m, startedAt) : m));
import { workspaceScope, bindWorkspaceScope, clearWorkspaceScope, scopeRecordSteps } from "../workspaceScope";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseBrowser } from "../../supabase/client";
import { emptyState } from "../empty";
import { RETRY_SAVE, type OfficeRepository, type OfficeSnapshot, type RemoteHost } from "../repository";
import { accountRepository } from "../account";
import { forgetKeyReads, supabaseKeyServer } from "../../crypto/supabase-server";
import { IdentityChangedError, reconcileGrants } from "../../crypto/projectKeys";
import { browserPins, cryptoCtx, keyring, projectKeys, refreshKeys, resetKeys, supabaseGrantServer, useIdentityAlerts } from "../../crypto/runtime";
import { decryptRows, encryptRow, type CorruptRow } from "./codec";
import { bindPolicyUser, policyCheckpoint, hasEncryptedProjectCheckpoint, commitTrustedProject, settleProjectTransition, type PendingProjectTransition, verifyContentTombstones, verifyContentSnapshot, assertProjectWriteAuthority } from "../../crypto/runtime";
import { recoverOperations, withSessionOperations } from "../../crypto/operationRecovery";
import { CommittedChildren } from "./committedChildren";
import { migratePolicyCheckpoints } from "../../crypto/runtime";
import { encryptText } from "../../crypto/aead";
import { policyMatches } from "../../crypto/projectPolicy";
import { isSupervisorOf } from "../../roles";
import { HiddenDeleteError, hiddenDeleteFailureCode, planHiddenDeletion, type HiddenDeleteFailure, type HiddenDeleteFailureCode, type HiddenItem } from "../../hiddenItems";
import { workspaceOperationJournal } from "../../crypto/keystore";
import { isDefinitiveRejection } from "../../crypto/operationErrors";
import { codedError, isConflict } from "../../errors";
import { acceptedRevisions, addedRows, diffById, mergeRemote, mergeTasks } from "./merge";
import { CapacityEchoGuard, capacityChanges } from "./capacity";
import { emptyRows, RowStore, TABLES, type RtEvent, type TableName } from "./rowstore";
import { useLoadState } from "../loadState";
import { remapLegacyIds, validateLegacyImport } from "./legacy";
import {
  activityRow,
  capacityRows,
  commentRow,
  linkRows,
  meetingRow,
  memberRows,
  nudgeRow,
  participantRows,
  projectPatch,
  projectRow,
  sprintRow,
  subtaskRows,
  taskRow,
  type RemoteRows,
  type Row,
  type SyncedData,
} from "./mappers";
import { SAVE_SESSION_REQUIRED, SyncError, syncErrorKindOf, type SyncErrorKind, useSyncStatus } from "./status";
import { routeChange, STALE, type ChangePayload } from "./realtime";
import { advanceCursor, canSyncIncrementally, incrementalFrom, mergeActivity } from "./activitySync";
import { hasEncryptedProject, parseFingerprints, settleFingerprints, unchangedTables, type Fingerprints } from "./fingerprintSync";

const SYNC_KEYS = ["projects", "sprints", "tasks", "comments", "activity", "nudges", "meetings"] as const;
const PAGE = 1000;
const CHUNK = 200;

let userId: string | null = null;
const STALE_RETRIES = 2;
let staleRetries = 0;
let retryAfterRefresh = false;
const removedTaskIds = new Set<string>();
let base: SyncedData = emptyBase();
let queue: Promise<unknown> = Promise.resolve();
let recordBatch:Row[]|null=null;
const plainProjectWrites = new Map<string, { operationId: string; payload: Row }>();
const recordOperations = withSessionOperations(workspaceOperationJournal, kind => `${workspaceScope().workspaceId}/${kind}`);
const committedChildren=new CommittedChildren();
const childRows=(table:"subtasks"|"task_links",taskId:string)=>committedChildren.rows(table,taskId,store.rows);
let workspaceEpoch = 0;
const assertWorkspace = (epoch: number) => {
  if (!userId || epoch !== workspaceEpoch) throw new Error("Session changed; previous operation cancelled");
};

function emptyBase(): SyncedData {
  return { projects: [], sprints: [], tasks: [], comments: [], activity: [], nudges: [], meetings: [] };
}

export function bindSupabaseWorkspace(id: string, workspaceId: string, isDefault = false) {
  let previousWorkspace: string | null = null;
  try { previousWorkspace = workspaceScope().workspaceId; } catch {}
  bindWorkspaceScope(id, workspaceId, isDefault);
  bindPolicyUser(id);
  if (userId !== id || previousWorkspace !== workspaceId) {
    base = emptyBase();
    resetKeys();
    resetLoaded();
  }
  userId = id;
}

function resetLoaded() {
  workspaceEpoch++;
  removedTaskIds.clear();
  staleRetries = 0;
  retryAfterRefresh = false;
  useSyncStatus.setState({ saveSessionBlocked: false });
  useSyncStatus.getState().dismissDeletedTaskDrafts();
  useSyncStatus.getState().dismissOverlaps();
  profileSaves.clear();
  baseRevisions.clear();
  committedChildren.clear();
  plainProjectWrites.clear();
  recordOperations.clearSession();
  clearPokerSessionOperations();
  store.clear();
  loaded = new Set();
  restLoad = null;
  activityCursor = null;
  activityFullAt = 0;
  fingerprints = null;
  lastRaw = {};
  closeChannel();
  useLoadState.getState().set("idle");
}

export function unbindSupabaseWorkspace() {
  bindPolicyUser(null);
  userId = null;
  resetKeys();
  clearWorkspaceScope();
  base = emptyBase();
  resetLoaded();
}

const client = () => supabaseBrowser() as unknown as SupabaseClient;
const revisionTables = new Set(["projects", "tasks", "sprints", "subtasks", "task_links", "comments", "activity", "nudges", "meetings"]);
const baseRevisions = new Map<string, number>();
const recordRevisions = (rows: Partial<RemoteRows>) => {
  for (const [table, values] of Object.entries(rows)) if (revisionTables.has(table)) {
    for (const row of values) baseRevisions.set(`${table}:${row.id}`, Number(row.revision ?? 1));
  }
};
const me = () => {
  if (!userId) throw new Error("No account is connected to sync");
  return userId;
};

const lastSeenKey = () => `office-lastseen-v2:${userId}:${workspaceScope().workspaceId}`;
const readLastSeen = (): Record<string, string> => {
  try {
    return JSON.parse(window.localStorage.getItem(lastSeenKey()) ?? (workspaceScope().isDefault ? window.localStorage.getItem(`office-lastseen-v1:${userId}`) : null) ?? "{}") as Record<string, string>;
  } catch {
    return {};
  }
};

const ORDER: Record<keyof RemoteRows, string[]> = {
  projects: ["id"],
  project_members: ["project_id", "user_id"],
  sprints: ["id"],
  sprint_capacity: ["sprint_id", "user_id"],
  tasks: ["id"],
  subtasks: ["id"],
  task_links: ["id"],
  comments: ["id"],
  activity: ["id"],
  nudges: ["id"],
  meetings: ["id"],
  meeting_participants: ["meeting_id", "user_id"],
};

async function selectAll(sb: SupabaseClient, table: keyof RemoteRows): Promise<Row[]> {
  const out: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    let q = sb.from(table).select("*").eq("workspace_id", workspaceScope().workspaceId);
    for (const col of ORDER[table]) q = q.order(col);
    const { data, error } = await q.range(from, from + PAGE - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...(data as Row[]));
    if (!data || data.length < PAGE) return out;
  }
}


const CORE_TABLES: TableName[] = ["projects", "project_members", "sprints", "sprint_capacity", "tasks", "subtasks", "task_links"];
const REST_TABLES: TableName[] = ["comments", "activity", "nudges", "meetings", "meeting_participants"];
const CORE_KEYS = ["projects", "sprints", "tasks"] as const;

const store = new RowStore();
let loaded = new Set<(typeof SYNC_KEYS)[number]>();
let restLoad: Promise<void> | null = null;
let activityCursor: string | null = null;
let activityFullAt = 0;
// Fingerprints taken just before the fetch that produced lastRaw (null after a full reload), and that fetch's rows.
let fingerprints: Fingerprints | null = null;
let lastRaw: Partial<RemoteRows> = {};

async function fetchTables(tables: TableName[]): Promise<Partial<RemoteRows>> {
  const sb = client();
  const results = await Promise.all(tables.map((t) => selectAll(sb, t)));
  return Object.fromEntries(tables.map((t, i) => [t, results[i]])) as Partial<RemoteRows>;
}
async function loadTombstones() {
  for(let from=0;;from+=PAGE) {
    const {data,error}=await client().from("content_tombstones").select("*").eq("workspace_id", workspaceScope().workspaceId).order("id").range(from,from+PAGE-1);
    if(error) throw codedError(error);
    await verifyContentTombstones(data as Row[]);
    if(data.length<PAGE) return;
  }
}

let keyLoadFailed = false;
const loadKeys = () => refreshKeys(me()).then(
  (r) => { keyLoadFailed = false; return r; },
  (e) => { keyLoadFailed = true; console.warn("[e2ee] Failed to load project keys", e); },
);


const hiddenTaskIds = (corrupt: { table: string; id: string }[]) => corrupt.filter((c) => c.table === "tasks").map((c) => c.id);
const replaceCorrupt = (rows: CorruptRow[]) => useSyncStatus.getState().setHidden(rows);
const addCorrupt = (rows: CorruptRow[]) => useSyncStatus.getState().addHidden(rows);

async function loadCore(): Promise<void> {
  const epoch = workspaceEpoch;
  const restFetch = fetchTables(REST_TABLES);
  restFetch.catch(() => undefined);
  // Own account keys are needed again later (grant reconcile); the 3 s read cache shares this request, taking a round trip off that path.
  void supabaseKeyServer().getUserKeys(me()).catch(() => undefined);
  const [core] = await Promise.all([fetchTables(CORE_TABLES), loadKeys()]);
  assertWorkspace(epoch);
  await loadTombstones();
  await verifyContentSnapshot(core);
  recordRevisions(core);
  const dec = await decryptRows({ ...emptyRows(), ...core } as RemoteRows, projectKeys);
  assertWorkspace(epoch);
  const pick = (t: TableName) => [t, dec.rows[t]] as const;
  store.replace({ ...emptyRows(), ...Object.fromEntries(CORE_TABLES.map(pick)) }, dec.locked, hiddenTaskIds(dec.corrupt));
  replaceCorrupt(dec.corrupt);
  loaded = new Set(CORE_KEYS);
  restLoad = finishRest(restFetch);
}

async function finishRest(restFetch: Promise<Partial<RemoteRows>>): Promise<void> {
  const epoch = workspaceEpoch;
  const rest = await restFetch;
  assertWorkspace(epoch);
  await verifyContentSnapshot({...rest,projects:store.rows.projects});
  recordRevisions(rest);
  const known = new Set(store.rows.tasks.map((t) => t.id as string));
  const dec = await decryptRows({ ...emptyRows(), projects: store.rows.projects, project_members: store.rows.project_members, tasks: store.rows.tasks, comments: rest.comments ?? [], activity: rest.activity ?? [], nudges: rest.nudges ?? [], meetings: rest.meetings ?? [] }, projectKeys, ["comments", "activity", "nudges", "meetings"]);
  const visible = (rows: Row[]) => rows.filter((r) => known.has(r.task_id as string));
  assertWorkspace(epoch);
  store.load({ comments: visible(dec.rows.comments), activity: visible(dec.rows.activity), nudges: visible(dec.rows.nudges), meetings: dec.rows.meetings, meeting_participants: rest.meeting_participants ?? [] }, [], []);
  addCorrupt(dec.corrupt);
  loaded = new Set(SYNC_KEYS);
}

async function fetchActivity(encryptedProjects: string[], since: string | null): Promise<Row[]> {
  const sb = client(), scope = workspaceScope().workspaceId, out: Row[] = [];
  const page = async (build: (q: any) => any) => {
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await build(sb.from("activity")).range(from, from + PAGE - 1);
      if (error) throw new Error(`activity: ${error.message}`);
      out.push(...(data as Row[]));
      if (!data || data.length < PAGE) return;
    }
  };
  if (since === null) { await page((t) => t.select("*").eq("workspace_id", scope).order("id")); return out; }
  await page((t) => t.select("*").eq("workspace_id", scope).gte("synced_at", since).order("id"));
  // Encrypted projects keep the full read every refresh: it feeds the missing-record integrity check.
  if (encryptedProjects.length) {
    const before = out.length;
    try {
      await page((t) => t.select("*, tasks!inner(project_id)").eq("workspace_id", scope).in("tasks.project_id", encryptedProjects).order("id"));
    } catch {
      out.length = 0; // the filtered read failed: fall back to the complete read so the integrity check still sees every row
      return fetchActivity(encryptedProjects, null);
    }
    for (let i = before; i < out.length; i++) delete (out[i] as Row).tasks;
  }
  return out;
}

async function reloadAll(allowIncremental = false): Promise<void> {
  const epoch = workspaceEpoch;
  const incremental = allowIncremental && loaded.has("activity") && canSyncIncrementally(activityCursor, activityFullAt, Date.now());
  // Fingerprints first, then the fetch: see fingerprintSync.ts. Encrypted workspaces always re-read everything.
  const next = incremental ? await readFingerprints() : null;
  assertWorkspace(epoch);
  const skip = hasEncryptedProject(lastRaw.projects as Row[] | undefined) ? new Set<string>() : unchangedTables(fingerprints, next, TABLES, (t) => lastRaw[t as TableName] !== undefined);
  const [fetched] = await Promise.all([
    fetchTables(incremental ? TABLES.filter((t) => t !== "activity" && !skip.has(t)) : TABLES),
    loadKeys(),
  ]);
  const raw: Partial<RemoteRows> = { ...fetched };
  for (const t of skip) if (t !== "activity") (raw as Record<string, unknown>)[t] = lastRaw[t as TableName];
  if (skip.size && hasEncryptedProject(raw.projects as Row[] | undefined)) {
    // A project became encrypted since the last read: re-read what was skipped.
    Object.assign(raw, await fetchTables([...skip].filter((t) => t !== "activity") as TableName[]));
    skip.clear();
  }
  let existingActivity: Row[] = [];
  if (incremental) {
    const encrypted = ((raw.projects ?? []) as Row[]).filter((p) => p.encrypted).map((p) => p.id as string);
    existingActivity = store.rows.activity;
    raw.activity = skip.has("activity") ? [] : await fetchActivity(encrypted, incrementalFrom(activityCursor as string));
  }
  const fetchedTables = new Set<string>(TABLES.filter((t) => !skip.has(t)));
  const after = next && fetchedTables.size ? await readFingerprints() : next;
  await loadTombstones();
  await verifyContentSnapshot(raw);
  const dec = await decryptRows(raw as RemoteRows, projectKeys);
  assertWorkspace(epoch);
  if (incremental) dec.rows.activity = mergeActivity(existingActivity, dec.rows.activity, dec.rows.tasks, new Set(((raw.projects ?? []) as Row[]).filter((p) => p.encrypted).map((p) => p.id as string)));
  else { activityCursor = advanceCursor(null, (raw.activity ?? []) as Row[]); activityFullAt = Date.now(); }
  if (incremental) activityCursor = advanceCursor(activityCursor, (raw.activity ?? []) as Row[]) ?? activityCursor;
  store.replace(dec.rows, dec.locked, hiddenTaskIds(dec.corrupt));
  replaceCorrupt(dec.corrupt);
  loaded = new Set(SYNC_KEYS);
  lastRaw = Object.fromEntries(TABLES.filter((t) => t !== "activity").map((t) => [t, raw[t]])) as Partial<RemoteRows>;
  fingerprints = settleFingerprints(next, after, fetchedTables);
}

/** The server's per-table fingerprints, or null (function not deployed, bad answer, network): then nothing is skipped. */
async function readFingerprints(): Promise<Fingerprints | null> {
  try {
    const { data, error } = await client().rpc("sync_fingerprints", { w: workspaceScope().workspaceId });
    return error ? null : parseFingerprints(data, TABLES);
  } catch { return null; }
}

const REVISIONED = ["projects", "tasks", "sprints", "nudges", "meetings"] as const;

function mergeIntoHost(host: RemoteHost) {
  const data = store.toData();
  const local = host.getLocal();
  const patch: Partial<OfficeSnapshot> = {};
  const nextBase = { ...base };
  const drafts: Task[] = [];
  for (const key of SYNC_KEYS) {
    if (!loaded.has(key)) continue;
    const result = key === "tasks" ? mergeTasks(local.tasks, base.tasks, data.tasks, (task) => drafts.push(task))
      : mergeRemote(local[key] as { id: string }[], base[key] as { id: string }[], data[key] as { id: string }[]);
    const { merged, base: nb } = result;
    if (key === "sprints" && result.overlaps.length) useSyncStatus.setState({ sprintConflict: true });
    if (key === "tasks" && result.overlaps.length) {
      const keys = new Map(data.tasks.map((task) => [task.id, task.key]));
      useSyncStatus.getState().addOverlaps(result.overlaps.map((id) => keys.get(id) ?? id));
    }
    (nextBase as Record<string, unknown>)[key] = nb;
    if (merged !== local[key]) (patch as Record<string, unknown>)[key] = merged;
  }
  if (loaded.has("tasks")) {
    const remoteIds = new Set(data.tasks.map((task) => task.id));
    for (const id of remoteIds) removedTaskIds.delete(id);
    const hiddenIds = new Set(useSyncStatus.getState().hidden.filter((item) => item.table === "tasks").map((item) => item.id));
    const projectIds = new Set(data.projects.filter((p) => !p.locked).map((p) => p.id));
    for (const task of base.tasks) {
      if (!remoteIds.has(task.id) && !hiddenIds.has(task.id) && projectIds.has(task.projectId)) removedTaskIds.add(task.id);
    }
    const recoverable = drafts.filter((task) => removedTaskIds.has(task.id) ||
      (remoteIds.has(task.id) && projectIds.has(task.projectId) && !hiddenIds.has(task.id)));
    if (recoverable.length) useSyncStatus.getState().addDeletedTaskDrafts(recoverable);
  }
  base = nextBase;
  const observed = acceptedRevisions(REVISIONED, nextBase as unknown as Record<string, readonly { id: string }[]>, data as unknown as Record<string, readonly { id: string }[]>, store.rows as unknown as Record<string, readonly Row[]>);
  for (const [key, revision] of observed.revisions) baseRevisions.set(key, revision);
  recordRevisions({ subtasks: observed.subtasks, task_links: store.rows.task_links });
  if (Object.keys(patch).length) host.apply(patch);
}

async function chunked<T>(rows: T[], run: (part: T[]) => PromiseLike<{ error: { message: string } | null }>) {
  for (let i = 0; i < rows.length; i += CHUNK) {
    const { error } = await run(rows.slice(i, i + CHUNK));
    if (error) throw codedError(error);
  }
}

async function insertNew(sb: SupabaseClient, table: string, rows: Row[]) {
  if(recordBatch) {recordBatch.push(...rows.map(row=>({table,action:"insert",row})));return;}
  for (let i = 0; i < rows.length; i += CHUNK) {
    const part = rows.slice(i, i + CHUNK);
    const { error } = await sb.from(table).insert(part);
    if (!error) continue;
    if (error.code !== "23505") throw codedError(error);
    for (const row of part) {
      const one = await sb.from(table).insert(row);
      if (one.error && one.error.code !== "23505") throw new Error(one.error.message);
    }
  }
}

async function updateEach(sb: SupabaseClient, table: string, items: { id: string; patch: Row }[]) {
  if(recordBatch) {
    recordBatch.push(...items.map(({id,patch})=>{const revision=baseRevisions.get(`${table}:${id}`) ?? 1;return {table,action:"update",id,expectedRevision:revision,row:{...patch,revision:revision+1}};}));
    return;
  }
  const results = await Promise.all(items.map(async ({ id, patch }) => {
    const previous = baseRevisions.get(`${table}:${id}`) ?? 1;
    let query = sb.from(table).update(revisionTables.has(table) ? { ...patch, revision: previous + 1 } : patch).eq("id", id);
    if (revisionTables.has(table)) query = query.eq("revision", previous);
    const result = await query.select("id");
    if (!result.error && result.data?.length && revisionTables.has(table)) baseRevisions.set(`${table}:${id}`, previous + 1);
    return { id, ...result };
  }));
  const failed = results.find((r) => r.error);
  if (failed?.error) throw new Error(failed.error.message);
  const denied = results.filter((r) => !r.data?.length).length;
  if (denied) throw new Error("Record or permissions changed; reload before editing");
}

async function deleteIds(sb: SupabaseClient, table: string, ids: string[]) {
  await chunked(ids, (part) => sb.from(table).delete().eq("workspace_id", workspaceScope().workspaceId).in("id", part));
}

interface Seal {
  authorityChecks:Map<string,Promise<void>>;
  locked: Set<string>;
  enc: Set<string>;
  taskProject: Map<string, string>;
}
let seal: Seal = { authorityChecks:new Map(),locked: new Set(), enc: new Set(), taskProject: new Map() };

type SealTable = "tasks" | "subtasks" | "task_links" | "comments" | "nudges" | "activity" | "sprints" | "meetings";
async function checkWriteAuthority(projectId:string) {
  if(!seal.authorityChecks.has(projectId)) seal.authorityChecks.set(projectId,assertProjectWriteAuthority(me(),projectId));
  await seal.authorityChecks.get(projectId);
}
const sealRow = async (table: SealTable, row: Row, projectId: string | undefined): Promise<Row> => {
  if(!projectId || !seal.enc.has(projectId)) return row;
  await checkWriteAuthority(projectId);
  return encryptRow(table,{...row,revision:(baseRevisions.get(`${table}:${row.id}`) ?? 0)+1},projectId,projectKeys);
};
const sealAll = (table: SealTable, rows: Row[], projectOf: (r: Row) => string | undefined) => Promise.all(rows.map((r) => sealRow(table, r, projectOf(r))));
const live = <T extends { projectId: string }>(items: T[]) => items.filter((x) => !seal.locked.has(x.projectId));
const taskPid = (r: Row) => seal.taskProject.get(r.task_id as string);
const withoutId = ({ id: _id, ...rest }: Row): Row => rest;

async function writePlainProject(sb: SupabaseClient, project: SyncedData["projects"][number], expectedRevision: number) {
  if (hasEncryptedProjectCheckpoint(me(), project.id)) throw new SyncError("downgrade", "Encrypted project presented as unencrypted: nothing was sent");
  const epoch = workspaceEpoch;
  const payload = {
    workspaceId: workspaceScope().workspaceId,
    projectId: project.id,
    expectedRevision,
    patch: projectPatch(project),
    memberIds: [...project.memberIds].sort(),
    supervisorIds: [...project.supervisorIds].sort(),
  };
  const previous = plainProjectWrites.get(project.id);
  const pending = previous && Number(previous.payload.expectedRevision) >= expectedRevision
    ? previous
    : { operationId: crypto.randomUUID(), payload };
  plainProjectWrites.set(project.id, pending);
  const { data, error } = await sb.rpc("commit_plain_project", { operation_id: pending.operationId, payload: pending.payload });
  assertWorkspace(epoch);
  if (error) {
    if (isDefinitiveRejection(error)) plainProjectWrites.delete(project.id);
    throw codedError(error);
  }
  if (data?.projectId !== project.id || data?.revision !== Number(pending.payload.expectedRevision) + 1) {
    throw new Error("Project transition receipt mismatch");
  }
  plainProjectWrites.delete(project.id);
  if (JSON.stringify(payload) !== JSON.stringify(pending.payload)) {
    window.dispatchEvent(new Event(REFRESH_DATA));
    throw new SyncError("recovered", "Previous project save recovered; reload before editing");
  }
  return { revision: data.revision as number };
}

async function writeProjects(sb: SupabaseClient, next: SyncedData) {
  const d = diffById(base.projects, next.projects);
  const epoch = workspaceEpoch;
  const added = new Set(d.added.map(p => p.id));
  for (const p of [...d.added, ...d.changed]) {
    assertWorkspace(epoch);
    if (p.locked) throw new Error("Project is locked");
    const creating = added.has(p.id);
    const revision = creating ? 0 : baseRevisions.get(`projects:${p.id}`) ?? 1;
    const result = p.encrypted
      ? await commitTrustedProject(me(), p, projectPatch(p), revision, creating)
      : await writePlainProject(sb, p, revision);
    assertWorkspace(epoch);
    baseRevisions.set(`projects:${p.id}`, result.revision);
    base = { ...base, projects: creating ? [...base.projects, p] : base.projects.map(prior => prior.id === p.id ? p : prior) };
  }
  await deleteIds(sb, "projects", d.removed.map((p) => p.id));
}

const capacityEchoes = new CapacityEchoGuard();

async function writeSprints(sb: SupabaseClient, next: SyncedData) {
  const d = diffById(base.sprints, next.sprints);
  const prev = new Map(base.sprints.map((s) => [s.id, s]));
  for(const s of live(d.added)) {
    const row=await sealRow("sprints",sprintRow(s),s.projectId);
    await commitBundle(sb,"sprint",s.id,[{table:"sprints",action:"insert",row},
      {table:"sprint_capacity",action:"replace_composite",parentId:s.id,expectedRows:[],rows:capacityRows(s)}]);
  }
  for(const s of live(d.changed)) {
    const old=prev.get(s.id)!;
    if(JSON.stringify(sprintRow(old))!==JSON.stringify(sprintRow(s))) {
      const row=await sealRow("sprints",sprintRow(s),s.projectId),revision=baseRevisions.get(`sprints:${s.id}`) ?? 1;
      await commitBundle(sb,"sprint",s.id,[{table:"sprints",action:"update",id:s.id,expectedRevision:revision,row:{...withoutId(row),revision:revision+1}}]);
    }
    await writeCapacity(sb,s.id,old.capacity,s.capacity);
  }
  for(const s of live(d.removed)) await commitBundle(sb,"sprint",s.id,[{table:"sprints",action:"delete",id:s.id,expectedRevision:baseRevisions.get(`sprints:${s.id}`) ?? 1}]);
}
async function writeCapacity(sb: SupabaseClient, sprintId: string, before: Record<string, number> | undefined, after: Record<string, number> | undefined) {
  for (const change of capacityChanges(before, after)) {
    capacityEchoes.expect(sprintId, change.userId, change.points);
    // A teammate can still commit after the last merge and before this request.
    const prior = before?.[change.userId];
    const table = sb.from("sprint_capacity");
    const write = prior === undefined
      ? table.insert({ sprint_id: sprintId, user_id: change.userId, points: change.points })
      : (change.points === null ? table.delete() : table.update({ points: change.points }))
          .eq("sprint_id", sprintId).eq("user_id", change.userId).eq("points", prior);
    const { error, data } = await write.select("user_id");
    if (error || !data?.length) {
      capacityEchoes.forget(sprintId, change.userId);
      if (error && error.code !== "23505") throw codedError(error);
      throw codedError({ code: "PT409", message: "Sprint capacity changed while saving" });
    }
    store.putCapacity(sprintId, change.userId, change.points);
  }
}
const sortUserRows=(rows:Row[])=>[...rows].sort((a,b)=>String(a.user_id)<String(b.user_id) ? -1 : String(a.user_id)>String(b.user_id) ? 1 : 0);

async function writeTasks(sb: SupabaseClient, next: SyncedData) {
  const d = diffById(base.tasks, next.tasks);
  const prev = new Map(base.tasks.map((t) => [t.id, t]));
  for (const t of live([...d.added, ...d.changed])) {
    const old = prev.get(t.id);
    const steps:Row[]=[];
    const row=await sealRow("tasks",taskRow(t),t.projectId);
    const taskRevision=baseRevisions.get(`tasks:${t.id}`) ?? 1;
    const { id: _id, key: _key, ...patch } = row;
    steps.push(old ? {table:"tasks",action:"update",id:t.id,expectedRevision:taskRevision,row:{...patch,revision:taskRevision+1}} : {table:"tasks",action:"insert",row});
    if(old) for(const table of ["subtasks","task_links"] as const) steps.push({table,action:"assert_children",parentId:t.id,expectedIds:childRows(table,t.id).map(r=>r.id).sort()});
    const subs = subtaskRows(t);
    const oldSubs = new Map(old ? subtaskRows(old).map(s => [s.id, s]) : []);
    for(const sub of subs) {
      const prior = oldSubs.get(sub.id);
      if (prior && JSON.stringify(prior) === JSON.stringify(sub)) continue;
      const sealed = await sealRow("subtasks", sub, t.projectId);
      const revision=baseRevisions.get(`subtasks:${sub.id}`) ?? 1;
      steps.push(prior ? {table:"subtasks",action:"update",id:sub.id,expectedRevision:revision,row:{...withoutId(sealed),revision:revision+1}} : {table:"subtasks",action:"insert",row:sealed});
    }
    const keep = new Set(subs.map((s) => s.id as string));
    const goneSubs = (old?.subtasks ?? []).map((s) => s.id).filter((id) => !keep.has(id));
    for(const id of goneSubs) steps.push({table:"subtasks",action:"delete",id,expectedRevision:baseRevisions.get(`subtasks:${id}`) ?? 1});
    const links = diffById(old?.links ?? [], t.links);
    const inserted = new Set(links.added.map((link) => link.id));
    for (const link of linkRows({ ...t, links: [...links.added, ...links.changed] })) {
      const row = await sealRow("task_links", link, t.projectId);
      const revision = baseRevisions.get(`task_links:${link.id}`) ?? 1;
      steps.push(inserted.has(link.id as string)
        ? { table: "task_links", action: "insert", row }
        : { table: "task_links", action: "update", id: link.id, expectedRevision: revision, row: { ...withoutId(row), revision: revision + 1 } });
    }
    for (const link of links.removed) {
      steps.push({ table: "task_links", action: "delete", id: link.id, expectedRevision: baseRevisions.get(`task_links:${link.id}`) ?? 1 });
    }
    await commitBundle(sb,"task",t.id,steps);
  }
  for(const t of live(d.removed)) await commitBundle(sb,"task",t.id,[{table:"tasks",action:"delete",id:t.id,expectedRevision:baseRevisions.get(`tasks:${t.id}`) ?? 1}]);
}

const hiddenOwners = new Map<string, string>();

async function commitBundle(sb:SupabaseClient,kind:string,id:string,steps:Row[]) {
  if(recordBatch) {recordBatch.push(...steps);return;}
  const owner=me(),epoch=workspaceEpoch;
  let pending=await recordOperations.load<{operationId:string;steps:Row[]}>(owner,kind,id);
  const recovered=!!pending;
  if(!pending) {
    const authenticated:Row[]=[];
    for(const step of steps) {
      if(step.action==="delete" && ["tasks","sprints","subtasks","task_links"].includes(step.table as string)) {
        const table=step.table as "tasks"|"sprints"|"subtasks"|"task_links";
        const record=table==="subtasks" || table==="task_links"
          ? [...seal.taskProject.keys()].flatMap(id=>childRows(table,id)).find(r=>r.id===step.id)
          : store.rows[table].find(r=>r.id===step.id);
        const projectId=record ? (record.project_id as string|undefined) ?? taskPid(record) : hiddenOwners.get(`${table}:${step.id}`);
        if(projectId && seal.enc.has(projectId)) {
          await checkWriteAuthority(projectId);
          const key=await projectKeys.latest(projectId);
          if(!key) throw new Error("Project key required for authenticated deletion");
          const revision=Number(step.expectedRevision)+1,rowId=step.id as string;
          const envelope=await encryptText(key.key,key.version,{projectId,table,rowId,field:"__deleted",revision},JSON.stringify(["deleted",projectId,table,rowId,revision]));
          authenticated.push({table:"content_tombstones",action:"insert",row:{id:crypto.randomUUID(),project_id:projectId,table_name:table,row_id:rowId,revision,envelope,actor_id:owner}});
        }
      }
      authenticated.push(step);
    }
    const workspaceId = workspaceScope().workspaceId;
    steps=scopeRecordSteps(authenticated, workspaceId);
    pending={operationId:crypto.randomUUID(),steps};
    await recordOperations.save(owner,kind,id,pending,seal.enc.size === 0);
  }
  assertWorkspace(epoch);
  const {error}=await sb.rpc("commit_workspace_records",{operation_id:pending.operationId,w:workspaceScope().workspaceId,steps:pending.steps});
  assertWorkspace(epoch);
  if(error) {
    if(isDefinitiveRejection(error)) await recordOperations.remove(owner,kind,id);
    throw codedError(error);
  }
  await recordOperations.remove(owner,kind,id);
  await verifyContentTombstones(pending.steps.filter(s=>s.table==="content_tombstones").map(s=>s.row as Row));
  committedChildren.acknowledge(pending.steps,store.rows);
  for(const step of pending.steps) {
    const row=step.row as Row|undefined;
    if(step.action==="insert") baseRevisions.set(`${step.table}:${row?.id}`,Number(row?.revision ?? 1));
    if(step.action==="update") baseRevisions.set(`${step.table}:${step.id}`,Number(row?.revision));
    if(step.action==="delete") baseRevisions.delete(`${step.table}:${step.id}`);
  }
  if(recovered) throw new SyncError("recovered", "Previous save recovered; reload before editing");
}

async function writeAppendOnly(sb: SupabaseClient, table: "comments" | "activity", rows: Row[], mine: (r: Row) => boolean) {
  const own = rows.filter(mine).filter((r) => !seal.locked.has(taskPid(r) ?? ""));
  await insertNew(sb, table, await sealAll(table, own, taskPid));
}

async function writeNudges(sb: SupabaseClient, next: SyncedData) {
  const d = diffById(base.nudges, next.nudges);
  const previous = new Map(base.nudges.map(n => [n.id, n]));
  const unlocked = (n: { taskId: string }) => !seal.locked.has(seal.taskProject.get(n.taskId) ?? "");
  const pidOf = (n: { taskId: string }) => seal.taskProject.get(n.taskId);
  await insertNew(sb, "nudges", await sealAll("nudges", d.added.filter((n) => n.fromId === me() && unlocked(n)).map(nudgeRow), taskPid));
  await updateEach(
    sb,
    "nudges",
    await Promise.all(
      d.changed.filter(unlocked).map(async (n) => {
        const row = await sealRow("nudges", nudgeRow(n), pidOf(n));
        return { id: n.id, patch: { reply: row.reply, ...(n.replyFormat === "preset" ? {reply_format:"preset"} : previous.get(n.id)?.replyFormat === "preset" ? {reply_format:"text"} : {}), read: n.read } };
      }),
    ),
  );
}

async function writeMeetings(sb: SupabaseClient, next: SyncedData) {
  const d = diffById(base.meetings, next.meetings);
  const prev = new Map(base.meetings.map((m) => [m.id, m]));
  for(const m of [...d.added,...d.changed]) {
    if(m.projectId && seal.locked.has(m.projectId)) continue;
    const old=prev.get(m.id),revision=baseRevisions.get(`meetings:${m.id}`) ?? 1;
    const sealed=await sealRow("meetings",meetingRow(m,me()),m.projectId ?? undefined);
    const {id:_id,created_by:_by,...sealedPatch}=sealed;
    await commitBundle(sb,"meeting",m.id,[old ? {table:"meetings",action:"update",id:m.id,expectedRevision:revision,row:{...sealedPatch,revision:revision+1}} : {table:"meetings",action:"insert",row:sealed},
      {table:"meeting_participants",action:"replace_composite",parentId:m.id,expectedRows:sortUserRows(old ? participantRows(old) : []),rows:participantRows(m)}]);
  }
  for(const m of d.removed) if(!(m.projectId && seal.locked.has(m.projectId))) await commitBundle(sb,"meeting",m.id,[{table:"meetings",action:"delete",id:m.id,expectedRevision:baseRevisions.get(`meetings:${m.id}`) ?? 1}]);
}

const hasSession = async () => !!(await client().auth.getSession()).data.session;

async function removeHiddenRecords(items: HiddenItem[], epoch: number) {
  assertWorkspace(epoch);
  if (!(await hasSession())) throw new HiddenDeleteError("sessionExpired");
  const known = new Set(useSyncStatus.getState().hidden.map((h) => `${h.table}:${h.id}:${h.projectId}`));
  const ours = items.filter((i) => known.has(`${i.table}:${i.id}:${i.projectId}`));
  const { plan, skipped } = planHiddenDeletion(ours, (table, id) => baseRevisions.get(`${table}:${id}`));
  const deleted: HiddenItem[] = [];
  const failed: HiddenDeleteFailure[] = skipped.map(({ item, reason }) => ({ item, code: reason }));
  const sb = client();
  for (const pid of new Set(plan.map((p) => p.item.projectId))) {
    const mineHere = plan.filter((p) => p.item.projectId === pid);
    const refuse = (code: HiddenDeleteFailureCode) => failed.push(...mineHere.map(({ item }) => ({ item, code })));
    const project = base.projects.find((p) => p.id === pid);
    if (!project || project.locked) { refuse("missingKey"); continue; }
    if (!isSupervisorOf(project, me())) { refuse("supervisorOnly"); continue; }
    const policy = policyCheckpoint(me(), pid);
    if (!policy || !policyMatches(policy, { ...project, keyVersion: policy.keyVersion })) { refuse("untrustedPolicy"); continue; }
    seal = { authorityChecks: new Map(), locked: new Set(), enc: new Set(policy.encrypted ? [pid] : []), taskProject: new Map() };
    for (const { item, step } of mineHere) {
      const key = `${step.table}:${step.id}`;
      try {
        assertWorkspace(epoch);
        const { data: prior, error } = await sb.from("content_tombstones").select("revision").eq("workspace_id", workspaceScope().workspaceId).eq("table_name", step.table).eq("row_id", step.id).maybeSingle();
        if (error) throw codedError(error);
        if (prior && Number(prior.revision) !== step.expectedRevision + 1) {
          failed.push({ item, code: "restoredRevision" });
          continue;
        }
        if (!prior) hiddenOwners.set(key, pid);
        await commitBundle(sb, "hidden", key, [step]);
        deleted.push(item);
      } catch (e) {
        failed.push({ item, code: hiddenDeleteFailureCode(e) });
      } finally {
        hiddenOwners.delete(key);
      }
    }
  }
  if (deleted.length) {
    useSyncStatus.getState().removeHidden(deleted);
    window.dispatchEvent(new Event(REFRESH_DATA));
  }
  return { deleted, failed };
}

async function persist(snapshot: OfficeSnapshot, epoch: number) {
  assertWorkspace(epoch);
  const { data: { session } } = await client().auth.getSession();
  assertWorkspace(epoch);
  if (session?.user.id !== userId) {
    useSyncStatus.setState({ saveSessionBlocked: true });
    throw new SyncError("sessionRequired", SAVE_SESSION_REQUIRED);
  }
  const sb = client();
  const next: SyncedData = { projects: snapshot.projects, sprints: snapshot.sprints,
    tasks: snapshot.tasks.filter((task) => !removedTaskIds.has(task.id)),
    comments: snapshot.comments.filter((comment) => !removedTaskIds.has(comment.taskId)),
    activity: snapshot.activity.filter((entry) => !removedTaskIds.has(entry.taskId)),
    nudges: snapshot.nudges.filter((nudge) => !removedTaskIds.has(nudge.taskId)), meetings: snapshot.meetings };
  seal = {
    authorityChecks:new Map(),
    locked: new Set([...next.projects.filter((p) => p.locked).map((p) => p.id),...base.projects.filter(p=>!next.projects.some(n=>n.id===p.id)).map(p=>p.id)]),
    enc: new Set(next.projects.filter((p) => p.encrypted && !p.locked).map((p) => p.id)),
    taskProject: new Map(next.tasks.map((t) => [t.id, t.projectId])),
  };
  const failures: string[] = [];
  let conflict = false;
  let failureKind: SyncErrorKind | null = null;
  const note = (e: unknown, prefix = "") => {
    if (isConflict(e)) conflict = true;
    failureKind ??= syncErrorKindOf(e);
    failures.push(`${prefix}${e instanceof Error ? e.message : String(e)}`);
  };
  const step = async (key: (typeof SYNC_KEYS)[number], run: () => Promise<void>) => {
    try {
      assertWorkspace(epoch);
      await run();
      assertWorkspace(epoch);
      if(key==="projects") base = { ...base, projects:next.projects };
    } catch (e) {
      note(e, `${key}: `);
    }
  };
  await step("projects", () => writeProjects(sb, next));
  if (!failures.length) for (const p of next.projects.filter(p => !p.locked)) {
    if (!p.encrypted) {
      if (hasEncryptedProjectCheckpoint(me(), p.id)) throw new SyncError("downgrade", "Encrypted project presented as unencrypted: nothing was sent");
      continue;
    }
    const policy = policyCheckpoint(me(), p.id);
    if (!policy?.encrypted || !policyMatches(policy, { ...p, keyVersion: policy.keyVersion })) throw new Error("Untrusted policy: no project data sent");
    seal.enc.add(p.id);
  }
  recordBatch=[];
  try {
  if (!failures.length) await step("sprints", () => writeSprints(sb, next));
  if (!failures.length) await step("tasks", () => writeTasks(sb, next));
  if (!failures.length) {
    await step("comments", () => writeAppendOnly(sb, "comments", addedRows(next.comments, base.comments).map(commentRow), (r) => r.author_id === me()));
    await step("activity", () => writeAppendOnly(sb, "activity", addedRows(next.activity, base.activity).map(activityRow), (r) => r.actor_id === me()));
    await step("nudges", () => writeNudges(sb, next));
    await step("meetings", () => writeMeetings(sb, next));
  }
  const records=recordBatch;
  recordBatch=null;
  if(!failures.length && records.length) await commitBundle(sb,"workspace","records",records);
  if(!failures.length) base={...next};
  } catch(error) {
    note(error);
  } finally {recordBatch=null;}
  if (failures.length) {
    useSyncStatus.getState().fail(failures[0], failureKind ?? "generic");
    if (conflict && staleRetries < STALE_RETRIES) {
      staleRetries++;
      retryAfterRefresh = true;
      window.dispatchEvent(new Event(REFRESH_DATA));
    }
    throw new Error(failures.join("; "));
  }
  staleRetries = 0;
  useSyncStatus.setState({ saveSessionBlocked: false });
  useSyncStatus.getState().ok();
}


export const RECHECK_GRANTS = "office:recheck-grants";
export const REFRESH_DATA = "office:refresh-data";

async function reconcileIgnoringIdentity(p: SyncedData["projects"][number]) {
  const policy = policyCheckpoint(me(), p.id);
  if (!policy || !policyMatches(policy, { ...p, keyVersion: policy.keyVersion })) return;
  const supervisor = policy.supervisors.includes(me());
  try {
    await reconcileGrants(cryptoCtx(me()), browserPins(me()), keyring, supabaseGrantServer(), p.id, policy.members, supervisor);
  } catch (e) {
    if (!(e instanceof IdentityChangedError)) throw e;
    useIdentityAlerts.getState().add(e.userId);
    const others = p.memberIds.filter((id) => id !== e.userId);
    if (others.length) await reconcileGrants(cryptoCtx(me()), browserPins(me()), keyring, supabaseGrantServer(), p.id, others, supervisor).catch(() => undefined);
  }
}

async function reconcileAll(projects: SyncedData["projects"]) {
  for (const p of projects) {
    if (!p.encrypted || p.locked || p.rotationRequired || !keyring.has(p.id)) continue;
    try {
      await reconcileIgnoringIdentity(p);
    } catch (e) {
      console.warn("[e2ee] Failed to complete key grants", e);
    }
  }
}


let channel: ReturnType<SupabaseClient["channel"]> | null = null;
let buffered: RtEvent[] = [];
let liveSink: ((ev: RtEvent) => void) | null = null;
let onResubscribed: (() => void) | null = null;

const markStale = () => (liveSink ? onResubscribed?.() : (buffered = [STALE]));

let opening = 0;

async function openChannel() {
  if (channel || !userId) return;
  const scope = workspaceScope();
  const ticket = ++opening;
  const { data } = await client().auth.getSession();
  if (ticket !== opening || channel || !userId) return;
  if (data.session) await client().realtime.setAuth(data.session.access_token);
  if (ticket !== opening || channel || !userId) return;
  let everSubscribed = false;
  channel = client()
    .channel(`office-${userId}-${scope.workspaceId}`)
    .on("postgres_changes", { event: "*", schema: "public" }, (payload: ChangePayload) => {
      if (ticket !== opening) return;
      const ev = routeChange(payload, scope.workspaceId);
      if (!ev) return;
      if (ev === STALE) return markStale();
      if (liveSink) liveSink(ev);
      else buffered.push(ev);
    })
    .subscribe((status: string) => {
      if (status !== "SUBSCRIBED") return;
      if (everSubscribed) markStale();
      everSubscribed = true;
    });
}

function closeChannel() {
  opening++;
  if (channel) void client().removeChannel(channel);
  channel = null;
  buffered = [];
  liveSink = null;
  onResubscribed = null;
}

const GRANT_RECONCILE_DELAY = 1500;
const SAFETY_REFRESH_MS = 5 * 60_000;
const WAKE_REFRESH_AFTER_MS = 30_000;

function attachLive(host: RemoteHost): () => void {
  let stopped = false;
  let pending: RtEvent[] = [];
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  let flushing = false;
  let refreshing = false;
  let refreshAgain = false;
  let reconcileTimer: ReturnType<typeof setTimeout> | null = null;
  let lastFull = Date.now();

  const scheduleReconcile = () => {
    if (reconcileTimer) return;
    reconcileTimer = setTimeout(() => {
      reconcileTimer = null;
      void reconcileAll(host.getLocal().projects);
    }, GRANT_RECONCILE_DELAY);
  };

  let keyRetry: ReturnType<typeof setTimeout> | null = null, keyAttempt = 0;
  const retryLockedLater = () => {
    const delay = lockedRetryDelay(keyLoadFailed, store.locked.size, keyAttempt);
    if (delay === null) { keyAttempt = 0; return; }
    if (keyRetry || stopped) return;
    keyAttempt++;
    keyRetry = setTimeout(() => { keyRetry = null; void refreshAll(); }, delay);
  };
  let nextIncremental = false;
  // Only the frequent timer/wake refreshes may sync activity incrementally; every other trigger reads in full.
  const refreshAll = async (incremental = false) => {
    if (refreshing) {
      refreshAgain = true;
      return;
    }
    refreshing = true;
    nextIncremental = incremental;
    try {
      await queue.catch(() => undefined);
      if (stopped || !(await hasSession())) return;
      const scope = workspaceScope();
      const {data: membership,error: membershipError} = await client().from("workspace_members").select("status").eq("workspace_id", scope.workspaceId).eq("user_id", scope.userId).maybeSingle();
      if (membershipError) throw membershipError;
      if (membership?.status !== "active") {
        unbindSupabaseWorkspace();
        host.apply(emptyState());
        window.location.replace("/workspaces");
        return;
      }
      const membersFrom = Date.now();
      const members = withOwnEdits(membersFrom, await loadWorkspaceMembers(client(), scope.workspaceId));
      if (stopped) return;
      host.apply({ members });
      await reloadAll(nextIncremental);
      if (stopped) return;
      mergeIntoHost(host);
      lastFull = Date.now();
      if (retryAfterRefresh) {
        retryAfterRefresh = false;
        window.dispatchEvent(new Event(RETRY_SAVE));
      } else useSyncStatus.getState().ok();
      retryLockedLater();
    } catch (e) {
      useSyncStatus.getState().fail(e instanceof Error ? e.message : String(e), syncErrorKindOf(e));
    } finally {
      refreshing = false;
      if (refreshAgain && !stopped) {
        refreshAgain = false;
        setTimeout(() => void refreshAll(), 1000);
      }
    }
  };

  const refreshMembers = async () => {
    const membersFrom = Date.now();
    const members = withOwnEdits(membersFrom, await loadWorkspaceMembers(client(), workspaceScope().workspaceId));
    if (!stopped) host.apply({ members });
  };

  const process = async (events: RtEvent[]) => {
    let changed = false;
    let full = false;
    let reconcile = false;
    let members = false;
    for (const ev of events) {
      if (ev.table === "workspace_members") {
        if (ev.row?.user_id === me()) full = true;
        else members = true;
        continue;
      }
      if (ev.table === "*" || ev.table === "projects" || ev.table === "project_members" || ev.table==="content_tombstones" || (ev.type==="DELETE" && ["tasks","subtasks","task_links","sprints"].includes(ev.table))) {
        full = true;
        continue;
      }
      if (ev.table === "sprint_capacity") {
        const src = ev.type === "DELETE" ? ev.old : ev.row;
        if (src && !capacityEchoes.admit(String(src.sprint_id), String(src.user_id), ev.type === "DELETE" ? null : Number(src.points))) continue;
      }
      let r = await store.apply(ev, projectKeys, me());
      if (r.outcome === "keys") {
        await loadKeys();
        r = await store.apply(ev, projectKeys, me());
        if (r.outcome === "keys") r = { ...r, outcome: "full" };
      }
      if (r.outcome === "applied") changed = true;
      else if (r.outcome === "full") full = true;
      else if (r.outcome === "reconcile" || (ev.table === "project_key_grants" && ev.type === "INSERT")) reconcile = true;
      if (ev.table === "user_keys" || ev.table === "user_devices") forgetKeyReads();
      for (const pid of r.forgot) keyring.forget(pid);
      addCorrupt(r.corrupt);
    }
    if (full) await refreshAll();
    else {
      if (changed) mergeIntoHost(host);
      if (members) await refreshMembers();
    }
    if (reconcile) scheduleReconcile();
  };

  const flush = async () => {
    flushTimer = null;
    if (flushing) return;
    flushing = true;
    try {
      const events = pending;
      pending = [];
      await process(events);
    } catch (e) {
      useSyncStatus.getState().fail(e instanceof Error ? e.message : String(e), syncErrorKindOf(e));
      void refreshAll();
    } finally {
      flushing = false;
      if (pending.length && !stopped && !flushTimer) flushTimer = setTimeout(() => void flush(), 0);
    }
  };

  liveSink = (ev) => {
    pending.push(ev);
    if (!flushTimer && !flushing) flushTimer = setTimeout(() => void flush(), 30);
  };
  onResubscribed = () => void refreshAll();

  if (buffered.length) {
    buffered = [];
    void refreshAll();
  }
  retryLockedLater();
  void reconcileAll(host.getLocal().projects);

  const wake = () => {
    if (document.visibilityState === "visible" && Date.now() - lastFull > WAKE_REFRESH_AFTER_MS) void refreshAll(true);
  };
  const online = () => void refreshAll();
  const recheck = () => scheduleReconcile();
  const safety = setInterval(() => {
    if (document.visibilityState === "visible") void refreshAll(true);
  }, SAFETY_REFRESH_MS);
  document.addEventListener("visibilitychange", wake);
  window.addEventListener("online", online);
  window.addEventListener(RECHECK_GRANTS, recheck);
  window.addEventListener(REFRESH_DATA, online);

  return () => {
    stopped = true;
    capacityEchoes.clear();
    if (flushTimer) clearTimeout(flushTimer);
    if (reconcileTimer) clearTimeout(reconcileTimer);
    clearInterval(safety);
    if (keyRetry) clearTimeout(keyRetry);
    document.removeEventListener("visibilitychange", wake);
    window.removeEventListener("online", online);
    window.removeEventListener(RECHECK_GRANTS, recheck);
    window.removeEventListener(REFRESH_DATA, online);
    liveSink = null;
    onResubscribed = null;
  };
}


export const supabaseRepository: OfficeRepository = {
  kind: "supabase",
  saveDebounceMs: 400,

  async load() {
    const epoch = workspaceEpoch;
    await migratePolicyCheckpoints(me());
    assertWorkspace(epoch);
    const settledReplays=await recoverOperations(me(),workspaceOperationJournal,async(kind,id,request)=>{
      assertWorkspace(epoch);
      if(kind==="poker") await settlePoker(me(),request as PokerRequest);
      else if(kind==="project") await settleProjectTransition(me(),request as PendingProjectTransition);
      else {
        const pending=request as {operationId:string;steps:Row[]};
        const {error}=await client().rpc("commit_workspace_records",{operation_id:pending.operationId,w:workspaceScope().workspaceId,steps:pending.steps});
        assertWorkspace(epoch);
        if(error) {
          if(isDefinitiveRejection(error)) await workspaceOperationJournal.remove(me(),kind,id);
          throw codedError(error);
        }
      }
      assertWorkspace(epoch);
    });
    if(settledReplays.length) {
      const first=settledReplays[0].error;
      useSyncStatus.getState().fail(first instanceof Error ? first.message : String(first),syncErrorKindOf(first));
    }
    await openChannel();
    assertWorkspace(epoch);
    await loadCore();
    assertWorkspace(epoch);
    const data = store.toData();
    base = { ...emptyBase(), projects: data.projects, sprints: data.sprints, tasks: data.tasks };
    let core: Partial<SyncedData> = { projects: data.projects, sprints: data.sprints, tasks: data.tasks };
    if (workspaceScope().isDefault && data.projects.length === 0) {
      const legacy = await accountRepository.load().catch(() => null);
      assertWorkspace(epoch);
      if (legacy?.projects?.length) {
        const imported = remapLegacyIds({ projects: legacy.projects, sprints: legacy.sprints ?? [], tasks: legacy.tasks ?? [], comments: legacy.comments ?? [], activity: legacy.activity ?? [], nudges: legacy.nudges ?? [], meetings: legacy.meetings ?? [] });
        validateLegacyImport(imported);
        core = { projects: imported.projects, sprints: imported.sprints, tasks: imported.tasks };
        await this.save({ ...emptyState(), ...imported });
        await accountRepository.clear();
      }
    }
    return { ...emptyState(), ...core, members: [], lastSeen: readLastSeen() } as OfficeSnapshot;
  },

  async loadRest(host) {
    const epoch = workspaceEpoch;
    try {
      await (restLoad ?? reloadAll());
      assertWorkspace(epoch);
      mergeIntoHost(host);
      useLoadState.getState().set("full");
    } catch (e) {
      assertWorkspace(epoch);
      useSyncStatus.getState().fail(e instanceof Error ? e.message : String(e), syncErrorKindOf(e));
      await reloadAll();
      assertWorkspace(epoch);
      mergeIntoHost(host);
      useLoadState.getState().set("full");
      useSyncStatus.getState().ok();
    }
  },

  save(snapshot) {
    if (!userId) return Promise.resolve();
    try {
      window.localStorage.setItem(lastSeenKey(), JSON.stringify(snapshot.lastSeen ?? {}));
    } catch {
    }
    const epoch = workspaceEpoch;
    const run = queue.catch(() => undefined).then(() => persist(snapshot, epoch));
    queue = run;
    return run;
  },

  deleteHidden(items) {
    if (!userId) return Promise.reject(new Error("No account is connected to sync"));
    const epoch = workspaceEpoch;
    const run = queue.catch(() => undefined).then(() => removeHiddenRecords(items, epoch));
    queue = run;
    return run;
  },

  async clear() {
    base = emptyBase();
  },

  async exportBackup() {
    const [raw] = await Promise.all([fetchTables(TABLES), loadKeys()]);
    await loadTombstones();
    await verifyContentSnapshot(raw);
    const dec = await decryptRows(raw as RemoteRows, projectKeys);
    const snapshot = new RowStore();
    snapshot.replace(dec.rows, dec.locked);
    return JSON.stringify({ exportedAt: new Date().toISOString(), data: snapshot.toData() }, null, 2);
  },

  subscribe: attachLive,
};
