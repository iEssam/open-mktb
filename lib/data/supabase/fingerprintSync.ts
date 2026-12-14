import type { Row } from "./mappers";

/**
 * Skip re-reading workspace tables that did not change.
 *
 * `public.sync_fingerprints(w)` returns one hash per table over the rows the caller can see. A periodic refresh
 * reads the fingerprints FIRST, then re-fetches only the tables whose hash moved and reuses the rows it already
 * holds for the rest. Because the fingerprints are taken before the fetch, a write that lands in between moves the
 * hash and is fetched on the next refresh; it can never be marked "seen" without being read.
 *
 * Only plaintext workspaces skip: while any visible project is end-to-end encrypted every table is re-read, so the
 * check that the server withholds no record keeps running on fresh data.
 */
export type Fingerprints = Readonly<Record<string, string>>;

export function parseFingerprints(value: unknown, tables: readonly string[]): Fingerprints | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  for (const t of tables) if (typeof v[t] !== "string" || !/^[0-9a-f]{32}$/.test(v[t] as string)) return null;
  return Object.fromEntries(tables.map((t) => [t, v[t] as string]));
}

export const hasEncryptedProject = (projects: readonly Row[] | undefined): boolean => (projects ?? []).some((p) => p.encrypted === true);

/** Tables whose fingerprint is unchanged and whose previous rows are still held (activity is merged, not held). */
export function unchangedTables(known: Fingerprints | null, next: Fingerprints | null, tables: readonly string[], held: (table: string) => boolean): Set<string> {
  const out = new Set<string>();
  if (!known || !next) return out;
  for (const t of tables) if (known[t] === next[t] && (t === "activity" || held(t))) out.add(t);
  return out;
}

/**
 * What to remember after a refresh: unfetched tables keep the hash read before; a fetched table keeps it only if
 * the hash read after the fetch is the same (nothing landed during the fetch), otherwise it is left out so the next
 * refresh re-reads it.
 */
export function settleFingerprints(before: Fingerprints | null, after: Fingerprints | null, fetched: ReadonlySet<string>): Fingerprints | null {
  if (!before) return null;
  const out: Record<string, string> = {};
  for (const [t, v] of Object.entries(before)) if (!fetched.has(t) || after?.[t] === v) out[t] = v;
  return out;
}
