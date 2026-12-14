import { decryptText, encryptText, envelopeVersion, envelopeRevision, isEnvelope, type AadContext } from "../../crypto/aead";
import type { RemoteRows, Row } from "./mappers";
import { NUDGE_PRESETS, NUDGE_REPLIES, readNudgeContent } from "../../domain/nudgeContent";

export interface ProjectKeys {
  assertRecordPresent?(projectId:string,table:string,rowId:string):Promise<void>;
  acceptProtectedField?(projectId:string,table:string,rowId:string,field:string,envelope:string|null,parentTaskId?:string):Promise<void>;
  acceptProject?(row: Row, members: Row[]): Promise<boolean>;
  flushProtectedFields?(): Promise<void>;
  latest(projectId: string): Promise<{ key: CryptoKey; version: number } | null>;
  get(projectId: string, version: number): Promise<CryptoKey | null>;
}

export type Table = "tasks" | "subtasks" | "task_links" | "comments" | "nudges" | "activity" | "sprints" | "meetings";
interface Spec {
  rowId: (r: Row) => string;
  text: string[];
  json: string[];
  legacy?: string[];
  optional?: string[];
}

const SPECS: Record<Table, Spec> = {
  tasks: { rowId: (r) => r.id as string, text: ["title", "description"], json: ["mrs", "jira"] },
  subtasks: { rowId: (r) => r.id as string, text: ["title"], json: [] },
  task_links: { rowId: (r) => r.task_id as string, text: ["label", "url"], json: [] },
  comments: { rowId: (r) => r.id as string, text: ["body"], json: [] },
  nudges: { rowId: (r) => r.id as string, text: ["message", "reply"], json: [] },
  activity: { rowId: (r) => r.id as string, text: [], json: [] },
  sprints: { rowId: (r) => r.id as string, text: [], json: ["closed"], legacy: ["goal"], optional: ["name"] },
  meetings: { rowId: (r) => r.id as string, text: [], json: [], legacy: ["title", "description", "room", "link"] },
};

export const NO_VALUE = "\u0000";

const empty = (v: unknown) => v === null || v === undefined || (Array.isArray(v) && v.length === 0);

export class MissingKeyError extends Error {}

function authenticatedField(table: Table, row: Row, field: string): string {
  if (table === "nudges" && (field === "message" || field === "reply")) {
    const format = row[`${field}_format`];
    if (format !== undefined && format !== null && format !== "text" && format !== "preset") throw new Error("Invalid nudge format");
    return format === "preset" ? `${field}:preset:v1` : field;
  }
  if (table === "activity" && field === "meta.reply" && row.kind === "nudge-preset-reply") return `${field}:preset:v1`;
  return field;
}

export async function encryptRow(table: Table, row: Row, projectId: string, keys: ProjectKeys): Promise<Row> {
  const k = await keys.latest(projectId);
  if (!k) throw new MissingKeyError("Project key unavailable for encryption");
  const spec = SPECS[table];
  const ctx = (field: string): AadContext => ({ table, projectId, rowId: row.id as string, field: authenticatedField(table, row, field), ...(row.revision!==undefined ? {revision:row.revision as number} : {}) });
  if (typeof row.id !== "string" || !row.id) throw new Error("Record ID required for encryption");
  const out: Row = { ...row };
  for (const f of spec.text) {
    if(f==="reply" && row.revision!==undefined) out[f]=await encryptText(k.key,k.version,ctx(f),JSON.stringify({value:out[f] ?? null}));
    else if (typeof out[f] === "string") out[f] = await encryptText(k.key, k.version, ctx(f), out[f] as string);
  }
  for (const f of spec.json) if (!empty(out[f]) || row.revision!==undefined) out[f] = await encryptText(k.key, k.version, ctx(f), JSON.stringify(out[f] ?? null));
  for (const f of spec.legacy ?? []) if (typeof out[f] === "string") out[f] = await encryptText(k.key, k.version, ctx(f), out[f] as string);
  for (const f of spec.optional ?? []) {
    if (typeof out[f] === "string") out[f] = await encryptText(k.key, k.version, ctx(f), out[f] as string);
    else if (out[f] === null && f in row && row.revision !== undefined) out[f] = await encryptText(k.key, k.version, ctx(f), NO_VALUE);
  }
  if (table === "activity") {
    const meta = out.meta as Record<string, unknown> | null;
    if (meta && typeof meta.reply === "string") out.meta = { ...meta, reply: await encryptText(k.key, k.version, ctx("meta.reply"), meta.reply) };
  }
  return out;
}

async function decryptField(keys: ProjectKeys, projectId: string, ctx: AadContext, value: string): Promise<string> {
  const key = await keys.get(projectId, envelopeVersion(value));
  if (!key) throw new MissingKeyError("Project key unavailable");
  return decryptText(key, ctx, value);
}

export async function decryptRow(table: Table, row: Row, projectId: string, keys: ProjectKeys, deferFlush = false): Promise<Row> {
  await keys.assertRecordPresent?.(projectId,table,row.id as string);
  const spec = SPECS[table];
  const ctx = (field: string): AadContext => {
    const value = field === "meta.reply" ? (row.meta as Record<string, unknown>)?.reply : row[field];
    if(typeof value==="string" && value.startsWith("e3.")) {
      const revision=envelopeRevision(value);
      if(typeof row.revision!=="number" || revision>row.revision) throw new Error("Invalid encrypted field revision");
      return {table,projectId,rowId:row.id as string,field:authenticatedField(table,row,field),revision};
    }
    return typeof value === "string" && value.startsWith("e2.")
      ? { table, projectId, rowId: row.id as string, field:authenticatedField(table,row,field) }
      : { projectId, rowId: spec.rowId(row), field:authenticatedField(table,row,field) };
  };
  const out: Row = { ...row };
  const accept = (field:string,value:unknown) => keys.acceptProtectedField?.(projectId,table,row.id as string,field,typeof value==="string" ? value : null,row.task_id as string|undefined);
  for (const f of spec.text) {
    if (f === "reply" && out[f] == null) {await accept(f,null);continue;}
    if (!isEnvelope(out[f])) throw new Error("Protected field is not encrypted");
    out[f] = await decryptField(keys, projectId, ctx(f), out[f] as string);
    if(f==="reply" && (row[f] as string).startsWith("e3.")) {
      const parsed=JSON.parse(out[f] as string);
      if(parsed?.value!==null && typeof parsed?.value!=="string") throw new Error("Invalid encrypted reply");
      out[f]=parsed.value;
    }
    await accept(f,row[f]);
  }
  for (const f of spec.json) {
    if (empty(out[f])) {await accept(f,null);continue;}
    if (!isEnvelope(out[f])) throw new Error("Protected field is not encrypted");
    out[f] = JSON.parse(await decryptField(keys, projectId, ctx(f), out[f] as string));
    if (f === "mrs" ? !Array.isArray(out[f]) : out[f]!==null && (typeof out[f] !== "object" || Array.isArray(out[f]))) throw new Error("Invalid encrypted data");
    await accept(f,row[f]);
  }
  for (const f of spec.legacy ?? []) {
    if (isEnvelope(out[f])) {
      out[f] = await decryptField(keys, projectId, ctx(f), out[f] as string);
      await accept(f,row[f]);
    } else {
      await accept(f,null);
    }
  }
  for (const f of spec.optional ?? []) {
    if (out[f] === null || out[f] === undefined) { if (f in out) await accept(f, null); continue; }
    if (!isEnvelope(out[f])) throw new Error("Protected field is not encrypted");
    out[f] = await decryptField(keys, projectId, ctx(f), out[f] as string);
    if (out[f] === NO_VALUE) out[f] = null;
    await accept(f, row[f]);
  }
  if (table === "activity") {
    const meta = out.meta as Record<string, unknown> | null;
    if (meta && "reply" in meta) {
      if (!isEnvelope(meta.reply)) throw new Error("Protected reply is not encrypted");
      out.meta = { ...meta, reply: await decryptField(keys, projectId, ctx("meta.reply"), meta.reply) };
      await accept("meta.reply",meta.reply);
    } else {
      await accept("meta.reply",null);
    }
  }
  if (table === "nudges") {
    readNudgeContent(out.message as string, row.message_format, NUDGE_PRESETS);
    if (out.reply != null) readNudgeContent(out.reply as string, row.reply_format, NUDGE_REPLIES);
    else if (row.reply_format === "preset") throw new Error("Preset reply is missing");
  }
  if (table === "activity" && row.kind === "nudge-preset-reply") {
    const reply = (out.meta as Record<string, unknown> | null)?.reply;
    if (typeof reply !== "string") throw new Error("Preset reply is missing");
    readNudgeContent(reply, "preset", NUDGE_REPLIES);
  }
  if (!deferFlush) await keys.flushProtectedFields?.();
  return out;
}

export interface CorruptRow {
  table: Table | "projects";
  id: string;
  projectId: string;
}

export interface DecryptResult {
  rows: RemoteRows;
  locked: Set<string>;
  corrupt: CorruptRow[];
}

export async function decryptRows(remote: RemoteRows, keys: ProjectKeys, only?: (Table | "projects")[]): Promise<DecryptResult> {
  const encrypted = new Set(remote.projects.filter((p) => p.encrypted).map((p) => p.id as string));
  if (encrypted.size === 0 && !keys.acceptProject) return { rows: remote, locked: new Set(), corrupt: [] };

  const taskProject = new Map(remote.tasks.map((t) => [t.id as string, t.project_id as string]));
  const projectOf: Record<Table, (r: Row) => string | undefined> = {
    tasks: (r) => r.project_id as string,
    sprints: (r) => r.project_id as string,
    meetings: (r) => (r.project_id as string | null) ?? undefined,
    subtasks: (r) => taskProject.get(r.task_id as string),
    task_links: (r) => taskProject.get(r.task_id as string),
    comments: (r) => taskProject.get(r.task_id as string),
    nudges: (r) => taskProject.get(r.task_id as string),
    activity: (r) => taskProject.get(r.task_id as string),
  };

  const locked = await unkeyedProjects(remote, keys);
  if (keys.acceptProject) for (const p of remote.projects) {
    if (!await keys.acceptProject(p, remote.project_members.filter(m => m.project_id === p.id))) locked.add(p.id as string);
  }
  const corrupt: CorruptRow[] = [];
  const corruptTasks = new Set<string>();
  const tables = ((only ?? (Object.keys(SPECS) as Table[])) as string[]).filter((t): t is Table => (Object.keys(SPECS) as string[]).includes(t));
  const decrypted = {} as Record<Table, Row[]>;
  for (const table of (Object.keys(SPECS) as Table[]).filter((t) => tables.includes(t))) {
    decrypted[table] = [];
    for (const row of remote[table]) {
      const pid = projectOf[table](row);
      if (!pid || !encrypted.has(pid) || locked.has(pid)) {
        decrypted[table].push(row);
        continue;
      }
      if (table !== "tasks" && table !== "sprints" && table !== "meetings" && corruptTasks.has(row.task_id as string)) continue;
      try {
        decrypted[table].push(await decryptRow(table, row, pid, keys, true));
      } catch (e) {
        if (e instanceof MissingKeyError) {
          locked.add(pid);
          decrypted[table].push(row);
          continue;
        }
        corrupt.push({ table, id: (row.id ?? row.task_id) as string, projectId: pid });
        if (table === "tasks") corruptTasks.add(row.id as string);
        if (table === "sprints") decrypted[table].push({ ...row, closed: null });
      }
    }
  }

  let projects = remote.projects;
  if (!only || only.includes("projects")) {
    projects = [];
    for (const p of remote.projects) {
      const pid = p.id as string;
      if (!encrypted.has(pid)) {
        projects.push(locked.has(pid) ? { ...p, encrypted: true, name: LOCKED_PROJECT_NAME, goal: "", __name_unavailable: true } : p);
        continue;
      }
      if (locked.has(pid)) { projects.push(hideProjectCiphertext(p)); continue; }
      try {
        projects.push(await decryptProjectFields(p, keys, true));
      } catch (e) {
        if (e instanceof MissingKeyError) { locked.add(pid); projects.push(hideProjectCiphertext(p)); continue; }
        corrupt.push({ table: "projects", id: pid, projectId: pid });
        projects.push(hideProjectCiphertext(p));
      }
    }
  }

  await keys.flushProtectedFields?.();
  const visible = (table: Table) => (tables.includes(table) ? decrypted[table].filter((r) => !locked.has(projectOf[table](r) ?? "")) : remote[table].filter((r) => !locked.has(projectOf[table](r) ?? "")));
  return {
    locked,
    corrupt,
    rows: {
      ...remote,
      projects,
      tasks: visible("tasks"),
      subtasks: visible("subtasks"),
      task_links: visible("task_links"),
      comments: visible("comments"),
      nudges: visible("nudges"),
      activity: visible("activity"),
      meetings: visible("meetings"),
      sprints: (tables.includes("sprints") ? decrypted.sprints : remote.sprints).map((s) => (locked.has(s.project_id as string) ? { ...s, closed: null } : s)),
    },
  };
}
export const LOCKED_PROJECT_NAME = "";
const PROJECT_TEXT = ["name", "goal"] as const;

export function hideProjectCiphertext(project: Row): Row {
  return { ...project, ...(isEnvelope(project.name) ? { name: LOCKED_PROJECT_NAME, __name_unavailable: true } : {}), ...(isEnvelope(project.goal) ? { goal: "" } : {}) };
}

export async function decryptProjectFields(project: Row, keys: ProjectKeys, deferFlush = false): Promise<Row> {
  const projectId = project.id as string, out: Row = { ...project };
  for (const field of PROJECT_TEXT) {
    const value = project[field];
    if (!isEnvelope(value)) {
      await keys.acceptProtectedField?.(projectId, "projects", projectId, field, null);
      continue;
    }
    const revision = envelopeRevision(value);
    if (revision < 1 || typeof project.revision !== "number" || revision > project.revision) throw new Error("Invalid encrypted field revision");
    out[field] = await decryptField(keys, projectId, { table: "projects", projectId, rowId: projectId, field, revision }, value);
    await keys.acceptProtectedField?.(projectId, "projects", projectId, field, value);
  }
  if (!deferFlush) await keys.flushProtectedFields?.();
  return out;
}

export async function unkeyedProjects(remote: RemoteRows, keys: ProjectKeys): Promise<Set<string>> {
  const out = new Set<string>();
  for (const p of remote.projects) if (p.encrypted && !(await keys.latest(p.id as string))) out.add(p.id as string);
  return out;
}
