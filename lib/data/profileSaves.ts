import type { Member } from "../types";

type Patch = Partial<Omit<Member, "id">>;

export class ProfileSaves {
  private seq = 0;
  private pending = new Map<number, { patch: Patch; done: number | null }>();
  begin(patch: Patch): number {
    const id = ++this.seq;
    this.pending.set(id, { patch, done: null });
    return id;
  }
  settle(id: number, now = Date.now()) {
    const p = this.pending.get(id);
    if (p) p.done = now;
  }
  fail(id: number) { this.pending.delete(id); }
  clear() { this.pending.clear(); }
  overlay(member: Member, loadStartedAt: number): Member {
    let out = member;
    for (const [id, p] of [...this.pending].sort((a, b) => a[0] - b[0])) {
      if (p.done !== null && p.done < loadStartedAt) { this.pending.delete(id); continue; }
      out = { ...out, ...p.patch, avatar: p.patch.avatar ? { ...out.avatar, ...p.patch.avatar } : out.avatar };
    }
    return out;
  }
}

export const profileSaves = new ProfileSaves();
