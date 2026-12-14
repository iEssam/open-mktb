
export interface CapacityChange {
  userId: string;
  points: number | null;
}

export function capacityChanges(before: Record<string, number> | undefined, after: Record<string, number> | undefined): CapacityChange[] {
  const a = before ?? {}, b = after ?? {};
  const users = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
  const out: CapacityChange[] = [];
  for (const userId of users) {
    const was = userId in a ? a[userId] : null, now = userId in b ? b[userId] : null;
    if (was !== now) out.push({ userId, points: now });
  }
  return out;
}

export const ECHO_WINDOW_MS = 15_000;

export class CapacityEchoGuard {
  private pending = new Map<string, { points: number | null; until: number }>();
  static key(sprintId: string, userId: string) { return `${sprintId}|${userId}`; }
  expect(sprintId: string, userId: string, points: number | null, now = Date.now()) {
    this.pending.set(CapacityEchoGuard.key(sprintId, userId), { points, until: now + ECHO_WINDOW_MS });
  }
  forget(sprintId: string, userId: string) { this.pending.delete(CapacityEchoGuard.key(sprintId, userId)); }
  clear() { this.pending.clear(); }
  admit(sprintId: string, userId: string, points: number | null, now = Date.now()): boolean {
    const key = CapacityEchoGuard.key(sprintId, userId), want = this.pending.get(key);
    if (!want) return true;
    if (now > want.until) { this.pending.delete(key); return true; }
    if (want.points === points) { this.pending.delete(key); return true; }
    return false;
  }
}
