/**
 * What the palette remembers about what you opened: only entry ids, a count and a time, kept in this browser. Titles are
 * never stored, so nothing readable about an encrypted project is written to disk. Ids that no longer exist are ignored.
 */
export interface HistoryItem {
  id: string;
  count: number;
  last: number;
}

export const HISTORY_LIMIT = 40;
const DAY = 86_400_000;

/** Frecency: how often, weighted by how recently. Each visit counts for half as much every week. */
export function frecency(item: HistoryItem, now: number): number {
  const age = Math.max(0, now - item.last) / (7 * DAY);
  return item.count * 0.5 ** age;
}

export function record(history: readonly HistoryItem[], id: string, now: number): HistoryItem[] {
  const existing = history.find((item) => item.id === id);
  const next = history.filter((item) => item.id !== id);
  next.push({ id, count: (existing ? Math.min(existing.count, 20) : 0) + 1, last: now });
  return next.sort((a, b) => frecency(b, now) - frecency(a, now)).slice(0, HISTORY_LIMIT);
}

/** A bonus of up to 15% for things you open often, so a clear text match always beats a habit. */
export function boost(item: HistoryItem | undefined, now: number): number {
  if (!item) return 1;
  return 1 + Math.min(0.15, frecency(item, now) * 0.03);
}

/** Most recently opened first. */
export function recents(history: readonly HistoryItem[], exists: (id: string) => boolean, limit: number): string[] {
  return history.filter((item) => exists(item.id)).sort((a, b) => b.last - a.last).slice(0, limit).map((item) => item.id);
}

const key = (userId: string) => `mktb.command-history:${userId}`;

export function load(userId: string): HistoryItem[] {
  if (!userId || typeof localStorage === "undefined") return [];
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key(userId)) ?? "[]");
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((v): v is HistoryItem => !!v && typeof v.id === "string" && Number.isFinite(v.count) && Number.isFinite(v.last))
      .slice(0, HISTORY_LIMIT);
  } catch {
    return [];
  }
}

export function save(userId: string, history: readonly HistoryItem[]): void {
  if (!userId || typeof localStorage === "undefined") return;
  try {
    if (history.length) localStorage.setItem(key(userId), JSON.stringify(history));
    else localStorage.removeItem(key(userId));
  } catch {
    /* storage full or blocked: the palette works the same without it */
  }
}
