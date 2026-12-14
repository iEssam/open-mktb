"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseBrowser } from "../supabase/client";
import { REFRESH_DATA } from "../data/supabase";
import type { Project } from "../types";
import { acceptDeviceCheckpoint, completeAuthorityApproval, verifiedDirectory } from "./authorityLifecycle";
import { contentCheckpointFingerprint, verifyTransferredContentCheckpoint, type ContentCheckpoint } from "./contentCheckpoint";
import { directoryFingerprint } from "./deviceAuthority";
import { decodeInviteCode, decodeJoinCode, encodeInviteCode, encodeJoinCode, INVITE_CODE_MAX, InviteCodeError } from "./inviteCodes";
import { InviteFlowError } from "./inviteErrors";
import { CryptoError } from "./cryptoErrors";
import { browserDeviceStore, contentHeadStore, inviteStore } from "./keystore";
import { acceptMemberIdentity } from "./lifecycle";
import { projectPolicyFingerprint, type ProjectPolicy } from "./projectPolicy";
import { assertProjectWriteAuthority, cryptoCtx, keyring, policyCheckpoint, refreshKeys, savePolicyCheckpoint } from "./runtime";
import { supabaseKeyServer } from "./supabase-server";

const sb = () => supabaseBrowser() as unknown as SupabaseClient;

export { nextStep, findAnchor, waitForAdded, type AddedResult, type Invitation, type InvitationStatus } from "./inviteState";
import type { Invitation } from "./inviteState";
import { findAnchor, mergeInvitationPages, waitForAdded } from "./inviteState";
import { codedError } from "../errors";

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await sb().rpc(name, args);
  if (error) throw codedError(error);
  return data as T;
}
const OPEN_STATUSES = ["invited", "accepted", "added"] as const;
const PAGE = 500;
const RECENT_CLOSED = 100;
// content_checkpoint is deliberately excluded: the join flow reads it on demand.
const INVITATION_COLUMNS = "id,workspace_id,project_id,inviter_id,invitee_id,status,created_at,updated_at";
const CLOSED_MAX_AGE_MS = 5 * 60_000;
let closedCache: { items: Invitation[]; openIds: Set<string>; at: number } | null = null;
/** Forget the cached closed history (call when the signed-in user changes). */
export const resetInvitationCache = () => { closedCache = null; };
export async function listInvitations(): Promise<Invitation[]> {
  const open: Invitation[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await sb().from("project_invitations").select(INVITATION_COLUMNS).in("status", OPEN_STATUSES).order("created_at", { ascending: false }).order("id").range(from, from + PAGE - 1);
    if (error) throw new InviteFlowError("readInvitations");
    open.push(...((data ?? []) as unknown as Invitation[]));
    if (!data || data.length < PAGE) break;
  }
  const openIds = new Set(open.map((i) => i.id));
  // Closed history only changes when an open invitation closes, so reuse it unless one did (or it is old).
  const closedChanged = !closedCache || Date.now() - closedCache.at > CLOSED_MAX_AGE_MS || [...closedCache.openIds].some((id) => !openIds.has(id));
  if (closedChanged) {
    const { data, error } = await sb().from("project_invitations").select(INVITATION_COLUMNS).not("status", "in", `(${OPEN_STATUSES.join(",")})`).order("created_at", { ascending: false }).limit(RECENT_CLOSED);
    if (error) throw new InviteFlowError("readInvitations");
    closedCache = { items: (data ?? []) as unknown as Invitation[], openIds, at: Date.now() };
  } else if (closedCache) closedCache.openIds = openIds;
  return mergeInvitationPages(open, closedCache?.items ?? []);
}
export const inviteMember = (projectId: string, inviteeId: string) => rpc<Invitation>("invite_to_project", { p_project: projectId, p_invitee: inviteeId });
export const cancelInvitation = (id: string) => rpc<Invitation>("cancel_project_invitation", { p_id: id });
export const declineInvitation = (id: string) => rpc<Invitation>("answer_project_invitation", { p_id: id, p_accept: false });

async function trustedOwnDirectory(userId: string) {
  const ctx = cryptoCtx(userId), local = await browserDeviceStore.load(userId);
  if (!local?.identityPublicKey || !(await completeAuthorityApproval(ctx))) throw new InviteFlowError("untrustedDevice");
  return { ctx, directory: await verifiedDirectory(ctx, userId, local.identityPublicKey) };
}

export async function createInvitationCode(userId: string, inv: Invitation, projectName: string): Promise<string> {
  if (inv.inviter_id !== userId || (inv.status !== "invited" && inv.status !== "accepted")) throw new InviteFlowError("cannotIssueInvite");
  const { directory } = await trustedOwnDirectory(userId);
  const policy = policyCheckpoint(userId, inv.project_id);
  if (!policy?.encrypted) throw new InviteFlowError("policyRequired");
  if (!(await contentHeadStore.isTrusted(userId, inv.project_id))) throw new InviteFlowError("projectNotTrusted");
  const content: ContentCheckpoint = { schema: 1, projectId: inv.project_id, policySignature: policy.signature, heads: await contentHeadStore.list(userId, inv.project_id) };
  const contentDigest = await contentCheckpointFingerprint(content);
  const common = { invite: inv.id, project: inv.project_id, name: projectName.slice(0, 120), supervisor: userId, invitee: inv.invitee_id,
    directory: await directoryFingerprint(directory), policy: await projectPolicyFingerprint(policy), contentDigest };
  const attached = await sb().rpc("set_invitation_checkpoint", { p_id: inv.id, p_checkpoint: content });
  if (!attached.error) return checkedCode(encodeInviteCode({ v: 2, ...common }));
  if (!missingFunction(attached.error)) throw new Error(attached.error.message);
  return checkedCode(encodeInviteCode({ v: 1, ...common, content }), MAX_EMBEDDED_CODE);
}

const MAX_EMBEDDED_CODE = 4_000_000;
const missingFunction = (e: { message: string; code?: string }) => e.code === "PGRST202";
function checkedCode(code: string, max = INVITE_CODE_MAX): string {
  if (code.length > max) throw new InviteFlowError("codeTooLarge");
  return code;
}

async function transferredCheckpoint(inv: Invitation, digest: string): Promise<ContentCheckpoint> {
  const { data, error } = await sb().from("project_invitations").select("content_checkpoint").eq("id", inv.id).maybeSingle();
  if (error) throw new InviteFlowError("readInvitation");
  const checkpoint = data?.content_checkpoint as ContentCheckpoint | null | undefined;
  if (!checkpoint) throw new InviteCodeError("missingCheckpoint");
  if ((await contentCheckpointFingerprint(checkpoint)) !== digest) throw new InviteCodeError("checkpointMismatch");
  return checkpoint;
}

export async function acceptInvitationCode(userId: string, inv: Invitation, code: string): Promise<{ projectName: string }> {
  const bundle = decodeInviteCode(code, userId);
  if (bundle.invite !== inv.id || bundle.project !== inv.project_id || bundle.supervisor !== inv.inviter_id) throw new InviteCodeError("wrongInvitation");
  const ctx = cryptoCtx(userId);
  const keys = await supabaseKeyServer().getUserKeys(inv.inviter_id);
  if (!keys) throw new InviteFlowError("inviterNoEncryption");
  await acceptDeviceCheckpoint(ctx, inv.inviter_id, keys.identityPublicKey, bundle.directory);
  await acceptMemberIdentity(userId, inv.inviter_id, [], keys.identityPublicKey);
  const content = bundle.v === 2 && bundle.contentDigest ? await transferredCheckpoint(inv, bundle.contentDigest) : bundle.content;
  await inviteStore.save(userId, { inviteId: inv.id, projectId: inv.project_id, name: bundle.name, supervisor: inv.inviter_id, policy: bundle.policy, content, contentDigest: bundle.contentDigest });
  if (inv.status === "invited") await rpc("answer_project_invitation", { p_id: inv.id, p_accept: true });
  return { projectName: bundle.name };
}

export async function createJoinCode(userId: string, inv: Invitation): Promise<string> {
  if (inv.invitee_id !== userId || inv.status !== "accepted") throw new InviteFlowError("cannotIssueJoin");
  if (!(await inviteStore.load(userId, inv.id))) throw new InviteFlowError("verifyOnDevice");
  const { directory } = await trustedOwnDirectory(userId);
  return encodeJoinCode({ v: 1, invite: inv.id, project: inv.project_id, user: userId, directory: await directoryFingerprint(directory) });
}

export async function acceptJoinCode(userId: string, inv: Invitation, code: string, projects: Project[]): Promise<void> {
  const bundle = decodeJoinCode(code);
  if (inv.inviter_id !== userId || inv.status !== "accepted") throw new InviteFlowError("notWaitingForJoin");
  if (bundle.invite !== inv.id || bundle.project !== inv.project_id || bundle.user !== inv.invitee_id) throw new InviteCodeError("wrongInvitation");
  const keys = await supabaseKeyServer().getUserKeys(inv.invitee_id);
  if (!keys) throw new InviteFlowError("inviteeNoEncryption");
  await acceptDeviceCheckpoint(cryptoCtx(userId), inv.invitee_id, keys.identityPublicKey, bundle.directory);
  await acceptMemberIdentity(userId, inv.invitee_id, projects, keys.identityPublicKey);
}

export const confirmAddedWhenReady = (inv: Invitation, options: { signal?: AbortSignal; timeoutMs?: number } = {}) =>
  waitForAdded(() => rpc("confirm_project_invitation_added", { p_id: inv.id }).then(() => undefined), options);

export async function finishJoin(userId: string, inv: Invitation): Promise<"opened" | "waiting"> {
  const record = await inviteStore.load(userId, inv.id);
  if (!record) throw new InviteFlowError("verificationLost");
  if (!policyCheckpoint(userId, inv.project_id)?.members.includes(userId) || !keyring.has(inv.project_id)) {
    const { data, error } = await sb().from("projects").select("security_manifest").eq("id", inv.project_id).maybeSingle();
    if (error) throw new InviteFlowError("readProject");
    const manifest = data?.security_manifest as ProjectPolicy | null | undefined;
    if (!manifest) return "waiting";
    const anchor = await findAnchor(manifest, record.policy);
    if (!anchor) throw new InviteFlowError("policyMismatch");
    const existing = policyCheckpoint(userId, inv.project_id);
    if (!existing || existing.revision < anchor.revision) savePolicyCheckpoint(userId, anchor);
    if (record.content && record.contentDigest) {
      const checkpoint = record.content as ContentCheckpoint;
      await verifyTransferredContentCheckpoint(checkpoint, inv.project_id, anchor.signature, record.contentDigest);
      await contentHeadStore.advance(userId, checkpoint.heads);
      await contentHeadStore.trust(userId, inv.project_id);
    }
    window.dispatchEvent(new Event(REFRESH_DATA));
    await new Promise((r) => setTimeout(r, 1500));
    await refreshKeys(userId);
  }
  if (!keyring.has(inv.project_id) || !policyCheckpoint(userId, inv.project_id)?.members.includes(userId)) return "waiting";
  try { await assertProjectWriteAuthority(userId, inv.project_id); }
  catch (e) {
    throw e instanceof CryptoError && (e.code === "rotationBeforeWriting" || e.code === "revocationRequiresRotation")
      ? new InviteFlowError("rotationRequired") : new InviteFlowError("memberVerification");
  }
  await rpc("confirm_project_invitation_joined", { p_id: inv.id });
  await inviteStore.remove(userId, inv.id);
  return "opened";
}
