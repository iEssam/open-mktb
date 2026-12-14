import { projectPolicyFingerprint, type ProjectPolicy } from "./projectPolicy";
import { inviteFailure, InviteFlowError, type InviteFailure } from "./inviteErrors";
import { InviteCodeError } from "./inviteCodes";
import { CryptoError } from "./cryptoErrors";
import { codeOf, reasonOf } from "../errors";

export type InvitationStatus = "invited" | "accepted" | "added" | "joined" | "declined" | "cancelled";
export interface Invitation { id: string; workspace_id?: string; project_id: string; inviter_id: string; invitee_id: string; status: InvitationStatus; created_at: string; updated_at: string }

export function nextStep(inv: Pick<Invitation, "status" | "inviter_id">, viewerId: string): { actor: "inviter" | "invitee" | "none"; mine: boolean } {
  const actor = inv.status === "invited" || inv.status === "added" ? "invitee" : inv.status === "accepted" ? "inviter" : "none";
  return { actor, mine: actor === "invitee" ? viewerId !== inv.inviter_id : actor === "inviter" ? viewerId === inv.inviter_id : false };
}

export async function findAnchor(manifest: ProjectPolicy, fingerprint: string): Promise<ProjectPolicy | null> {
  let depth = 0;
  for (let cur: ProjectPolicy | null = manifest; cur && depth < 256; cur = cur.previous, depth++) {
    if ((await projectPolicyFingerprint(cur)) === fingerprint) return cur;
  }
  return null;
}


export type AddedResult = { ok: true } | { ok: false; reason: "timeout" | "aborted" | "refused"; failure?: InviteFailure };
export async function waitForAdded(confirm: () => Promise<void>, options: { signal?: AbortSignal; timeoutMs?: number; intervalMs?: number } = {}): Promise<AddedResult> {
  const { signal, timeoutMs = 60_000, intervalMs = 2000 } = options, deadline = Date.now() + timeoutMs;
  let failure: InviteFailure | undefined;
  do {
    if (signal?.aborted) return { ok: false, reason: "aborted" };
    try { await confirm(); return { ok: true }; }
    catch (e) {
      if (reasonOf(e) === "invitation_not_ready") failure = undefined;
      else if (e instanceof InviteFlowError || e instanceof InviteCodeError || e instanceof CryptoError || codeOf(e)) return { ok: false, reason: "refused", failure: inviteFailure(e) };
      else failure = inviteFailure(e);
    }
    if (Date.now() + intervalMs >= deadline) break;
    await new Promise((r) => setTimeout(r, intervalMs));
  } while (true);
  return signal?.aborted ? { ok: false, reason: "aborted" } : { ok: false, reason: "timeout", failure };
}

export function mergeInvitationPages(open: readonly Invitation[], closed: readonly Invitation[]): Invitation[] {
  const byId = new Map<string, Invitation>();
  for (const inv of [...closed, ...open]) {
    const seen = byId.get(inv.id);
    if (!seen || seen.updated_at <= inv.updated_at) byId.set(inv.id, inv);
  }
  return [...byId.values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
}
