import type { Task } from "../types";

export const RANK_STEP = 1024;

export function byRank(a: Pick<Task, "rank" | "createdAt" | "id">, b: Pick<Task, "rank" | "createdAt" | "id">): number {
  const ra = a.rank ?? null, rb = b.rank ?? null;
  if (ra !== null && rb !== null) return ra - rb || a.id.localeCompare(b.id);
  if (ra !== null) return -1;
  if (rb !== null) return 1;
  return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
}

export const sortByRank = <T extends Pick<Task, "rank" | "createdAt" | "id">>(tasks: readonly T[]): T[] => [...tasks].sort(byRank);

export function rankBetween(before: number | null, after: number | null): number {
  if (before === null && after === null) return RANK_STEP;
  if (before === null) return (after as number) - RANK_STEP;
  if (after === null) return before + RANK_STEP;
  return (before + after) / 2;
}

export function rankAtStart(tasks: readonly Pick<Task, "rank">[]): number {
  const ranks = tasks.map((t) => t.rank).filter((r): r is number => typeof r === "number");
  return ranks.length ? Math.min(...ranks) - RANK_STEP : RANK_STEP;
}

export function rankAtEnd(tasks: readonly Pick<Task, "rank">[]): number {
  const ranks = tasks.map((t) => t.rank).filter((r): r is number => typeof r === "number");
  return ranks.length ? Math.max(...ranks) + RANK_STEP : RANK_STEP;
}

export function planMove(ordered: readonly Pick<Task, "id" | "rank">[], id: string, toIndex: number): Record<string, number> {
  const from = ordered.findIndex((t) => t.id === id);
  if (from < 0) return {};
  const rest = ordered.filter((t) => t.id !== id);
  const at = Math.max(0, Math.min(toIndex, rest.length));
  if (from === at) return {};
  const next = [...rest.slice(0, at), ordered[from], ...rest.slice(at)];
  const before = at > 0 ? rest[at - 1].rank ?? null : null;
  const after = at < rest.length ? rest[at].rank ?? null : null;
  const neighboursRanked = (at === 0 || before !== null) && (at === rest.length || after !== null);
  const room = before === null || after === null || after - before > 1e-6;
  if (neighboursRanked && room && rest.every((t) => t.rank != null)) return { [id]: rankBetween(before, after) };
  const out: Record<string, number> = {};
  next.forEach((t, i) => {
    const r = (i + 1) * RANK_STEP;
    if (t.rank !== r) out[t.id] = r;
  });
  return out;
}

export function planInsert(rest: readonly Pick<Task, "id" | "rank">[], id: string, toIndex: number): Record<string, number> {
  const list = rest.filter((t) => t.id !== id);
  const at = Math.max(0, Math.min(toIndex, list.length));
  const before = at > 0 ? list[at - 1].rank ?? null : null;
  const after = at < list.length ? list[at].rank ?? null : null;
  const room = before === null || after === null || after - before > 1e-6;
  if (list.every((t) => t.rank != null) && room) return { [id]: rankBetween(before, after) };
  const out: Record<string, number> = {};
  [...list.slice(0, at), { id, rank: null }, ...list.slice(at)].forEach((t, i) => {
    const r = (i + 1) * RANK_STEP;
    if (t.rank !== r) out[t.id] = r;
  });
  return out;
}

export function dropIndex(list: readonly { id: string }[], overId: string, after: boolean, draggedId: string): number {
  if (overId === draggedId) return Math.max(0, list.findIndex((t) => t.id === draggedId));
  const rest = list.filter((t) => t.id !== draggedId);
  const i = rest.findIndex((t) => t.id === overId);
  return i < 0 ? rest.length : i + (after ? 1 : 0);
}

export function boardPlacement(column: readonly Pick<Task, "id" | "rank">[], draggedId: string, over: { id: string; after: boolean } | null): Record<string, number> {
  const index = over ? dropIndex(column, over.id, over.after, draggedId) : column.filter((t) => t.id !== draggedId).length;
  return column.some((t) => t.id === draggedId) ? planMove(column, draggedId, index) : planInsert(column, draggedId, index);
}
