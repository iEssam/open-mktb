import type { Task } from "../../types";

interface HasId {
  id: string;
}

export interface Diff<T> {
  added: T[];
  changed: T[];
  removed: T[];
}

export function addedRows<T extends HasId>(rows: readonly T[], known: readonly HasId[]): T[] {
  const ids = new Set(known.map((row) => row.id));
  return rows.filter((row) => !ids.has(row.id));
}

export function diffById<T extends HasId>(base: readonly T[], next: readonly T[]): Diff<T> {
  const before = new Map(base.map((x) => [x.id, x]));
  const after = new Set(next.map((x) => x.id));
  const added: T[] = [];
  const changed: T[] = [];
  for (const item of next) {
    const prev = before.get(item.id);
    if (!prev) added.push(item);
    else if (prev !== item && !same(prev, item)) changed.push(item);
  }
  return { added, changed, removed: base.filter((x) => !after.has(x.id)) };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export interface Merged<T> {
  merged: T[];
  base: T[];
  overlaps: string[];
}

export function mergeRemote<T extends HasId>(local: readonly T[], base: readonly T[], remote: readonly T[], onDiscardedEdit?: (item: T) => void): Merged<T> {
  const localById = new Map(local.map((x) => [x.id, x]));
  const baseById = new Map(base.map((x) => [x.id, x]));
  const remoteIds = new Set(remote.map((x) => x.id));

  const merged: T[] = [];
  const nextBase: T[] = [];
  const overlaps: string[] = [];
  for (const r of remote) {
    const l = localById.get(r.id);
    const b = baseById.get(r.id);
    const dirty = l !== undefined && b !== undefined && l !== b && !same(l, b);
    if (l === undefined && b !== undefined) {
      nextBase.push(r);
    } else if (dirty && same(b, r)) {
      merged.push(l);
      nextBase.push(b);
    } else if (dirty) {
      const rebased = rebase(l, b, r, onDiscardedEdit);
      merged.push(rebased.item);
      nextBase.push(r);
      if (rebased.overlapped) overlaps.push(r.id);
    } else if (l !== undefined && same(l, r)) {
      merged.push(l);
      nextBase.push(l);
    } else {
      merged.push(r);
      nextBase.push(r);
    }
  }
  for (const l of local) {
    if (remoteIds.has(l.id)) continue;
    const previous = baseById.get(l.id);
    if (!previous) merged.push(l);
    else if (onDiscardedEdit && l !== previous && !same(l, previous)) onDiscardedEdit(l);
  }
  const unchanged = merged.length === local.length && merged.every((x, i) => x === local[i]);
  return { merged: unchanged ? (local as T[]) : merged, base: nextBase, overlaps };
}

function rebase<T extends HasId>(local: T, base: T, remote: T, onDiscardedEdit?: (item: T) => void): { item: T; overlapped: boolean } {
  const result: Record<string, unknown> = { ...(remote as unknown as Record<string, unknown>) };
  const l = local as unknown as Record<string, unknown>;
  const b = base as unknown as Record<string, unknown>;
  const r = remote as unknown as Record<string, unknown>;
  let overlapped = false;
  for (const key of new Set([...Object.keys(l), ...Object.keys(b)])) {
    if (same(l[key], b[key])) continue;
    if (key === "capacity") {
      // An absent map means no overrides. Clearing one member must leave the others intact.
      const before = (b[key] ?? {}) as Record<string, number>;
      const mine = (l[key] ?? {}) as Record<string, number>;
      const capacity = { ...((r[key] ?? {}) as Record<string, number>) };
      for (const id of new Set([...Object.keys(before), ...Object.keys(mine)])) {
        if (before[id] === mine[id]) continue;
        if (capacity[id] !== before[id] && capacity[id] !== mine[id]) overlapped = true;
        if (mine[id] === undefined) delete capacity[id];
        else capacity[id] = mine[id];
      }
      if (Object.keys(capacity).length) result[key] = capacity;
      else delete result[key];
      continue;
    }
    const lists = [l[key], b[key], r[key]];
    if (lists.every((list) => Array.isArray(list) && list.every((item) => typeof (item as HasId)?.id === "string"))) {
      const nested = mergeRemote(l[key] as HasId[], b[key] as HasId[], r[key] as HasId[], () => onDiscardedEdit?.(local));
      result[key] = nested.merged;
      if (nested.overlaps.length) overlapped = true;
    } else {
      result[key] = l[key];
      if (!same(r[key], b[key]) && !same(r[key], l[key])) overlapped = true;
    }
  }
  return { item: result as T, overlapped };
}

export function mergeTasks(local: Task[], base: Task[], remote: Task[], onDiscardedEdit: (task: Task) => void): Merged<Task> {
  const keys = new Map(remote.map((task) => [task.id, task.key]));
  const acceptKeys = (tasks: Task[]) => {
    let changed = false;
    const result = tasks.map((task) => {
      const key = keys.get(task.id);
      if (!key || key === task.key) return task;
      changed = true;
      return { ...task, key };
    });
    return changed ? result : tasks;
  };
  return mergeRemote(acceptKeys(local), acceptKeys(base), remote, onDiscardedEdit);
}

type Raw = Record<string, unknown>;
export function acceptedRevisions(
  tables: readonly string[],
  accepted: Record<string, readonly HasId[]>,
  remote: Record<string, readonly HasId[]>,
  rows: Record<string, readonly Raw[]>,
): { revisions: [string, number][]; subtasks: Raw[] } {
  const revisions: [string, number][] = [];
  const subtasks: Raw[] = [];
  const subtasksOf = new Map<string, Raw[]>();
  for (const r of rows.subtasks ?? []) { const k = r.task_id as string; (subtasksOf.get(k) ?? subtasksOf.set(k, []).get(k)!).push(r); }
  for (const table of tables) {
    const remoteById = new Map((remote[table] ?? []).map((r) => [r.id, r]));
    const rawById = new Map((rows[table] ?? []).map((r) => [r.id as string, r]));
    for (const item of accepted[table] ?? []) {
      const server = remoteById.get(item.id);
      if (!server || (server !== item && !same(item, server))) continue;
      const raw = rawById.get(item.id);
      if (raw) revisions.push([`${table}:${item.id}`, Number(raw.revision ?? 1)]);
      if (table === "tasks") subtasks.push(...(subtasksOf.get(item.id) ?? []));
    }
  }
  return { revisions, subtasks };
}
