import { CryptoError, type CryptoErrorCode } from "./cryptoErrors";
import type { Ctx, DirectoryCommit, LocalDevice } from "./devices";
import { createSigningAuthority, signDirectory, directoryFingerprint, verifyDirectory, verifyDirectorySignature, acceptDirectoryCheckpoint, signDeviceOperation, verifyDeviceOperation, authorityDeviceFingerprint, type DeviceDirectory } from "./deviceAuthority";
import { generateDeviceKeyPair, deriveRecoveryKeyPair, wrapSecret, unwrapSecret } from "./hpke";
import { identityPublicKey, recoveryMessage, rootTransitionMessage, signText, verifyText } from "./identity";
import { operationDigest } from "./deviceAuthority";
import { isDefinitiveRejection } from "./operationErrors";
import { newRecoverySecret, recoverySecretFromPhrase } from "./recovery";
import { randomBytes, toB64u, fromB64u, utf8 } from "./bytes";
import { SetupCodeError } from "./setupCode";

const recoveryInfo = (user: string) => `office-identity|${user}|recovery`;
const requireStorage = (ctx: Ctx) => {
  if (!ctx.store.loadDirectory || !ctx.store.saveDirectory || !ctx.server.commitDirectory) throw new CryptoError("storageUnavailable", "Authenticated device storage is unavailable");
};
export async function verifiedDirectory(ctx: Ctx, user: string, root: string, delegatedEpoch?: number): Promise<DeviceDirectory> {
  requireStorage(ctx);
  const keys = await ctx.server.getUserKeys(user);
  if (!keys?.directory || keys.identityPublicKey !== root) throw new CryptoError("verifyCheckpoint", "Verify the account identity and device checkpoint first");
  const anchor = await ctx.store.loadDirectory!(ctx.userId,user);
  if (!anchor && delegatedEpoch !== undefined) verifyDirectorySignature(keys.directory,user,root);
  else verifyDirectory(keys.directory,user,root,anchor);
  if (delegatedEpoch !== undefined && keys.directory.revocationEpoch < delegatedEpoch) throw new CryptoError("revocationRollback", "Revocation epoch rollback");
  await ctx.store.saveDirectory!(ctx.userId,keys.directory);
  return keys.directory;
}
export async function acceptDeviceCheckpoint(ctx: Ctx, user: string, root: string, digest: string) {
  requireStorage(ctx);
  const keys = await ctx.server.getUserKeys(user);
  if (!keys?.directory) throw new CryptoError("noDirectory", "No signed device directory");
  const directory = await acceptDirectoryCheckpoint(keys.directory,user,root,digest);
  const old = await ctx.store.loadDirectory!(ctx.userId,user);
  if (old?.rootKey === root) verifyDirectory(directory,user,root,old);
  await ctx.store.saveDirectory!(ctx.userId,directory);
  if(user===ctx.userId) {
    const local=await ctx.store.load(ctx.userId);
    if(local?.signingPrivateKey) await ctx.store.save({...local,identityPublicKey:root});
  }
}
async function newLocal(userId: string): Promise<LocalDevice> {
  const encryption = await generateDeviceKeyPair(), signing = await createSigningAuthority();
  return { userId,deviceId:crypto.randomUUID(),publicKey:encryption.publicKey,privateKey:encryption.privateKey,
    identitySeed:null,signingPrivateKey:signing.privateKey,signingPublicKey:signing.publicKey };
}
const entryFor = (local: LocalDevice) => ({id:local.deviceId,encryptionKey:local.publicKey,signingKey:local.signingPublicKey!,revoked:false});

async function submit(ctx: Ctx, local: LocalDevice, expectedRoot: string | null, expectedDirectory: string | null, payload: DirectoryCommit) {
  requireStorage(ctx);
  const previousDevice=await ctx.store.load(ctx.userId);
  if(previousDevice?.pendingDirectory) throw new CryptoError("pendingOperation", "Finish the pending device operation before starting another");
  const pendingDirectory = {operationId:crypto.randomUUID(),expectedRoot,expectedDirectory,payload,previousDevice};
  await ctx.store.save({...local,identitySeed:null,pendingDirectory});
  await retryDeviceTransition(ctx);
}
export async function retryDeviceTransition(ctx: Ctx): Promise<void> {
  requireStorage(ctx);
  const local = await ctx.store.load(ctx.userId), p = local?.pendingDirectory;
  if (!local || !p) return;
  try {await ctx.server.commitDirectory!(p.operationId,p.expectedRoot,p.expectedDirectory,p.payload);}
  catch(error) {
    if(isDefinitiveRejection(error)) {
      if(p.previousDevice) await ctx.store.save(p.previousDevice);
      else await ctx.store.clear(ctx.userId);
    }
    throw error;
  }
  const anchor = await ctx.store.loadDirectory!(ctx.userId,ctx.userId);
  let checkpoint=p.payload.directory;
  if (anchor?.rootKey === p.payload.root) {
    if(anchor.revision>checkpoint.revision) {verifyDirectory(anchor,ctx.userId,p.payload.root,checkpoint);checkpoint=anchor;}
    else verifyDirectory(checkpoint,ctx.userId,p.payload.root,anchor);
  }
  await ctx.store.saveDirectory!(ctx.userId,checkpoint);
  const {pendingDirectory:_,...saved} = local;
  await ctx.store.save({...saved,identityPublicKey:p.payload.root,identitySeed:null});
}

async function retainedHistory(ctx:Ctx,root:string,legacy=false):Promise<string[]> {
  const operations=await ctx.server.listSignedOperations?.(ctx.userId) ?? [];
  const hashes:string[]=[];
  for(const operation of operations) {
    const valid=legacy ? typeof operation.payload==="string" && verifyText(root,operation.payload,operation.signature)
      : await verifyAuthorizedOperation(ctx,ctx.userId,root,operation.domain,operation.payload,operation.signature);
    if(!valid) continue;
    hashes.push(await operationDigest(operation.domain,operation.payload,operation.signature));
  }
  return hashes;
}

export async function setupDeviceAuthority(ctx: Ctx,label: string): Promise<{phrase:string}> {
  requireStorage(ctx);
  if (await ctx.server.getUserKeys(ctx.userId)) throw new CryptoError("authorityAccountHasKeys", "Account already has keys");
  const {phrase,secret}=newRecoverySecret(), root=randomBytes(32), local=await newLocal(ctx.userId);
  try {
    const recovery=await deriveRecoveryKeyPair(secret), pub=identityPublicKey(root);
    const directory=signDirectory(ctx.userId,root,[entryFor(local)],null);
    const payload:DirectoryCommit={root:pub,recoveryPublic:recovery.publicKey,recoverySignature:signText(root,recoveryMessage(ctx.userId,recovery.publicKey)),
      wrappedRecovery:await wrapSecret(recovery.publicKey,root,recoveryInfo(ctx.userId)),directory,
      device:{id:local.deviceId,publicKey:local.publicKey,signingPublicKey:local.signingPublicKey!,label}};
    await submit(ctx,local,null,null,payload).catch(async error=>{
      if (!(await ctx.store.load(ctx.userId))?.pendingDirectory) throw error;
    });
    return {phrase};
  } finally { root.fill(0);secret.fill(0); }
}

async function recoveryRoot(ctx: Ctx,phrase: string) {
  const keys=await ctx.server.getUserKeys(ctx.userId), wrapped=await ctx.server.getRecovery(ctx.userId);
  if (!keys || !wrapped) throw new CryptoError("recoveryUnavailable", "Account recovery unavailable");
  const secret=recoverySecretFromPhrase(phrase);
  try {
    const recovery=await deriveRecoveryKeyPair(secret);
    if (recovery.publicKey!==keys.recoveryPublicKey) throw new CryptoError("authorityPhraseMismatch", "Recovery phrase does not match account");
    const root=await unwrapSecret(recovery.privateKey,wrapped,recoveryInfo(ctx.userId));
    if (identityPublicKey(root)!==keys.identityPublicKey) {root.fill(0);throw new CryptoError("authorityRecoveryMismatch", "Recovery identity mismatch");}
    return {root,keys,wrapped};
  } finally {secret.fill(0);}
}

export async function upgradeDeviceAuthority(ctx: Ctx,phrase: string,label: string): Promise<void> {
  if(await ctx.store.hasPendingOperations?.(ctx.userId)) throw new CryptoError("pendingSaves", "Finish pending saves before replacing this device's keys");
  const {root:oldRoot,keys}=await recoveryRoot(ctx,phrase);
  const root=randomBytes(32);
  try {
    if(keys.directory) throw new CryptoError("authorityAlreadyUpgraded", "Account already uses device authorities");
    const devices=await ctx.server.listDevices(ctx.userId), local=await newLocal(ctx.userId);
    const retained=await retainedHistory(ctx,keys.identityPublicKey,true);
    const directory=signDirectory(ctx.userId,root,[...devices.map(d=>({id:d.deviceId,encryptionKey:d.publicKey,signingKey:d.signingPublicKey ?? "legacy",revoked:true})),entryFor(local)],null,retained);
    const payload:DirectoryCommit={expectedHistoryRevision:keys.operationRevision,root:identityPublicKey(root),recoveryPublic:keys.recoveryPublicKey,recoverySignature:signText(root,recoveryMessage(ctx.userId,keys.recoveryPublicKey)),
      rootTransition:signText(oldRoot,rootTransitionMessage(ctx.userId,keys.identityPublicKey,identityPublicKey(root))),
      wrappedRecovery:await wrapSecret(keys.recoveryPublicKey,root,recoveryInfo(ctx.userId)),directory,
      device:{id:local.deviceId,publicKey:local.publicKey,signingPublicKey:local.signingPublicKey!,label}};
    await submit(ctx,local,keys.identityPublicKey,null,payload);
  } finally {oldRoot.fill(0);root.fill(0);}
}

export async function resetAuthorityWithApproval(ctx: Ctx,label: string): Promise<{phrase:string}> {
  requireStorage(ctx);
  const keys=await ctx.server.getUserKeys(ctx.userId);
  if(!keys?.directory) throw new CryptoError("authorityResetUnavailable", "Account has no device authority to reset");
  const {phrase,secret}=newRecoverySecret(), root=randomBytes(32), local=await newLocal(ctx.userId);
  try {
    const recovery=await deriveRecoveryKeyPair(secret), devices=await ctx.server.listDevices(ctx.userId);
    const directory=signDirectory(ctx.userId,root,[...devices.map(d=>({id:d.deviceId,encryptionKey:d.publicKey,signingKey:d.signingPublicKey ?? "legacy",revoked:true})),entryFor(local)],null);
    const payload:DirectoryCommit={expectedHistoryRevision:keys.operationRevision,root:identityPublicKey(root),recoveryPublic:recovery.publicKey,recoverySignature:signText(root,recoveryMessage(ctx.userId,recovery.publicKey)),
      wrappedRecovery:await wrapSecret(recovery.publicKey,root,recoveryInfo(ctx.userId)),directory,
      device:{id:local.deviceId,publicKey:local.publicKey,signingPublicKey:local.signingPublicKey!,label}};
    await submit(ctx,local,keys.identityPublicKey,keys.directory.signature,payload).catch(async error=>{
      if (!(await ctx.store.load(ctx.userId))?.pendingDirectory) throw error;
    });
    return {phrase};
  } finally { root.fill(0);secret.fill(0); }
}

export async function registerAuthorityDevice(ctx: Ctx,label: string) {
  const keys=await ctx.server.getUserKeys(ctx.userId);
  if(!keys?.directory) throw new CryptoError("authorityUpgradeRequired", "Upgrade the account on a trusted device first");
  const local=await newLocal(ctx.userId);
  await ctx.store.save(local);
  await ctx.server.insertDevice({deviceId:local.deviceId,userId:ctx.userId,publicKey:local.publicKey,signingPublicKey:local.signingPublicKey,signature:null,wrappedIdentity:null,label,status:"pending",createdAt:new Date().toISOString()});
  return {deviceId:local.deviceId};
}

export async function recoverDeviceAuthority(ctx: Ctx,phrase: string,label: string,checkpointDigest: string): Promise<string> {
  const {root,keys,wrapped}=await recoveryRoot(ctx,phrase);
  try {
    if(!keys.directory) throw new CryptoError("legacyUpgradeRequired", "Upgrade the legacy account on a trusted device first");
    await acceptDeviceCheckpoint(ctx,ctx.userId,keys.identityPublicKey,checkpointDigest);
    const previous=await verifiedDirectory(ctx,ctx.userId,keys.identityPublicKey);
    const local=await newLocal(ctx.userId);
    const directory=signDirectory(ctx.userId,root,[...previous.devices,entryFor(local)],previous);
    await submit(ctx,local,keys.identityPublicKey,previous.signature,{root:keys.identityPublicKey,recoveryPublic:keys.recoveryPublicKey,recoverySignature:keys.recoverySignature!,wrappedRecovery:wrapped,directory,
      device:{id:local.deviceId,publicKey:local.publicKey,signingPublicKey:local.signingPublicKey!,label}});
    // Only this signed successor includes the device we just enrolled.
    return directoryFingerprint(directory);
  } finally {root.fill(0);}
}

export async function changeAuthorityDevice(ctx: Ctx,phrase: string,deviceId: string,revoke: boolean,expectedFingerprint?: string) {
  const {root,keys,wrapped}=await recoveryRoot(ctx,phrase);
  try {
    const directory=await verifiedDirectory(ctx,ctx.userId,keys.identityPublicKey);
    const target=(await ctx.server.listDevices(ctx.userId)).find(d=>d.deviceId===deviceId);
    if(!target?.signingPublicKey) throw new CryptoError("noDeviceSigningKey", "Device has no independent signing key");
    if(!revoke && (!expectedFingerprint || await authorityDeviceFingerprint(target)!==expectedFingerprint)) throw new CryptoError("deviceKeysChanged", "Device keys changed; compare the full fingerprint again");
    const old=directory.devices.find(d=>d.id===deviceId);
    if(old?.revoked) throw new CryptoError("revokedDevice", "Revoked devices cannot be reapproved");
    const retained=revoke ? await retainedHistory(ctx,keys.identityPublicKey) : [];
    const next=signDirectory(ctx.userId,root,[...directory.devices.filter(d=>d.id!==deviceId),{id:deviceId,encryptionKey:target.publicKey,signingKey:target.signingPublicKey,revoked:revoke}],directory,retained);
    const local=await ctx.store.load(ctx.userId);
    if(!local?.signingPrivateKey) throw new CryptoError("trustedDeviceRequired", "Trusted device required");
    await submit(ctx,local,keys.identityPublicKey,directory.signature,{expectedHistoryRevision:keys.operationRevision,root:keys.identityPublicKey,recoveryPublic:keys.recoveryPublicKey,recoverySignature:keys.recoverySignature!,wrappedRecovery:wrapped,directory:next,device:null});
  } finally {root.fill(0);}
}

export async function completeAuthorityApproval(ctx: Ctx): Promise<boolean> {
  const local=await ctx.store.load(ctx.userId);
  if(!local?.signingPrivateKey || !local.identityPublicKey) return false;
  const directory=await verifiedDirectory(ctx,ctx.userId,local.identityPublicKey);
  return directory.devices.some(d=>d.id===local.deviceId && !d.revoked && d.signingKey===local.signingPublicKey && d.encryptionKey===local.publicKey);
}

export async function signAuthorizedOperation(ctx: Ctx,domain: string,payload: unknown): Promise<string> {
  const local=await ctx.store.load(ctx.userId);
  if(!local?.signingPrivateKey || !local.identityPublicKey || !(await completeAuthorityApproval(ctx))) throw new CryptoError("verifiedAuthorityRequired", "Verified device authority required");
  const directory=await verifiedDirectory(ctx,ctx.userId,local.identityPublicKey);
  const signature=await signDeviceOperation(local.signingPrivateKey,domain,payload);
  return `d2.${toB64u(utf8(JSON.stringify([local.deviceId,directory.revision,signature])))}`;
}
export async function verifyAuthorizedOperation(ctx: Ctx,userId: string,root: string,domain: string,payload: unknown,signature: string,delegatedEpoch?: number): Promise<boolean> {
  try {
    const directory=await verifiedDirectory(ctx,userId,root,delegatedEpoch);
    if(directory.retainedOperations?.includes(await operationDigest(domain,payload,signature))) return true;
    if(!signature.startsWith("d2.")) return false;
    const [device,revision,sig]=JSON.parse(new TextDecoder().decode(fromB64u(signature.slice(3))));
    return Number.isSafeInteger(revision) && revision<=directory.revision && verifyDeviceOperation(directory,device,domain,payload,sig);
  } catch {return false;}
}

export type EnrollmentStep = "unregistered" | "waiting-approval" | "needs-setup-code" | "ready" | "revoked";
export async function enrollmentStep(ctx: Ctx): Promise<EnrollmentStep> {
  const local = await ctx.store.load(ctx.userId);
  if (!local?.signingPrivateKey) return "unregistered";
  const row = (await ctx.server.listDevices(ctx.userId)).find(d => d.deviceId === local.deviceId);
  if (!row) return "unregistered";
  if (row.status === "revoked") return "revoked";
  if (await completeAuthorityApproval(ctx).catch(() => false)) return "ready";
  return row.status === "active" ? "needs-setup-code" : "waiting-approval";
}

const OLDER_DIRECTORY = new Set<CryptoErrorCode>([
  "directoryRollback", "directoryFork", "revocationRollback", "invalidRevocationEpoch", "revocationRequiresEpoch",
  "retainedOperationRemoved", "invalidRetainedOperations", "deviceIdentityChanged",
]);

export async function acceptOwnDeviceList(ctx: Ctx, digest: string): Promise<void> {
  const keys = await ctx.server.getUserKeys(ctx.userId);
  if (!keys?.directory) throw new SetupCodeError("directoryUnavailable");
  try { await acceptDeviceCheckpoint(ctx, ctx.userId, keys.identityPublicKey, digest); }
  catch (e) {
    const code = e instanceof CryptoError ? e.code : null;
    if (code === "directoryCheckpointMismatch") throw new SetupCodeError("directoryMismatch");
    if (code && OLDER_DIRECTORY.has(code)) throw new SetupCodeError("directoryOlder");
    throw new SetupCodeError("directorySignature");
  }
  if (!(await completeAuthorityApproval(ctx).catch(() => false))) throw new SetupCodeError("deviceNotListed");
}
