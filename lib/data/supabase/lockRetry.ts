export function lockedRetryDelay(failed: boolean, lockedCount: number, attempt: number): number | null {
  if (!failed || lockedCount === 0) return null;
  return Math.min(60_000, 2_000 * 2 ** Math.max(0, attempt));
}
