"use client";

import { CryptoError } from "./cryptoErrors";
import { resetEncryption, rotateCompromisedIdentity } from "./devices";
import { acceptIdentity, recoverProjectKeys } from "./projectKeys";
import { browserPins, cryptoCtx, keyring, refreshKeys, supabaseGrantServer, useIdentityAlerts, rotateTrustedProject } from "./runtime";
import type { Project } from "../types";
import { supabaseBrowser } from "../supabase/client";
import { changeAuthorityDevice, resetAuthorityWithApproval } from "./authorityLifecycle";


const mine = (userId: string, p: Project) => p.encrypted && !p.locked && p.memberIds.includes(userId) && keyring.has(p.id);

export async function revokeAndRotate(userId: string, deviceId: string, projects: Project[], phrase: string): Promise<{ rotated: number; notSupervisor: number }> {
  const ctx = cryptoCtx(userId);
  await refreshKeys(userId);
  const local=await ctx.store.load(userId);
  if(local?.signingPrivateKey) await changeAuthorityDevice(ctx,phrase,deviceId,true);
  else await rotateCompromisedIdentity(ctx, phrase);
  const { error } = await supabaseBrowser().auth.signOut({ scope: "others" });
  if (error) throw new CryptoError("signOutFailed", "Could not sign out other devices");
  let rotated = 0;
  let notSupervisor = 0;
  for (const p of projects.filter((x) => mine(userId, x))) {
    if (!p.supervisorIds.includes(userId)) {
      notSupervisor++;
      continue;
    }
    await rotateTrustedProject(userId,p.id);
    rotated++;
  }
  return { rotated, notSupervisor };
}

export async function recoverProjects(userId: string, phrase: string): Promise<number> {
  return recoverProjectKeys(cryptoCtx(userId), browserPins(userId), keyring, supabaseGrantServer(), phrase);
}

export async function resetMyEncryption(userId: string): Promise<void> {
  const grants = supabaseGrantServer();
  const mineRows = await grants.listMine(userId);
  await resetEncryption(cryptoCtx(userId));
  for (const projectId of new Set(mineRows.map((g) => g.projectId))) await grants.deleteForUsers(projectId, [userId]).catch(() => undefined);
  keyring.clear();
}

export async function resetManagedEncryption(userId: string, label: string): Promise<{ phrase: string }> {
  const result = await resetAuthorityWithApproval(cryptoCtx(userId), label);
  keyring.clear();
  return result;
}

export async function acceptMemberIdentity(userId: string, memberId: string, projects: Project[], expectedPublicKey: string): Promise<void> {
  const projectIds = projects.filter((p) => p.encrypted && p.memberIds.includes(memberId) && p.supervisorIds.includes(userId)).map((p) => p.id);
  await acceptIdentity(cryptoCtx(userId), browserPins(userId), supabaseGrantServer(), memberId, projectIds, expectedPublicKey);
  useIdentityAlerts.getState().clear(memberId);
}
