"use client";

import { CryptoError } from "./cryptoErrors";

import type { SupabaseClient } from "@supabase/supabase-js";
import { create } from "zustand";
import type { ProjectKeys } from "../data/supabase/codec";
import { assertWorkspaceScope, workspaceScope } from "../data/workspaceScope";
import { supabaseBrowser } from "../supabase/client";
import type { Ctx } from "./devices";
import { browserDeviceStore, workspaceOperationJournal, contentHeadStore, sharedContentHeads } from "./keystore";
import { DeletedHeadError } from "./contentHeadCache";
import { DeletedContentError } from "./contentCheckpoint";
import { contentHead, assertObservedRecordsPresent } from "./contentCheckpoint";
import { Keyring, loadGrants, desiredGrants, type GrantRow, type GrantServer, type LoadResult, type PinStore } from "./projectKeys";
import { newProjectKeyBytes, decryptText, encryptText, envelopeVersion, isEnvelope } from "./aead";
import { supabaseKeyServer } from "./supabase-server";
import { identityPublicKey } from "./identity";
import { delegatedAuthority, policyAllowsGrant, policyMatches, policyAuthoritiesMatch, projectPolicyFingerprint, unsignedProjectPolicy, projectPolicySigningPayload, verifyProjectPolicy, type ProjectAuthorities, type ProjectPolicy, type PolicyProject } from "./projectPolicy";
import { signAuthorizedOperation, verifyAuthorizedOperation, verifiedDirectory } from "./authorityLifecycle";
import { isDefinitiveRejection } from "./operationErrors";
import { insertMissingGrants } from "./grantPersistence";
import { codedError } from "../errors";

export const keyring = new Keyring();

export const cryptoCtx = (userId: string): Ctx => ({ server: supabaseKeyServer(), store: browserDeviceStore, userId });

export function browserPins(me: string): PinStore {
  const key = `office-pins-v2:${me}`;
  const read = (): Record<string, string> => {
    try {
      return JSON.parse(window.localStorage.getItem(key) ?? "{}") as Record<string, string>;
    } catch {
      return {};
    }
  };
  return {
    get: (userId) => read()[userId] ?? null,
    set: (userId, pub) => {
      window.localStorage.setItem(key, JSON.stringify({ ...read(), [userId]: pub }));
    },
    delegated: (projectId, userId) => delegatedAuthority(policyCheckpoint(me, projectId), userId),
  };
}

export function policyCheckpoint(userId: string, projectId: string): ProjectPolicy | null {
  const raw = window.localStorage.getItem(`office-policy-v2:${userId}:${projectId}`);
  return raw ? JSON.parse(raw) as ProjectPolicy : null;
}

function checkpointSaysEncrypted(key: string): boolean {
  const raw = window.localStorage.getItem(key);
  if (raw === null) return false;
  try { return (JSON.parse(raw) as ProjectPolicy | null)?.encrypted === true; } catch { return true; }
}

export function hasEncryptedProjectCheckpoint(userId: string, projectId: string): boolean {
  return checkpointSaysEncrypted(`office-policy-v2:${userId}:${projectId}`) || checkpointSaysEncrypted(`office-policy-v1:${userId}:${projectId}`);
}

export function savePolicyCheckpoint(userId: string, policy: ProjectPolicy) {
  if (!policy.encrypted && hasEncryptedProjectCheckpoint(userId, policy.projectId)) {
    throw new CryptoError("policyDowngrade", "Cannot replace an encrypted project checkpoint with an unencrypted policy");
  }
  window.localStorage.setItem(`office-policy-v2:${userId}:${policy.projectId}`, JSON.stringify(policy));
}
export async function migratePolicyCheckpoints(userId:string):Promise<void> {
  const prefix=`office-policy-v1:${userId}:`,pins=browserPins(userId);
  const checkpoints = Object.keys(window.localStorage).filter(k => k.startsWith(prefix));
  if (!checkpoints.length) return;
  const local=await browserDeviceStore.load(userId);
  const ownRoot=local?.identityPublicKey ?? (local?.identitySeed ? identityPublicKey(local.identitySeed) : null);
  for(const key of checkpoints) {
    try {
      const policy=JSON.parse(window.localStorage.getItem(key)!) as ProjectPolicy;
      if(key!==prefix+policy.projectId || policyCheckpoint(userId,policy.projectId)) continue;
      verifyProjectPolicy(policy,{id:policy.projectId,encrypted:policy.encrypted,keyVersion:policy.keyVersion,memberIds:policy.members,supervisorIds:policy.supervisors},id=>id===userId?ownRoot:pins.get(id),null);
      savePolicyCheckpoint(userId,policy);
    } catch {   }
  }
}
let policyUser: string | null = null;
let keyEpoch = 0;
export function bindPolicyUser(userId: string | null) {
  if (policyUser !== userId) { keyEpoch++; keyring.clear(); }
  policyUser = userId;
}

async function projectAuthorities(userId:string,members:string[],projectId:string) {
  const ctx=cryptoCtx(userId),pins=browserPins(userId),local=await browserDeviceStore.load(userId);
  const authorities:ProjectAuthorities={},directories:Record<string,string>={};
  for(const member of members) {
    const pinned=member===userId ? local?.identityPublicKey : pins.get(member);
    const delegated=pinned ? null : pins.delegated?.(projectId,member) ?? null;
    const root=pinned ?? delegated?.rootKey;
    try {
      if(!root) throw new CryptoError("verifyMembers", "Verify each member's identity and device checkpoint first");
      const directory=await verifiedDirectory(ctx,member,root,delegated?.revocationEpoch);
      authorities[member]={rootKey:root,revocationEpoch:directory.revocationEpoch};
      directories[member]=directory.signature;
    } catch(error) {useIdentityAlerts.getState().add(member);throw error;}
  }
  return {authorities,directories};
}
export async function assertProjectWriteAuthority(userId:string,projectId:string):Promise<void> {
  const policy=policyCheckpoint(userId,projectId);
  if(!policy?.encrypted) throw new CryptoError("verifiedPolicyRequired", "Verified encryption policy required");
  if(!policyAuthoritiesMatch(policy,(await projectAuthorities(userId,policy.members,projectId)).authorities)) throw new CryptoError("rotationBeforeWriting", "A verified device revocation or identity change requires project-key rotation before writing");
}

export async function prepareProjectPolicy(userId: string, project: PolicyProject, isNew = false, verifiedAuthorities?:ProjectAuthorities): Promise<ProjectPolicy> {
  const previous = policyCheckpoint(userId, project.id);
  if (!previous && !isNew) throw new CryptoError("verifyProjectPolicy", "Verify the project checkpoint before editing");
  const authorities=project.encrypted ? verifiedAuthorities ?? (await projectAuthorities(userId,project.memberIds,project.id)).authorities : undefined;
  if (previous && policyMatches(previous, project) && (!authorities || policyAuthoritiesMatch(previous,authorities))) return previous;
  const local = await browserDeviceStore.load(userId);
  if (!local?.signingPrivateKey || !local.identityPublicKey) throw new CryptoError("upgradeDeviceKeys", "Upgrade device keys before approving the project policy");
  const policy = {...unsignedProjectPolicy(project,userId,local.identityPublicKey,previous),...(authorities ? {authorities}:{}),signature:""};
  policy.signature = await signAuthorizedOperation(cryptoCtx(userId),"project-policy",projectPolicySigningPayload(policy));
  return policy;
}

export async function acceptProjectPolicy(userId: string, policy: ProjectPolicy, expectedDigest: string): Promise<void> {
  if ((await projectPolicyFingerprint(policy)) !== expectedDigest.replace(/\s/g, "").toUpperCase()) throw new CryptoError("policyFingerprintMismatch", "Project policy fingerprint does not match");
  if (!policy || policy.schema !== 1 || !policy.signature) throw new CryptoError("invalidPolicy", "Invalid project policy");
  savePolicyCheckpoint(userId, policy);
}

async function acceptRemoteProject(row: Row, members: Row[]): Promise<boolean> {
  if (!policyUser) return false;
  const userId = policyUser;
  const epoch = keyEpoch;
  try {
    const projectId = row.id as string;
    const policy = row.security_manifest as ProjectPolicy | null;
    if (row.encrypted === false) {
      if (isEnvelope(row.name) || isEnvelope(row.goal)) return false;
      return policy?.encrypted !== true && !hasEncryptedProjectCheckpoint(userId, projectId);
    }
    const anchor = policyCheckpoint(userId, projectId);
    if (row.encrypted !== true || !anchor?.encrypted || !await contentHeadStore.isTrusted(userId, projectId)) return false;
    const local = await browserDeviceStore.load(userId);
    if (epoch !== keyEpoch || policyUser !== userId) return false;
    const pins = browserPins(userId);
    const project: PolicyProject = { id: row.id as string, encrypted: !!row.encrypted, keyVersion: row.key_version as number,
      memberIds: members.map(m => m.user_id as string), supervisorIds: members.filter(m => m.role === "supervisor").map(m => m.user_id as string) };
    if (!policy) return false;
    const rootFor = (id: string) => id === userId ? local?.identityPublicKey ?? (local?.identitySeed ? identityPublicKey(local.identitySeed) : null) : pins.get(id);
    const verified = new Set<string>();
    const vouched = new Map<string, string>();
    for (let current: ProjectPolicy | null = policy, depth=0; current && depth<256 && current.signature!==anchor.signature; current=current.previous,depth++) {
      const pinned = rootFor(current.signer);
      const delegated = pinned ? null : delegatedAuthority(current.previous, current.signer);
      const root = pinned ?? delegated?.rootKey ?? null;
      if (delegated) vouched.set(current.signer, delegated.rootKey);
      if (root && await verifyAuthorizedOperation(cryptoCtx(userId),current.signer,root,"project-policy",projectPolicySigningPayload(current),current.signature,delegated?.revocationEpoch)) verified.add(current.signature);
    }
    verifyProjectPolicy(policy, project, (id) => rootFor(id) ?? vouched.get(id) ?? null, anchor,verified);
    savePolicyCheckpoint(userId, policy);
    return true;
  } catch { return false; }
}

type Row = Record<string, unknown>;
const toGrant = (r: Row): GrantRow => ({
  projectId: r.project_id as string,
  version: r.key_version as number,
  recipientUserId: r.recipient_user_id as string,
  recipientDeviceId: r.recipient_device_id as string,
  wrappedKey: r.wrapped_key as string,
  grantedBy: r.granted_by as string,
  signature: r.signature as string,
});

export const GRANT_PAGE = 500;
export async function allGrantPages(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<Row[]> {
  const out: Row[] = [];
  for (let from = 0; ; from += GRANT_PAGE) {
    const { data, error } = await page(from, from + GRANT_PAGE - 1);
    if (error) throw codedError(error);
    const rows = (data as Row[] | null) ?? [];
    out.push(...rows);
    if (rows.length < GRANT_PAGE) return out;
  }
}

export function supabaseGrantServer(): GrantServer {
  const sb = () => supabaseBrowser() as unknown as SupabaseClient;
  return {
    async listMine(userId, deviceId) {
      const rows = await allGrantPages((from, to) => {
        let q = sb().from("project_key_grants").select("*").eq("recipient_user_id", userId).eq("workspace_id", workspaceScope().workspaceId);
        if (deviceId) q = q.eq("recipient_device_id", deviceId);
        return q.order("project_id").order("key_version").order("recipient_user_id").order("recipient_device_id").range(from, to);
      });
      return rows.map(toGrant).filter(grant => policyAllowsGrant(policyCheckpoint(userId, grant.projectId), grant));
    },
    async listForProject(projectId) {
      const rows = await allGrantPages((from, to) => sb().from("project_key_grants").select("*").eq("project_id", projectId)
        .order("key_version").order("recipient_user_id").order("recipient_device_id").range(from, to));
      return rows.map(toGrant);
    },
    async listGrantIds(projectId) {
      const rows = await allGrantPages((from, to) => sb().from("project_key_grants").select("project_id, key_version, recipient_user_id, recipient_device_id").eq("project_id", projectId)
        .order("key_version").order("recipient_user_id").order("recipient_device_id").range(from, to));
      return rows.map((r) => ({ projectId: r.project_id as string, version: Number(r.key_version), recipientUserId: r.recipient_user_id as string, recipientDeviceId: r.recipient_device_id as string }));
    },
    async insert(rows) {
      if(rows.some(g=>!g.signature.startsWith("d2."))) throw new CryptoError("upgradeSigningAuthority", "Upgrade device signing authority before sharing keys");
      await insertMissingGrants(rows.map((g) => ({ project_id: g.projectId, key_version: g.version, recipient_user_id: g.recipientUserId, recipient_device_id: g.recipientDeviceId, wrapped_key: g.wrappedKey, granted_by: g.grantedBy, signature: g.signature })),part=>sb().from("project_key_grants").insert(part));
    },
    async deleteForUsers(projectId, userIds) {
      if (!userIds.length) return;
      const { error } = await sb().from("project_key_grants").delete().eq("project_id", projectId).in("recipient_user_id", userIds);
      if (error) throw codedError(error);
    },
    async deleteForDevice(userId, deviceId) {
      const { error } = await sb().from("project_key_grants").delete().eq("recipient_user_id", userId).eq("recipient_device_id", deviceId);
      if (error) throw codedError(error);
    },
  };
}

export interface PendingProjectTransition {
  operationId:string;
  payload:{workspaceId:string;projectId:string;expectedPolicy:string|null;expectedRevision:number;policy:ProjectPolicy;patch:Row;directories:Record<string,string>;grants:GrantRow[]};
}
export async function commitTrustedProject(userId:string,project:PolicyProject,patch:Row,expectedRevision:number,isNew=false,forceRotate=false):Promise<{policy:ProjectPolicy;revision:number}> {
  const ctx=cryptoCtx(userId), pins=browserPins(userId);
  let pending=await workspaceOperationJournal.load<PendingProjectTransition>(userId,"project",project.id);
  const recovering=!!pending;
  if(!pending) {
    const previous=policyCheckpoint(userId,project.id);
    if(!isNew && !previous) throw new CryptoError("verifyProjectCheckpoint", "Verify the project checkpoint first");
    const verified=project.encrypted ? await projectAuthorities(userId,project.memberIds,project.id) : {authorities:{},directories:{}};
    const rotate=!!project.encrypted && !!previous && (forceRotate || previous.members.some(id=>!project.memberIds.includes(id)) || !policyAuthoritiesMatch(previous,verified.authorities));
    const version=isNew ? 1 : (previous?.keyVersion ?? 1)+(rotate ? 1 : 0);
    const desired={...project,keyVersion:version};
    const policy=await prepareProjectPolicy(userId,desired,isNew,verified.authorities);
    const staged=new Keyring();
    for(const v of keyring.versions(project.id)) staged.add(project.id,v,keyring.rawFor(project.id,v)!);
    if(project.encrypted && (rotate || !staged.has(project.id))) staged.add(project.id,version,newProjectKeyBytes());
    let sealedPatch=patch;
    for(const field of ["name","goal"] as const) {
      const value=patch[field];
      if(!project.encrypted || typeof value!=="string" || isEnvelope(value)) continue;
      const key=await staged.key(project.id,version);
      if(!key) throw new CryptoError("projectKeyUnavailable", "Project key unavailable for sealing the project text");
      sealedPatch={...sealedPatch,[field]:await encryptText(key,version,{table:"projects",projectId:project.id,rowId:project.id,field,revision:expectedRevision+1},value)};
    }
    const directories=verified.directories;
    const grants=project.encrypted ? await desiredGrants(ctx,pins,staged,project.id,policy.members) : [];
    pending={operationId:crypto.randomUUID(),payload:{workspaceId:workspaceScope().workspaceId,projectId:project.id,expectedPolicy:previous?.signature ?? null,expectedRevision,policy,patch:sealedPatch,directories,grants}};
    await workspaceOperationJournal.save(userId,"project",project.id,pending);
  }
  const result=await settleProjectTransition(userId,pending);
  if(recovering) throw new CryptoError("previousOperationRecovered", "The previous project operation was recovered. Reload before applying your next edit.");
  return result;
}

export async function settleProjectTransition(userId:string,pending:PendingProjectTransition):Promise<{policy:ProjectPolicy;revision:number}> {
  const scope = workspaceScope();
  if (pending.payload.workspaceId !== scope.workspaceId) throw new CryptoError("wrongPendingWorkspace", "Pending operation belongs to another workspace");
  const project={id:pending.payload.projectId};
  const {data,error}=await (supabaseBrowser() as unknown as SupabaseClient).rpc("commit_project_transition",{operation_id:pending.operationId,payload:pending.payload});
  if(error) {
    if(isDefinitiveRejection(error)) await workspaceOperationJournal.remove(userId,"project",project.id);
    throw codedError(error);
  }
  assertWorkspaceScope(scope);
  if(!data || data.policy?.signature!==pending.payload.policy.signature) throw new CryptoError("transitionReceiptMismatch", "Project transition receipt mismatch");
  const anchor=policyCheckpoint(userId,project.id);
  if(!anchor || anchor.revision<pending.payload.policy.revision) savePolicyCheckpoint(userId,pending.payload.policy);
  else if(anchor.revision===pending.payload.policy.revision && anchor.signature!==pending.payload.policy.signature) throw new CryptoError("recoveredPolicyConflict", "Recovered policy conflicts with the verified checkpoint");
  if(pending.payload.expectedRevision===0) await contentHeadStore.trust(userId,project.id);
  await refreshKeys(userId);
  if(pending.payload.policy.encrypted && !keyring.rawFor(project.id,pending.payload.policy.keyVersion)) throw new CryptoError("committedKeyUnverified", "The committed key could not be verified. Retry recovery before editing.");
  await workspaceOperationJournal.remove(userId,"project",project.id);
  return {policy:pending.payload.policy,revision:data.revision as number};
}

export async function rotateTrustedProject(userId:string,projectId:string):Promise<void> {
  const previous=policyCheckpoint(userId,projectId);
  if(!previous) throw new CryptoError("verifyCheckpointFirst", "Verify project checkpoint first");
  const {data,error}=await (supabaseBrowser() as unknown as SupabaseClient).from("projects").select("revision,security_manifest").eq("id",projectId).single();
  if(error || data.security_manifest?.signature!==previous.signature) throw new CryptoError("reloadBeforeRotation", "Reload the current verified project before rotating");
  const {data: removals,error: removalError}=await (supabaseBrowser() as unknown as SupabaseClient).from("workspace_project_removals").select("user_id").eq("project_id",projectId);
  if(removalError) throw new Error(removalError.message);
  const removed=new Set((removals ?? []).map(r=>r.user_id));
  await commitTrustedProject(userId,{id:projectId,encrypted:previous.encrypted,keyVersion:previous.keyVersion,memberIds:previous.members.filter(id=>!removed.has(id)),supervisorIds:previous.supervisors.filter(id=>!removed.has(id))},{},data.revision,false,true);
}

export const useIdentityAlerts = create<{ userIds: string[]; add: (id: string) => void; clear: (id: string) => void }>((set) => ({
  userIds: [],
  add: (id) => set((s) => (s.userIds.includes(id) ? s : { userIds: [...s.userIds, id] })),
  clear: (id) => set((s) => ({ userIds: s.userIds.filter((x) => x !== id) })),
}));

export const projectKeys: ProjectKeys = {
  async assertRecordPresent(projectId,table,rowId) {
    if(!policyUser) throw new CryptoError("noWorkspace", "No authenticated workspace");
    if(sharedContentHeads) {
      try { await sharedContentHeads.assertNotDeleted(policyUser,projectId,table,rowId); }
      catch(e) { if(e instanceof DeletedHeadError) throw new DeletedContentError(e.message); throw e; }
      return;
    }
    await contentHeadStore.assertNotDeleted(policyUser,projectId,table,rowId);
  },
  async acceptProtectedField(projectId,table,rowId,field,envelope,parentTaskId) {
    const owner=policyUser,epoch=keyEpoch;
    if(!owner) throw new CryptoError("noWorkspace", "No authenticated workspace");
    if(envelope===null) return sharedContentHeads ? sharedContentHeads.assertAbsent(owner,{projectId,table,rowId,field}) : contentHeadStore.assertAbsent(owner,{projectId,table,rowId,field});
    const head=await contentHead(projectId,table,rowId,field,envelope,parentTaskId);
    if(epoch!==keyEpoch || owner!==policyUser) throw new CryptoError("workspaceChanged", "Workspace changed");
    if(sharedContentHeads) await sharedContentHeads.accept(owner,head);
    else await contentHeadStore.advance(owner,[head]);
  },
  async flushProtectedFields() {
    const owner=policyUser,epoch=keyEpoch;
    if(!owner || !sharedContentHeads) return;
    await sharedContentHeads.flush(owner);
    if(epoch!==keyEpoch || owner!==policyUser) throw new CryptoError("workspaceChanged", "Workspace changed");
  },
  acceptProject: acceptRemoteProject,
  async latest(projectId) {
    const version = keyring.latest(projectId);
    if (version === null) return null;
    const key = await keyring.key(projectId, version);
    return key ? { key, version } : null;
  },
  get: (projectId, version) => keyring.key(projectId, version),
};

export async function verifyContentTombstones(rows:Row[]):Promise<void> {
  const owner=policyUser,epoch=keyEpoch;
  if(!owner) throw new CryptoError("noWorkspace", "No authenticated workspace");
  for(const row of rows) {
    const projectId=row.project_id as string,table=row.table_name as string,rowId=row.row_id as string,revision=row.revision as number;
    if(!policyCheckpoint(owner,projectId) || !await contentHeadStore.isTrusted(owner,projectId)) continue;
    const envelope=row.envelope as string,key=await keyring.key(projectId,envelopeVersion(envelope));
    if(!key) continue;
    const plain=await decryptText(key,{projectId,table,rowId,field:"__deleted",revision},envelope);
    if(plain!==JSON.stringify(["deleted",projectId,table,rowId,revision])) throw new CryptoError("invalidDeletionRecord", "Invalid encrypted deletion record");
    if(epoch!==keyEpoch || owner!==policyUser) throw new CryptoError("workspaceChanged", "Workspace changed");
    await contentHeadStore.advance(owner,[await contentHead(projectId,table,rowId,"__deleted",envelope)]);
  }
}

export async function verifyContentSnapshot(rows:Partial<Record<string,Row[]>>):Promise<void> {
  const owner=policyUser;
  if(!owner) throw new CryptoError("noWorkspace", "No authenticated workspace");
  for(const project of rows.projects ?? []) {
    const id=project.id as string;
    if(project.encrypted !== true || !policyCheckpoint(owner,id)?.encrypted || !await contentHeadStore.isTrusted(owner,id)) continue;
    const observed=await contentHeadStore.list(owner,id);
    assertObservedRecordsPresent(observed,rows as Record<string,{id:unknown}[]>);
  }
}

export async function refreshKeys(userId: string): Promise<LoadResult> {
  const epoch = keyEpoch;
  const pending = new Keyring();
  const result = await loadGrants(cryptoCtx(userId), browserPins(userId), pending, supabaseGrantServer());
  if (epoch !== keyEpoch || policyUser !== userId) { pending.clear(); return { loaded: 0, rejected: [] }; }
  for (const project of pending.projects()) for (const version of pending.versions(project)) keyring.add(project, version, pending.rawFor(project, version)!);
  for (const rejection of result.rejected) useIdentityAlerts.getState().add(rejection.userId);
  return result;
}

export function resetKeys() {
  keyEpoch++;
  keyring.clear();
  sharedContentHeads?.reset();
}
