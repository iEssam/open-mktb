/**
 * Git/CI status is only worth fetching while something on screen shows it. Components register demand
 * (detail views want fresher data than list dots); the provider polls only while demand exists.
 */
export const DETAIL_POLL_MS = 15_000;
export const LIST_POLL_MS = 60_000;
/** Focus and visibility events refresh only when the data is at least this old. */
export const STALE_AFTER_MS = 30_000;

export type Demand = "detail" | "list";

export function createDemand() {
  const counts: Record<Demand, number> = { detail: 0, list: 0 };
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((l) => l());
  return {
    register(kind: Demand): () => void {
      counts[kind]++;
      notify();
      let done = false;
      return () => { if (done) return; done = true; counts[kind]--; notify(); };
    },
    /** Poll interval for the current demand, or null when nothing on screen needs the data. */
    interval(): number | null {
      return counts.detail > 0 ? DETAIL_POLL_MS : counts.list > 0 ? LIST_POLL_MS : null;
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export const isStale = (lastFetchAt: number | null, now: number) => lastFetchAt === null || now - lastFetchAt >= STALE_AFTER_MS;
