import { CryptoError } from "./cryptoErrors";
import { randomBytes } from "./bytes";
import { deriveRecoveryKeyPair, generateDeviceKeyPair, unwrapSecret, wrapSecret } from "./hpke";
import { fingerprint, identityPublicKey, recoveryMessage, signDevice, signText, verifyDevice } from "./identity";
import { newRecoverySecret, recoverySecretFromPhrase } from "./recovery";
import type { DeviceDirectory } from "./deviceAuthority";
import { completeAuthorityApproval, retryDeviceTransition } from "./authorityLifecycle";

export type DeviceStatus = "pending" | "active" | "revoked";

export interface DeviceRow {
  signingPublicKey?: string;
  deviceId: string;
  userId: string;
  publicKey: string;
  signature: string | null;
  wrappedIdentity: string | null;
  label: string;
  status: DeviceStatus;
  createdAt: string;
}

export interface UserKeys {
  operationRevision?:number;
  directory?: DeviceDirectory | null;
  identityPublicKey: string;
  recoveryPublicKey: string;
  recoverySignature: string | null;
}

export interface KeyServer {
  listSignedOperations?(userId:string): Promise<{domain:string;payload:unknown;signature:string}[]>;
  commitDirectory?(operationId: string, expectedRoot: string | null, expectedDirectory: string | null, payload: DirectoryCommit): Promise<void>;
  getUserKeys(userId: string): Promise<UserKeys | null>;
  getRecovery(userId: string): Promise<string | null>;
  putIdentity(userId: string, keys: UserKeys, recoveryWrappedIdentity: string): Promise<void>;
  listDevices(userId: string): Promise<DeviceRow[]>;
  insertDevice(row: DeviceRow): Promise<DeviceRow>;
  updateDevice(deviceId: string, patch: Partial<Pick<DeviceRow, "status" | "signature" | "wrappedIdentity" | "label">>): Promise<void>;
  resetIdentity(userId: string): Promise<void>;
  rotateIdentity(userId: string, expectedPublicKey: string, keys: UserKeys, recoveryWrappedIdentity: string, device: Pick<DeviceRow, "deviceId" | "signature" | "wrappedIdentity">): Promise<void>;
}

export interface LocalDevice {
  pendingDirectory?: { operationId: string; expectedRoot: string | null; expectedDirectory: string | null; payload: DirectoryCommit; previousDevice?: Omit<LocalDevice,"pendingDirectory"> | null };
  signingPrivateKey?: CryptoKey;
  signingPublicKey?: string;
  identityPublicKey?: string;
  userId: string;
  deviceId: string;
  publicKey: string;
  privateKey: CryptoKey;
  identitySeed: Uint8Array<ArrayBuffer> | null;
}

export interface DirectoryCommit {
  expectedHistoryRevision?:number;
  root: string;
  recoveryPublic: string;
  recoverySignature: string;
  wrappedRecovery: string;
  rootTransition?: string;
  directory: DeviceDirectory;
  device: { id: string; publicKey: string; signingPublicKey: string; label: string } | null;
}

export interface DeviceStore {
  hasPendingOperations?(userId:string):Promise<boolean>;
  loadDirectory?(ownerId: string, userId: string): Promise<DeviceDirectory | null>;
  saveDirectory?(ownerId: string, directory: DeviceDirectory): Promise<void>;
  load(userId: string): Promise<LocalDevice | null>;
  save(device: LocalDevice): Promise<void>;
  clear(userId: string): Promise<void>;
}

export interface Ctx {
  server: KeyServer;
  store: DeviceStore;
  userId: string;
}

export type CryptoStatus = "none" | "needs-device" | "pending" | "ready" | "revoked";

const identityInfo = (userId: string, target: string) => `office-identity|${userId}|${target}`;
const newDeviceId = () => crypto.randomUUID();

export async function getStatus(ctx: Ctx): Promise<CryptoStatus> {
  if ((await ctx.store.load(ctx.userId))?.pendingDirectory) await retryDeviceTransition(ctx);
  const keys = await ctx.server.getUserKeys(ctx.userId);
  if (!keys) return "none";
  const local = await ctx.store.load(ctx.userId);
  if (!local) return "needs-device";
  const row = (await ctx.server.listDevices(ctx.userId)).find((d) => d.deviceId === local.deviceId);
  if (!row) return "needs-device";
  if (row.status === "revoked") return "revoked";
  if (keys.directory) return await completeAuthorityApproval(ctx) ? "ready" : "pending";
  if (row.status === "pending" || !local.identitySeed) return "pending";
  return "ready";
}

export async function setupFirstDevice(ctx: Ctx, label: string): Promise<{ phrase: string }> {
  if (await ctx.server.getUserKeys(ctx.userId)) throw new CryptoError("accountHasKeys", "accountHasKeys");
  const { phrase, secret } = newRecoverySecret();
  const recovery = await deriveRecoveryKeyPair(secret);
  const seed = randomBytes(32);
  const idPub = identityPublicKey(seed);
  const device = await generateDeviceKeyPair();
  const deviceId = newDeviceId();

  await ctx.server.putIdentity(ctx.userId, { identityPublicKey: idPub, recoveryPublicKey: recovery.publicKey, recoverySignature: signText(seed, recoveryMessage(ctx.userId, recovery.publicKey)) }, await wrapSecret(recovery.publicKey, seed, identityInfo(ctx.userId, "recovery")));
  const stored = await ctx.server.insertDevice({
    deviceId,
    userId: ctx.userId,
    publicKey: device.publicKey,
    signature: signDevice(seed, ctx.userId, deviceId, device.publicKey),
    wrappedIdentity: await wrapSecret(device.publicKey, seed, identityInfo(ctx.userId, deviceId)),
    label,
    status: "active",
    createdAt: new Date().toISOString(),
  });
  await ctx.store.save({ userId: ctx.userId, deviceId, publicKey: device.publicKey, privateKey: device.privateKey, identitySeed: stored.status === "active" ? seed : null });
  return { phrase };
}

export async function registerThisDevice(ctx: Ctx, label: string): Promise<{ deviceId: string; fingerprint: string }> {
  if (!(await ctx.server.getUserKeys(ctx.userId))) throw new CryptoError("noAccountKeysYet", "noAccountKeysYet");
  const device = await generateDeviceKeyPair();
  const deviceId = newDeviceId();
  await ctx.server.insertDevice({ deviceId, userId: ctx.userId, publicKey: device.publicKey, signature: null, wrappedIdentity: null, label, status: "pending", createdAt: new Date().toISOString() });
  await ctx.store.save({ userId: ctx.userId, deviceId, publicKey: device.publicKey, privateKey: device.privateKey, identitySeed: null });
  return { deviceId, fingerprint: await fingerprint(device.publicKey) };
}

export async function approveDevice(ctx: Ctx, deviceId: string): Promise<void> {
  const local = await ctx.store.load(ctx.userId);
  if (!local?.identitySeed) throw new CryptoError("cannotApprove", "cannotApprove");
  const target = (await ctx.server.listDevices(ctx.userId)).find((d) => d.deviceId === deviceId);
  if (!target || target.userId !== ctx.userId) throw new CryptoError("deviceNotFound", "deviceNotFound");
  if (target.status !== "pending") throw new CryptoError("deviceNotPending", "deviceNotPending");
  await ctx.server.updateDevice(deviceId, {
    status: "active",
    signature: signDevice(local.identitySeed, ctx.userId, deviceId, target.publicKey),
    wrappedIdentity: await wrapSecret(target.publicKey, local.identitySeed, identityInfo(ctx.userId, deviceId)),
  });
}

export async function completeApproval(ctx: Ctx): Promise<CryptoStatus> {
  const local = await ctx.store.load(ctx.userId);
  const keys = await ctx.server.getUserKeys(ctx.userId);
  if (!local || !keys) return getStatus(ctx);
  if (keys.directory) return await completeAuthorityApproval(ctx) ? "ready" : "pending";
  const row = (await ctx.server.listDevices(ctx.userId)).find((d) => d.deviceId === local.deviceId);
  if (!row || row.status !== "active" || !row.wrappedIdentity) return getStatus(ctx);
  const seed = await unwrapSecret(local.privateKey, row.wrappedIdentity, identityInfo(ctx.userId, local.deviceId));
  if (identityPublicKey(seed) !== keys.identityPublicKey) throw new CryptoError("approvalIdentityMismatch", "approvalIdentityMismatch");
  if (!verifyDevice(keys.identityPublicKey, ctx.userId, local.deviceId, local.publicKey, row.signature)) throw new CryptoError("approvalSignatureInvalid", "approvalSignatureInvalid");
  await ctx.store.save({ ...local, identitySeed: seed });
  return "ready";
}

export async function restoreWithPhrase(ctx: Ctx, phrase: string, label: string): Promise<void> {
  const keys = await ctx.server.getUserKeys(ctx.userId);
  const wrapped = await ctx.server.getRecovery(ctx.userId);
  if (!keys || !wrapped) throw new CryptoError("noAccountKeys", "noAccountKeys");
  const recovery = await deriveRecoveryKeyPair(recoverySecretFromPhrase(phrase));
  if (recovery.publicKey !== keys.recoveryPublicKey) throw new CryptoError("phraseWrongAccount", "phraseWrongAccount");
  const seed = await unwrapSecret(recovery.privateKey, wrapped, identityInfo(ctx.userId, "recovery"));
  if (identityPublicKey(seed) !== keys.identityPublicKey) throw new CryptoError("recoveryIdentityMismatch", "recoveryIdentityMismatch");

  const device = await generateDeviceKeyPair();
  const deviceId = newDeviceId();
  const signature = signDevice(seed, ctx.userId, deviceId, device.publicKey);
  const wrappedIdentity = await wrapSecret(device.publicKey, seed, identityInfo(ctx.userId, deviceId));
  await ctx.server.insertDevice({ deviceId, userId: ctx.userId, publicKey: device.publicKey, signature, wrappedIdentity, label, status: "active", createdAt: new Date().toISOString() });
  await ctx.server.updateDevice(deviceId, { status: "active", signature, wrappedIdentity });
  await ctx.store.save({ userId: ctx.userId, deviceId, publicKey: device.publicKey, privateKey: device.privateKey, identitySeed: seed });
}

export async function resetEncryption(ctx: Ctx): Promise<void> {
  await ctx.server.resetIdentity(ctx.userId);
  await ctx.store.clear(ctx.userId);
}

export async function revokeDevice(ctx: Ctx, deviceId: string): Promise<void> {
  await ctx.server.updateDevice(deviceId, { status: "revoked" });
  const local = await ctx.store.load(ctx.userId);
  if (local?.deviceId === deviceId) await ctx.store.clear(ctx.userId);
}

export async function rotateCompromisedIdentity(ctx: Ctx, phrase: string): Promise<void> {
  const local = await ctx.store.load(ctx.userId);
  const old = await ctx.server.getUserKeys(ctx.userId);
  if (!local?.identitySeed || !old || identityPublicKey(local.identitySeed) !== old.identityPublicKey) throw new CryptoError("currentIdentityRequired", "currentIdentityRequired");
  const recovery = await deriveRecoveryKeyPair(recoverySecretFromPhrase(phrase));
  if (recovery.publicKey !== old.recoveryPublicKey) throw new CryptoError("phraseMismatch", "phraseMismatch");
  const seed = randomBytes(32);
  const keys = { identityPublicKey: identityPublicKey(seed), recoveryPublicKey: recovery.publicKey, recoverySignature: signText(seed, recoveryMessage(ctx.userId, recovery.publicKey)) };
  await ctx.server.rotateIdentity(ctx.userId, old.identityPublicKey, keys,
    await wrapSecret(recovery.publicKey, seed, identityInfo(ctx.userId, "recovery")), {
      deviceId: local.deviceId, signature: signDevice(seed,ctx.userId,local.deviceId,local.publicKey),
      wrappedIdentity: await wrapSecret(local.publicKey,seed,identityInfo(ctx.userId,local.deviceId)),
    });
  await ctx.store.save({ ...local, identitySeed: seed });
  local.identitySeed.fill(0);
}

export async function trustedDevices(server: KeyServer, userId: string, identityPub?: string): Promise<DeviceRow[]> {
  const pub = identityPub ?? (await server.getUserKeys(userId))?.identityPublicKey;
  if (!pub) return [];
  return (await server.listDevices(userId)).filter((d) => d.status === "active" && verifyDevice(pub, userId, d.deviceId, d.publicKey, d.signature));
}
