"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseBrowser } from "../supabase/client";
import { acceptOwnDeviceList, completeAuthorityApproval, verifiedDirectory } from "./authorityLifecycle";
import { contentCheckpointFingerprint, verifyTransferredContentCheckpoint, type ContentCheckpoint } from "./contentCheckpoint";
import { directoryFingerprint } from "./deviceAuthority";
import { browserDeviceStore, contentHeadStore } from "./keystore";
import { projectPolicyFingerprint, type ProjectPolicy } from "./projectPolicy";
import { cryptoCtx, keyring, policyCheckpoint, refreshKeys, savePolicyCheckpoint, supabaseGrantServer } from "./runtime";
import { applySetupBundle, checkSetupPolicy, decodeSetupCode, encodeSetupCode, SetupCodeError, type SetupProject, type SetupResult } from "./setupCode";

const sb = () => supabaseBrowser() as unknown as SupabaseClient;

export async function createSetupCode(userId: string, projectIds: string[]): Promise<{ code: string; projects: number }> {
  const ctx = cryptoCtx(userId), local = await browserDeviceStore.load(userId);
  if (!local?.identityPublicKey || !(await completeAuthorityApproval(ctx))) throw new SetupCodeError("deviceNotTrusted");
  const directory = await verifiedDirectory(ctx, userId, local.identityPublicKey);
  const projects: SetupProject[] = [];
  for (const id of projectIds) {
    const policy = policyCheckpoint(userId, id);
    if (!policy?.encrypted) continue;
    const entry: SetupProject = { id, policy: await projectPolicyFingerprint(policy) };
    if (policy.encrypted && await contentHeadStore.isTrusted(userId, id)) {
      const content: ContentCheckpoint = { schema: 1, projectId: id, policySignature: policy.signature, heads: await contentHeadStore.list(userId, id) };
      entry.content = content; entry.contentDigest = await contentCheckpointFingerprint(content);
    }
    projects.push(entry);
  }
  return { code: encodeSetupCode({ v: 1, user: userId, directory: await directoryFingerprint(directory), projects }), projects: projects.length };
}

export async function applySetupCode(userId: string, code: string): Promise<SetupResult & { keysLoaded: number }> {
  const bundle = decodeSetupCode(code, userId);
  const ctx = cryptoCtx(userId);
  const result = await applySetupBundle(bundle, {
    acceptDirectory: (fp) => acceptOwnDeviceList(ctx, fp),
    async acceptProject(p) {
      const { data, error } = await sb().from("projects").select("security_manifest").eq("id", p.id).maybeSingle();
      if (error) throw new SetupCodeError("policyReadError");
      const existing = policyCheckpoint(userId, p.id);
      const accepted = await checkSetupPolicy(p.id, (data?.security_manifest ?? null) as ProjectPolicy | null, p.policy, existing);
      const policy = accepted ?? existing!;
      if (!policy.encrypted) return;
      if (p.content && p.contentDigest) {
        await verifyTransferredContentCheckpoint(p.content, p.id, policy.signature, p.contentDigest);
        await contentHeadStore.advance(userId, p.content.heads);
      }
      if (accepted) savePolicyCheckpoint(userId, accepted);
      if (p.content) await contentHeadStore.trust(userId, p.id);
    },
  });
  const loaded = await refreshKeys(userId);
  return { ...result, keysLoaded: loaded.loaded };
}

export type LockReason =
  | { kind: "device" }
  | { kind: "project-code" }
  | { kind: "rotation" }
  | { kind: "grant-rejected"; reason: string; reasonCode?: import("./cryptoErrors").CryptoErrorCode }
  | { kind: "no-key" }
  | { kind: "loading" };

export async function projectLockReason(userId: string, projectId: string, rotationRequired: boolean, deviceReady: boolean): Promise<LockReason> {
  if (!deviceReady) return { kind: "device" };
  const policy = policyCheckpoint(userId, projectId);
  if (!policy || (policy.encrypted && !(await contentHeadStore.isTrusted(userId, projectId)))) return { kind: "project-code" };
  if (keyring.has(projectId)) return rotationRequired ? { kind: "rotation" } : { kind: "loading" };
  const loaded = await refreshKeys(userId);
  if (keyring.has(projectId)) return rotationRequired ? { kind: "rotation" } : { kind: "loading" };
  const rejected = loaded.rejected.find((r) => r.projectId === projectId);
  if (rejected) return { kind: "grant-rejected", reason: rejected.reason, reasonCode: rejected.reasonCode };
  const local = await browserDeviceStore.load(userId);
  const mine = local ? (await supabaseGrantServer().listForProject(projectId)).some((g) => g.recipientUserId === userId && g.recipientDeviceId === local.deviceId) : false;
  if (mine) return { kind: "grant-rejected", reason: "deviceGrantPolicyMismatch", reasonCode: "deviceGrantPolicyMismatch" };
  return rotationRequired ? { kind: "rotation" } : { kind: "no-key" };
}
