import type { Invitation } from "../crypto/inviteState";


export const isOpen = (i: Pick<Invitation, "status">) => i.status === "invited" || i.status === "accepted" || i.status === "added";

export function pendingFor(items: readonly Invitation[], meId: string): Invitation[] {
  const byProject = new Map<string, Invitation>();
  for (const inv of items) {
    if (inv.invitee_id !== meId || !isOpen(inv)) continue;
    const seen = byProject.get(inv.project_id);
    if (!seen || seen.created_at < inv.created_at) byProject.set(inv.project_id, inv);
  }
  return [...byProject.values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export type SidebarEntry<P> = { kind: "invite"; invitation: Invitation } | { kind: "project"; project: P };

export function sidebarEntries<P extends { id: string; memberIds: string[] }>(projects: readonly P[], items: readonly Invitation[], meId: string): SidebarEntry<P>[] {
  const pending = pendingFor(items, meId);
  const inviting = new Set(pending.map((i) => i.project_id));
  return [
    ...pending.map((invitation) => ({ kind: "invite" as const, invitation })),
    ...projects.filter((p) => p.memberIds.includes(meId) && !inviting.has(p.id)).map((project) => ({ kind: "project" as const, project })),
  ];
}

export type JoinPhase = "paste" | "send-join" | "opening" | "failed" | "ready" | "gone";

export function joinPhase(
  inv: Pick<Invitation, "status"> | undefined,
  state: { hasRecord: boolean; note?: unknown; projectUnlocked: boolean },
): JoinPhase {
  if (!inv || inv.status === "declined" || inv.status === "cancelled") return "gone";
  if (inv.status === "joined") return state.projectUnlocked ? "ready" : "opening";
  if (inv.status === "invited" || !state.hasRecord) return "paste";
  if (state.note) return "failed";
  if (inv.status === "accepted") return "send-join";
  return "opening";
}

export const waitingOnInviter = (phase: JoinPhase) => phase === "send-join";

export function inviteBadge(inv: Pick<Invitation, "status">, opened: boolean): { key: "waitingSupervisor" | "openingProject" | "newInvitation"; glow: boolean } {
  const key = inv.status === "accepted" ? "waitingSupervisor" : inv.status === "added" ? "openingProject" : "newInvitation";
  return { key, glow: inv.status === "invited" && !opened };
}

export type ProjectView = "join" | "loading" | "fetch-error" | "missing" | "reveal" | "project";
export function projectView(s: {
  inv: Pick<Invitation, "status"> | undefined; joining: boolean; projectInStore: boolean; unlocked: boolean;
  invitesLoaded: boolean; invitesError: boolean; revealPending: boolean;
}): ProjectView {
  const ready = s.inv?.status === "joined" && s.unlocked;
  if (s.inv && (isOpen(s.inv) || (s.joining && !ready))) return "join";
  if (!s.inv && s.joining) return "join";
  if (!s.projectInStore) return s.invitesError ? "fetch-error" : !s.invitesLoaded ? "loading" : "missing";
  return ready && s.revealPending ? "reveal" : "project";
}

export function singleFlight<T>() {
  const inFlight = new Map<string, Promise<T>>();
  return (key: string, run: () => Promise<T>): Promise<T> => {
    const running = inFlight.get(key);
    if (running) return running;
    const p = run().finally(() => inFlight.delete(key));
    inFlight.set(key, p);
    return p;
  };
}

type Scope = { workspaceId?: string; userId: string; inviteId: string };
const scoped = (kind: string, s: Scope) => `mktb-invite-${kind}:${s.workspaceId ?? "-"}:${s.userId}:${s.inviteId}`;
export const revealKey = (s: Scope) => scoped("reveal", s);
export const openedKey = (s: Scope) => scoped("opened", s);
const read = (key: string): string | null => { try { return typeof window === "undefined" ? null : window.localStorage.getItem(key); } catch { return null; } };

export function markJoinScreenShown(s: Scope) {
  try {
    if (read(revealKey(s)) !== "done") window.localStorage.setItem(revealKey(s), "pending");
    window.localStorage.setItem(openedKey(s), "1");
  } catch {   }
}
export const revealPending = (s: Scope) => read(revealKey(s)) === "pending";
export const invitationOpened = (s: Scope) => read(openedKey(s)) === "1";
export function markRevealDone(s: Scope) {
  try { window.localStorage.setItem(revealKey(s), "done"); } catch {   }
}
