import { isUuid } from "../../domain/ids";
import type { Activity, Comment, Meeting, Nudge, Project, Sprint, Subtask, Task } from "../../types";
import { NUDGE_PRESETS, NUDGE_REPLIES, readNudgeContent } from "../../domain/nudgeContent";

export type Row = Record<string, unknown>;

export interface RemoteRows {
  projects: Row[];
  project_members: Row[];
  sprints: Row[];
  sprint_capacity: Row[];
  tasks: Row[];
  subtasks: Row[];
  task_links: Row[];
  comments: Row[];
  activity: Row[];
  nudges: Row[];
  meetings: Row[];
  meeting_participants: Row[];
}

export interface SyncedData {
  projects: Project[];
  sprints: Sprint[];
  tasks: Task[];
  comments: Comment[];
  activity: Activity[];
  nudges: Nudge[];
  meetings: Meeting[];
}

export const uuidOrNull = (v: unknown): string | null => (isUuid(v) ? v : null);

class MalformedRow extends Error {}
const warned = new Set<string>();
function skip(table: string, row: Row) {
  const key = `${table}:${String(row.id ?? "?")}`;
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(`[sync] skipped a malformed ${table} row (${String(row.id ?? "no id")}): a date or time is not a real value`);
}
function mapRows<T>(table: string, rows: readonly Row[], map: (r: Row) => T): T[] {
  const out: T[] = [];
  for (const r of rows) {
    try { out.push(map(r)); }
    catch (e) { if (e instanceof MalformedRow) skip(table, r); else throw e; }
  }
  return out;
}

const iso = (v: unknown): string => {
  const d = typeof v === "string" || v instanceof Date ? new Date(v) : null;
  if (!d || !Number.isFinite(d.getTime())) throw new MalformedRow();
  return d.toISOString();
};
const isoOrNull = (v: unknown): string | null => {
  if (v === null || v === undefined || v === "") return null;
  try { return iso(v); } catch { return null; }
};
const day = (v: unknown): string => {
  if (v instanceof Date && Number.isFinite(v.getTime())) return v.toISOString().slice(0, 10);
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v) || !Number.isFinite(Date.parse(`${v}T00:00:00Z`))) throw new MalformedRow();
  return v;
};
const dayOrNull = (v: unknown): string | null => {
  if (v === null || v === undefined || v === "") return null;
  try { return day(v); } catch { return null; }
};
const byTime = <T extends { id: string }>(at: (x: T) => string) => (a: T, b: T) => at(a).localeCompare(at(b)) || a.id.localeCompare(b.id);

const by = <T>(rows: Row[], key: string, order: (a: Row, b: Row) => number): Map<string, T[]> => {
  const m = new Map<string, T[]>();
  for (const r of [...rows].sort(order)) {
    const k = r[key] as string;
    (m.get(k) ?? m.set(k, []).get(k)!).push(r as T);
  }
  return m;
};
const byUser = (a: Row, b: Row) => String(a.user_id).localeCompare(String(b.user_id));
const byId = (a: Row, b: Row) => String(a.id).localeCompare(String(b.id));
const byPosition = (a: Row, b: Row) => (a.position as number) - (b.position as number) || byId(a, b);

function numbered(rows: Row[]): { s: Row; seq: number }[] {
  const positions = rows.map((r) => r.position as number);
  const usable = positions.every((p) => Number.isInteger(p) && p >= 0) && new Set(positions).size === positions.length;
  return rows.map((s, i) => ({ s, seq: usable ? (s.position as number) + 1 : i + 1 }));
}

export function rowsToData(r: RemoteRows): SyncedData {
  const membersOf = by<Row>(r.project_members, "project_id", byUser);
  const capacityOf = by<Row>(r.sprint_capacity, "sprint_id", byUser);
  const subtasksOf = by<Row>(r.subtasks, "task_id", byPosition);
  const linksOf = by<Row>(r.task_links, "task_id", byId);
  const participantsOf = by<Row>(r.meeting_participants, "meeting_id", byUser);

  const projects = mapRows("projects", r.projects, (p): Project => {
      const members = membersOf.get(p.id as string) ?? [];
      return {
        id: p.id as string,
        ...(p.workspace_id ? {workspaceId: p.workspace_id as string} : {}),
        ...(p.rotation_required ? {rotationRequired: true} : {}),
        name: p.name as string,
        ...(p.__name_unavailable === true ? {nameUnavailable: true} : {}),
        color: p.color as Project["color"],
        mark: p.mark as Project["mark"],
        memberIds: members.map((m) => m.user_id as string),
        supervisorIds: members.filter((m) => m.role === "supervisor").map((m) => m.user_id as string),
        goal: p.goal as string,
        status: p.status as Project["status"],
        createdAt: iso(p.created_at),
        statusAt: iso(p.status_at),
        buriedAt: isoOrNull(p.buried_at),
        ...(p.gitlab ? { gitlab: p.gitlab as Project["gitlab"] } : {}),
        ...(p.jira ? { jira: p.jira as Project["jira"] } : {}),
        ...(p.encrypted ? { encrypted: true, keyVersion: p.key_version as number } : {}),
      };
    }).sort(byTime((p) => p.createdAt));

  const sprints = mapRows("sprints", [...r.sprints]
    .sort((a, b) => String(a.project_id).localeCompare(String(b.project_id)) || (a.number as number) - (b.number as number)), (s): Sprint => {
      const caps = capacityOf.get(s.id as string) ?? [];
      return {
        id: s.id as string,
        projectId: s.project_id as string,
        number: s.number as number,
        start: day(s.start_date),
        end: day(s.end_date),
        goal: s.goal as string,
        ...("name" in s ? { name: typeof s.name === "string" && s.name.trim() ? (s.name as string) : null } : {}),
        status: s.status as Sprint["status"],
        committedPoints: s.committed_points as number,
        scopeChanges: (s.scope_changes as Sprint["scopeChanges"]) ?? [],
        ...(caps.length ? { capacity: Object.fromEntries(caps.map((c) => [c.user_id as string, c.points as number])) } : {}),
        ...(s.closed ? { closed: s.closed as Sprint["closed"] } : {}),
      };
    });

  const tasks = mapRows("tasks", r.tasks, (t): Task => ({
      id: t.id as string,
      key: t.key as string,
      projectId: t.project_id as string,
      sprintId: (t.sprint_id as string | null) ?? null,
      title: t.title as string,
      description: t.description as string,
      status: t.status as Task["status"],
      assigneeId: (t.assignee_id as string | null) ?? null,
      contributorIds: (t.contributor_ids as string[]) ?? [],
      points: (t.points as Task["points"]) ?? null,
      dueDate: dayOrNull(t.due_date),
      ...(typeof t.rank === "number" ? { rank: t.rank } : {}),
      ...(typeof t.subtask_sequence === "number" && t.subtask_sequence > 0 ? { subtaskSequence: t.subtask_sequence } : {}),
      subtasks: numbered(subtasksOf.get(t.id as string) ?? [])
        .map(({ s, seq }): Subtask => ({
          id: s.id as string, title: s.title as string, done: s.done as boolean, seq,
          ...(s.in_review === true ? { inReview: true } : {}),
        })),
      links: (linksOf.get(t.id as string) ?? []).map((l) => ({ id: l.id as string, label: l.label as string, url: l.url as string })),
      createdAt: iso(t.created_at),
      doneAt: isoOrNull(t.done_at),
      ...((t.mrs as unknown[])?.length ? { mrs: t.mrs as Task["mrs"] } : {}),
      ...(t.jira ? { jira: t.jira as Task["jira"] } : {}),
    })).sort(byTime((t) => t.createdAt));

  const comments = mapRows("comments", r.comments, (c): Comment => ({ id: c.id as string, taskId: c.task_id as string, authorId: (c.author_id as string | null) ?? "", body: c.body as string, createdAt: iso(c.created_at) }))
    .sort(byTime((c) => c.createdAt));

  const activity = mapRows("activity", r.activity, (a): Activity => {
    const meta = (a.meta as Activity["meta"]) ?? {};
    if (a.kind === "nudge-preset-reply") {
      try { if (typeof meta.reply !== "string") throw new Error(); readNudgeContent(meta.reply, "preset", NUDGE_REPLIES); }
      catch { throw new MalformedRow(); }
    }
    return { id: a.id as string, taskId: a.task_id as string, actorId: (a.actor_id as string | null) ?? "", kind: a.kind as Activity["kind"], meta, at: iso(a.at) };
  })
    .sort(byTime((a) => a.at));

  const nudges = mapRows("nudges", r.nudges, (n): Nudge => {
    try {
      if (typeof n.message !== "string") throw new Error();
      readNudgeContent(n.message, n.message_format, NUDGE_PRESETS);
      if (n.reply != null) { if (typeof n.reply !== "string") throw new Error(); readNudgeContent(n.reply, n.reply_format, NUDGE_REPLIES); }
      else if (n.reply_format === "preset") throw new Error();
    } catch { throw new MalformedRow(); }
    return { id: n.id as string, taskId: n.task_id as string, fromId: n.from_id as string, toId: n.to_id as string, message: n.message as string, ...(n.message_format === "preset" ? {messageFormat:"preset"} : {}), reply: (n.reply as string | null) ?? null, ...(n.reply_format === "preset" ? {replyFormat:"preset"} : {}), at: iso(n.at), read: n.read as boolean };
  })
    .sort(byTime((n) => n.at));

  const meetings = mapRows("meetings", r.meetings, (m): Meeting => ({
      id: m.id as string,
      title: m.title as string,
      kind: m.kind as Meeting["kind"],
      start: iso(m.start_at),
      end: iso(m.end_at),
      participantIds: (participantsOf.get(m.id as string) ?? []).map((p) => p.user_id as string),
      mode: m.mode as Meeting["mode"],
      room: m.room as string,
      link: m.link as string,
      projectId: (m.project_id as string | null) ?? null,
      description: m.description as string,
      createdBy: (m.created_by as string | null) ?? null,
    })).sort(byTime((m) => m.start));

  return { projects, sprints, tasks, comments, activity, nudges, meetings };
}


export const projectRow = (p: Project, createdBy: string): Row => ({
  id: p.id,
  name: p.name,
  goal: p.goal,
  color: p.color,
  mark: p.mark,
  status: p.status,
  status_at: p.statusAt,
  buried_at: p.buriedAt,
  gitlab: p.gitlab ?? null,
  jira: p.jira ?? null,
  created_by: createdBy,
  created_at: p.createdAt,
  encrypted: p.encrypted ?? false,
  key_version: p.keyVersion ?? 1,
});

export const projectPatch = (p: Project): Row => {
  const { id: _id, created_by: _by, created_at: _at, encrypted: _enc, key_version: _kv, ...rest } = projectRow(p, "");
  return rest;
};

export const memberRows = (p: Project): Row[] =>
  [...new Set(p.memberIds)].filter(isUuid).map((user_id) => ({ project_id: p.id, user_id, role: p.supervisorIds.includes(user_id) ? "supervisor" : "developer" }));

export const sprintRow = (s: Sprint): Row => ({
  id: s.id,
  project_id: s.projectId,
  number: s.number,
  start_date: s.start,
  end_date: s.end,
  goal: s.goal,
  ...(s.name !== undefined ? { name: s.name && s.name.trim() ? s.name.trim() : null } : {}),
  status: s.status,
  committed_points: s.committedPoints,
  scope_changes: s.scopeChanges,
  closed: s.closed ?? null,
});

export const capacityRows = (s: Sprint): Row[] => Object.entries(s.capacity ?? {}).filter(([id]) => isUuid(id)).map(([user_id, points]) => ({ sprint_id: s.id, user_id, points }));

export const taskRow = (t: Task): Row => ({
  id: t.id,
  project_id: t.projectId,
  sprint_id: t.sprintId,
  key: t.key,
  title: t.title,
  description: t.description,
  status: t.status,
  assignee_id: uuidOrNull(t.assigneeId),
  contributor_ids: t.contributorIds.filter(isUuid),
  points: t.points,
  due_date: t.dueDate,
  ...(typeof t.rank === "number" ? { rank: t.rank } : {}),
  mrs: t.mrs ?? [],
  jira: t.jira ?? null,
  created_at: t.createdAt,
  done_at: t.doneAt,
});

export const subtaskRows = (t: Task): Row[] => t.subtasks.map((s, i) => ({
  id: s.id, task_id: t.id, title: s.title, done: s.done, in_review: s.inReview === true, position: (s.seq ?? i + 1) - 1,
}));
export const linkRows = (t: Task): Row[] => t.links.map((l) => ({ id: l.id, task_id: t.id, label: l.label, url: l.url }));

export const commentRow = (c: Comment): Row => ({ id: c.id, task_id: c.taskId, author_id: uuidOrNull(c.authorId), body: c.body, created_at: c.createdAt });
export const activityRow = (a: Activity): Row => ({ id: a.id, task_id: a.taskId, actor_id: uuidOrNull(a.actorId), kind: a.kind, meta: a.meta, at: a.at });
export const nudgeRow = (n: Nudge): Row => ({ id: n.id, task_id: n.taskId, from_id: n.fromId, to_id: n.toId, message: n.message, ...(n.messageFormat === "preset" ? {message_format:"preset"} : {}), reply: n.reply, ...(n.replyFormat === "preset" ? {reply_format:"preset"} : {}), read: n.read, at: n.at });

export const meetingRow = (m: Meeting, createdBy: string): Row => ({
  id: m.id,
  title: m.title,
  kind: m.kind,
  start_at: m.start,
  end_at: m.end,
  mode: m.mode,
  room: m.room,
  link: m.link,
  project_id: m.projectId,
  description: m.description,
  created_by: createdBy,
});
export const meetingPatch = (m: Meeting): Row => {
  const { id: _id, created_by: _by, ...rest } = meetingRow(m, "");
  return rest;
};
export const participantRows = (m: Meeting): Row[] => [...new Set(m.participantIds)].filter(isUuid).map((user_id) => ({ meeting_id: m.id, user_id }));
