import type { Row } from "./mappers";

/**
 * Incremental activity sync for plaintext projects.
 *
 * The cursor is the server-assigned `synced_at` (never the client-supplied `at`).
 * A row can commit after a row with a later `synced_at`, so every incremental read
 * starts OVERLAP_MS before the cursor and results are de-duplicated by id.
 */
export const OVERLAP_MS = 2 * 60_000;
export const FULL_RELOAD_EVERY_MS = 60 * 60_000;
const EPOCH = "1970-01-01T00:00:00.000Z";

const time = (v: unknown): number => (typeof v === "string" ? Date.parse(v) : NaN);

/** Highest valid server timestamp seen so far; null if rows lack one (column not deployed yet). */
export function advanceCursor(prev: string | null, rows: readonly Row[]): string | null {
  let best = prev === null ? NaN : Date.parse(prev);
  for (const r of rows) {
    const t = time(r.synced_at);
    if (Number.isNaN(t)) return null;
    if (Number.isNaN(best) || t > best) best = t;
  }
  return Number.isNaN(best) ? EPOCH : new Date(best).toISOString();
}

export const incrementalFrom = (cursor: string): string => new Date(Math.max(0, Date.parse(cursor) - OVERLAP_MS)).toISOString();

export function canSyncIncrementally(cursor: string | null, lastFullAt: number, now: number): cursor is string {
  return cursor !== null && now - lastFullAt < FULL_RELOAD_EVERY_MS;
}

/**
 * Combine activity already held for plaintext projects with freshly fetched rows.
 * Fresh rows win; rows of encrypted projects always come from the fresh full read only,
 * and rows whose task no longer exists are dropped.
 */
export function mergeActivity(existing: readonly Row[], fetched: readonly Row[], tasks: readonly Row[], encryptedProjects: ReadonlySet<string>): Row[] {
  const projectOf = new Map(tasks.map((t) => [t.id as string, t.project_id as string]));
  const byId = new Map<string, Row>();
  for (const r of existing) {
    const p = projectOf.get(r.task_id as string);
    if (p !== undefined && !encryptedProjects.has(p)) byId.set(r.id as string, r);
  }
  for (const r of fetched) byId.set(r.id as string, r);
  return [...byId.values()];
}
