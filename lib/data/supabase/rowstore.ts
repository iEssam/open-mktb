import { decryptProjectFields, decryptRow, hideProjectCiphertext, MissingKeyError, type CorruptRow, type ProjectKeys, type Table } from "./codec";
import { rowsToData, type RemoteRows, type Row, type SyncedData } from "./mappers";

export type TableName = keyof RemoteRows;

export const TABLES: TableName[] = ["projects", "project_members", "sprints", "sprint_capacity", "tasks", "subtasks", "task_links", "comments", "activity", "nudges", "meetings", "meeting_participants"];

const PK: Record<TableName, (r: Row) => string> = {
  projects: (r) => r.id as string,
  project_members: (r) => `${r.project_id}|${r.user_id}`,
  sprints: (r) => r.id as string,
  sprint_capacity: (r) => `${r.sprint_id}|${r.user_id}`,
  tasks: (r) => r.id as string,
  subtasks: (r) => r.id as string,
  task_links: (r) => r.id as string,
  comments: (r) => r.id as string,
  activity: (r) => r.id as string,
  nudges: (r) => r.id as string,
  meetings: (r) => r.id as string,
  meeting_participants: (r) => `${r.meeting_id}|${r.user_id}`,
};

const ENCRYPTED: ReadonlySet<string> = new Set(["tasks", "subtasks", "task_links", "comments", "nudges", "activity", "sprints"]);
const TASK_CHILD: ReadonlySet<string> = new Set(["subtasks", "task_links", "comments", "nudges", "activity"]);

export interface RtEvent {
  table: string;
  type: "INSERT" | "UPDATE" | "DELETE";
  row: Row | null;
  old: Row | null;
  at: string;
}

export type EventOutcome = "applied" | "ignored" | "keys" | "full" | "reconcile";

export interface ApplyResult {
  outcome: EventOutcome;
  corrupt: CorruptRow[];
  forgot: string[];
}

export const emptyRows = (): RemoteRows => ({ projects: [], project_members: [], sprints: [], sprint_capacity: [], tasks: [], subtasks: [], task_links: [], comments: [], activity: [], nudges: [], meetings: [], meeting_participants: [] });

export class RowStore {
  rows: RemoteRows = emptyRows();
  locked = new Set<string>();
  private hiddenTasks = new Set<string>();
  private stamps = new Map<string, string>();

  clear() {
    this.rows = emptyRows();
    this.locked = new Set();
    this.hiddenTasks = new Set();
    this.stamps.clear();
  }

  load(partial: Partial<RemoteRows>, locked: Iterable<string>, hiddenTaskIds: Iterable<string> = []) {
    this.rows = { ...this.rows, ...partial };
    for (const id of locked) this.locked.add(id);
    for (const id of hiddenTaskIds) this.hiddenTasks.add(id);
  }

  replace(rows: RemoteRows, locked: Iterable<string>, hiddenTaskIds: Iterable<string> = []) {
    this.rows = rows;
    this.locked = new Set(locked);
    this.hiddenTasks = new Set(hiddenTaskIds);
  }

  toData(): SyncedData {
    const data = rowsToData(this.rows);
    return this.locked.size ? { ...data, projects: data.projects.map((p) => (this.locked.has(p.id) ? { ...p, locked: true } : p)) } : data;
  }

  putCapacity(sprintId: string, userId: string, points: number | null) {
    if (points === null) this.remove("sprint_capacity", `${sprintId}|${userId}`);
    else this.set("sprint_capacity", { ...(this.find("sprint_capacity", `${sprintId}|${userId}`) ?? {}), sprint_id: sprintId, user_id: userId, points });
  }

  private find(table: TableName, key: string): Row | undefined {
    return this.rows[table].find((r) => PK[table](r) === key);
  }
  private set(table: TableName, row: Row) {
    const key = PK[table](row);
    const i = this.rows[table].findIndex((r) => PK[table](r) === key);
    this.rows[table] = i < 0 ? [...this.rows[table], row] : this.rows[table].map((r, j) => (j === i ? row : r));
  }
  private remove(table: TableName, key: string) {
    this.rows[table] = this.rows[table].filter((r) => PK[table](r) !== key);
  }
  private removeWhere(table: TableName, test: (r: Row) => boolean) {
    this.rows[table] = this.rows[table].filter((r) => !test(r));
  }

  private dropTask(taskId: string) {
    this.remove("tasks", taskId);
    this.hiddenTasks.delete(taskId);
    for (const t of ["subtasks", "task_links", "comments", "activity", "nudges"] as const) this.removeWhere(t, (r) => r.task_id === taskId);
  }
  private dropProject(projectId: string) {
    const taskIds = new Set(this.rows.tasks.filter((t) => t.project_id === projectId).map((t) => t.id as string));
    const sprintIds = new Set(this.rows.sprints.filter((s) => s.project_id === projectId).map((s) => s.id as string));
    this.remove("projects", projectId);
    this.removeWhere("project_members", (r) => r.project_id === projectId);
    this.removeWhere("sprints", (r) => r.project_id === projectId);
    this.removeWhere("sprint_capacity", (r) => sprintIds.has(r.sprint_id as string));
    for (const id of taskIds) this.dropTask(id);
    this.locked.delete(projectId);
  }

  private projectOf(table: string, row: Row): string | undefined {
    if (table === "tasks" || table === "sprints") return row.project_id as string;
    if (TASK_CHILD.has(table)) return (this.find("tasks", row.task_id as string)?.project_id as string | undefined) ?? undefined;
    return undefined;
  }

  async apply(ev: RtEvent, keys: ProjectKeys, me: string): Promise<ApplyResult> {
    const result = (outcome: EventOutcome, extra: Partial<ApplyResult> = {}): ApplyResult => ({ outcome, corrupt: [], forgot: [], ...extra });
    const table = ev.table as TableName;

    if (ev.table === "project_key_grants") return result(ev.type === "INSERT" && ev.row?.recipient_user_id === me ? "keys" : "reconcile");
    if (ev.table === "user_keys" || ev.table === "user_devices") return result("reconcile");
    if (!TABLES.includes(table)) return result("ignored");

    const source = ev.type === "DELETE" ? ev.old : ev.row;
    if (!source) return result("full");
    const key = PK[table](source);
    const stampKey = `${table}:${key}`;
    const seen = this.stamps.get(stampKey);
    if (seen && ev.at && ev.at <= seen) return result("ignored");
    const touch = () => {
      if (ev.at) this.stamps.set(stampKey, ev.at);
    };

    if (ev.type === "DELETE") {
      touch();
      if (table === "projects") this.dropProject(key);
      else if (table === "tasks") this.dropTask(key);
      else if (table === "sprints") {
        this.remove("sprints", key);
        this.removeWhere("sprint_capacity", (r) => r.sprint_id === key);
      } else if (table === "meetings") {
        this.remove("meetings", key);
        this.removeWhere("meeting_participants", (r) => r.meeting_id === key);
      } else if (table === "project_members") {
        if (source.user_id === me) {
          const pid = source.project_id as string;
          this.dropProject(pid);
          return result("applied", { forgot: [pid] });
        }
        this.remove(table, key);
      } else this.remove(table, key);
      return result("applied");
    }

    const row = ev.row!;

    if (table === "project_members") {
      if (row.user_id === me && !this.rows.project_members.some((r) => PK.project_members(r) === key)) return result("full");
      if (!this.rows.projects.some((p) => p.id === row.project_id)) return result("ignored");
      touch();
      this.set(table, row);
      return result("applied");
    }

    if (table === "projects") {
      if (keys.acceptProject) return result("full");
      touch();
      if (!row.encrypted) {
        this.set("projects", row);
        return result("applied");
      }
      const pid = row.id as string;
      const hasKey = !!(await keys.latest(pid));
      const wasLocked = this.locked.has(pid);
      if (!hasKey) {
        this.locked.add(pid);
        this.set("projects", hideProjectCiphertext(row));
        return result("applied");
      }
      let shown = row, corrupt: CorruptRow[] = [];
      try {
        shown = await decryptProjectFields(row, keys);
      } catch (e) {
        if (!(e instanceof MissingKeyError)) corrupt = [{ table: "projects", id: pid, projectId: pid }];
        shown = hideProjectCiphertext(row);
        if (e instanceof MissingKeyError) {
          this.locked.add(pid);
          this.set("projects", shown);
          return result("keys");
        }
      }
      this.set("projects", shown);
      if (wasLocked) return result("full");
      return result("applied", corrupt.length ? { corrupt } : {});
    }

    if (table === "sprint_capacity" || table === "meeting_participants") {
      const parent = table === "sprint_capacity" ? this.find("sprints", row.sprint_id as string) : this.find("meetings", row.meeting_id as string);
      if (!parent) return result("full");
      touch();
      this.set(table, row);
      return result("applied");
    }
    if (table === "meetings") {
      const pid = (row.project_id as string | null) ?? undefined;
      if (pid && this.rows.projects.find((p) => p.id === pid)?.encrypted) {
        if (this.locked.has(pid)) {
          touch();
          this.remove("meetings", key);
          return result("applied");
        }
        try {
          const decrypted = await decryptRow("meetings", row, pid, keys);
          touch();
          this.set("meetings", decrypted);
          return result("applied");
        } catch (e) {
          if (e instanceof MissingKeyError) return result("keys");
          touch();
          this.remove("meetings", key);
          return result("applied", { corrupt: [{ table: "meetings", id: row.id as string, projectId: pid }] });
        }
      }
      touch();
      this.set(table, row);
      return result("applied");
    }

    if (TASK_CHILD.has(table) && this.hiddenTasks.has(row.task_id as string)) return result("ignored");
    const pid = this.projectOf(table, row);
    if (!pid) return result("full");
    const project = this.rows.projects.find((p) => p.id === pid);
    if (!project) return result("full");
    if (this.locked.has(pid)) {
      if (table !== "sprints") return result("ignored");
      touch();
      this.set("sprints", { ...row, closed: null });
      return result("applied");
    }

    let decrypted: Row = row;
    if (project.encrypted && ENCRYPTED.has(table)) {
      try {
        decrypted = await decryptRow(table as Table, row, pid, keys);
      } catch (e) {
        if (e instanceof MissingKeyError) return result("keys");
        touch();
        if (table === "tasks") {
          this.dropTask(row.id as string);
          this.hiddenTasks.add(row.id as string);
        } else this.remove(table, key);
        return result("applied", { corrupt: [{ table: table as CorruptRow["table"], id: (row.id ?? row.task_id) as string, projectId: pid }] });
      }
    }
    touch();
    this.set(table, decrypted);
    return result("applied");
  }
}
