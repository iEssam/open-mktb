import { CryptoError } from "./cryptoErrors";
import { importProjectKey, newProjectKeyBytes } from "./aead";
import { trustedDevices, type Ctx, type DeviceRow } from "./devices";
import { deriveRecoveryKeyPair, unwrapProjectKey, wrapProjectKey } from "./hpke";
import { identityPublicKey, recoveryMessage, signText, verifyText } from "./identity";
import { recoverySecretFromPhrase } from "./recovery";
import { signAuthorizedOperation, verifyAuthorizedOperation, verifiedDirectory } from "./authorityLifecycle";

export interface GrantRow {
  projectId: string;
  version: number;
  recipientUserId: string;
  recipientDeviceId: string;
  wrappedKey: string;
  grantedBy: string;
  signature: string;
}

export interface GrantServer {
  listMine(userId: string, deviceId?: string): Promise<GrantRow[]>;
  listForProject(projectId: string): Promise<GrantRow[]>;
  /** Identifiers only (no wrapped keys or signatures): enough to tell which grants are missing. */
  listGrantIds?(projectId: string): Promise<Pick<GrantRow, "projectId" | "version" | "recipientUserId" | "recipientDeviceId">[]>;
  insert(rows: GrantRow[]): Promise<void>;
  deleteForUsers(projectId: string, userIds: string[]): Promise<void>;
  deleteForDevice(userId: string, deviceId: string): Promise<void>;
}

export interface PinStore {
  get(userId: string): string | null;
  set(userId: string, identityPub: string): void;
  delegated?(projectId: string, userId: string): { rootKey: string; revocationEpoch: number } | null;
}

export const RECOVERY = "recovery";

export class IdentityChangedError extends CryptoError {
  constructor(public userId: string) {
    super("identityChanged", "identityChanged");
  }
}

export class Keyring {
  private raw = new Map<string, Map<number, Uint8Array<ArrayBuffer>>>();
  private keys = new Map<string, CryptoKey>();

  add(projectId: string, version: number, bytes: Uint8Array<ArrayBuffer>) {
    const versions = this.raw.get(projectId) ?? new Map<number, Uint8Array<ArrayBuffer>>();
    versions.set(version, bytes);
    this.raw.set(projectId, versions);
    this.keys.delete(`${projectId}:${version}`);
  }
  versions(projectId: string): number[] {
    return [...(this.raw.get(projectId)?.keys() ?? [])].sort((a, b) => a - b);
  }
  latest(projectId: string): number | null {
    return this.versions(projectId).at(-1) ?? null;
  }
  rawFor(projectId: string, version: number): Uint8Array<ArrayBuffer> | null {
    return this.raw.get(projectId)?.get(version) ?? null;
  }
  has(projectId: string): boolean {
    return this.versions(projectId).length > 0;
  }
  projects(): string[] {
    return [...this.raw.keys()];
  }
  async key(projectId: string, version: number): Promise<CryptoKey | null> {
    const id = `${projectId}:${version}`;
    const cached = this.keys.get(id);
    if (cached) return cached;
    const bytes = this.rawFor(projectId, version);
    if (!bytes) return null;
    const key = await importProjectKey(bytes);
    this.keys.set(id, key);
    return key;
  }
  forget(projectId: string) {
    this.raw.delete(projectId);
    for (const id of [...this.keys.keys()]) if (id.startsWith(`${projectId}:`)) this.keys.delete(id);
  }
  drop(projectId: string, version: number) {
    this.raw.get(projectId)?.delete(version);
    this.keys.delete(`${projectId}:${version}`);
  }
  clear() {
    this.raw.clear();
    this.keys.clear();
  }
}

export function createProjectKey(keyring: Keyring, projectId: string, version = 1) {
  keyring.add(projectId, version, newProjectKeyBytes());
}

const recipientTag = (userId: string, deviceId: string) => `${userId}:${deviceId}`;
const grantMessage = (g: Omit<GrantRow, "signature">) => `office-grant|${g.projectId}|${g.version}|${g.recipientUserId}|${g.recipientDeviceId}|${g.wrappedKey}`;

export async function acceptIdentity(ctx: Ctx, pins: PinStore, server: GrantServer, userId: string, projectIds: string[], expectedPublicKey: string): Promise<string> {
  const keys = await ctx.server.getUserKeys(userId);
  if (!keys) throw new CryptoError("memberKeysUnavailable", "memberKeysUnavailable");
  if (!expectedPublicKey || keys.identityPublicKey !== expectedPublicKey) throw new CryptoError("fingerprintChanged", "fingerprintChanged");
  pins.set(userId, keys.identityPublicKey);
  for (const projectId of projectIds) await server.deleteForUsers(projectId, [userId]);
  return keys.identityPublicKey;
}

async function identityKey(ctx: Ctx, pins: PinStore, userId: string, projectId?: string): Promise<string> {
  return (await identityAuthority(ctx, pins, userId, projectId)).root;
}
async function identityAuthority(ctx: Ctx, pins: PinStore, userId: string, projectId?: string): Promise<{ root: string; epoch?: number }> {
  if (userId === ctx.userId) {
    const local = await ctx.store.load(userId);
    if (local?.identityPublicKey && local.signingPrivateKey) return { root: local.identityPublicKey };
    if (!local?.identitySeed) throw new CryptoError("deviceUntrusted", "deviceUntrusted");
    return { root: identityPublicKey(local.identitySeed) };
  }
  const keys = await ctx.server.getUserKeys(userId);
  if (!keys) throw new CryptoError("memberEncryptionInactive", "memberEncryptionInactive");
  const pinned = pins.get(userId);
  if (pinned) {
    if (pinned !== keys.identityPublicKey) throw new IdentityChangedError(userId);
    return { root: pinned };
  }
  const delegated = projectId ? pins.delegated?.(projectId, userId) : null;
  if (!delegated || delegated.rootKey !== keys.identityPublicKey) throw new IdentityChangedError(userId);
  return { root: delegated.rootKey, epoch: delegated.revocationEpoch };
}

async function wrapGrant(ctx: Ctx, projectId: string, version: number, raw: Uint8Array<ArrayBuffer>, userId: string, deviceId: string, recipientPub: string): Promise<GrantRow> {
  const wrappedKey = await wrapProjectKey(recipientPub, raw, { projectId, version, recipient: recipientTag(userId, deviceId) });
  const base = { projectId, version, recipientUserId: userId, recipientDeviceId: deviceId, wrappedKey, grantedBy: ctx.userId };
  const local=await ctx.store.load(ctx.userId);
  const signature=local?.signingPrivateKey ? await signAuthorizedOperation(ctx,"grant",grantMessage(base)) : local?.identitySeed ? signText(local.identitySeed,grantMessage(base)) : null;
  if(!signature) throw new CryptoError("signingAuthorityRequired", "Trusted signing authority required");
  return { ...base, signature };
}

async function verifyGrant(ctx: Ctx,root: string,g: GrantRow,epoch?: number): Promise<boolean> {
  if(g.signature.startsWith("d2.")) return verifyAuthorizedOperation(ctx,g.grantedBy,root,"grant",grantMessage(g),g.signature,epoch);
  if((await ctx.server.getUserKeys(g.grantedBy))?.directory) return verifyAuthorizedOperation(ctx,g.grantedBy,root,"grant",grantMessage(g),g.signature,epoch);
  return verifyText(root,grantMessage(g),g.signature);
}

export async function desiredGrants(ctx: Ctx, pins: PinStore, keyring: Keyring, projectId: string, userIds: string[]): Promise<GrantRow[]> {
  const local = await ctx.store.load(ctx.userId);
  if (!local?.identitySeed && !local?.signingPrivateKey) throw new CryptoError("deviceUntrusted", "deviceUntrusted");
  const out: GrantRow[] = [];
  for (const userId of new Set(userIds)) {
    let pub: string, epoch: number | undefined;
    try {
      ({ root: pub, epoch } = await identityAuthority(ctx, pins, userId, projectId));
    } catch (e) {
      if (e instanceof IdentityChangedError) throw e;
      continue;
    }
    const keys = await ctx.server.getUserKeys(userId);
    const targets: { id: string; pub: string }[] = keys?.directory
      ? (await verifiedDirectory(ctx,userId,pub,epoch)).devices.filter(d=>!d.revoked).map(d=>({id:d.id,pub:d.encryptionKey}))
      : (await trustedDevices(ctx.server, userId, pub)).map((d) => ({ id: d.deviceId, pub: d.publicKey }));
    if (keys && verifyText(pub, recoveryMessage(userId, keys.recoveryPublicKey), keys.recoverySignature)) targets.push({ id: RECOVERY, pub: keys.recoveryPublicKey });
    for (const version of keyring.versions(projectId)) {
      const raw = keyring.rawFor(projectId, version)!;
      for (const t of targets) out.push(await wrapGrant(ctx, projectId, version, raw, userId, t.id, t.pub));
    }
  }
  return out;
}

const grantId = (g: Pick<GrantRow, "projectId" | "version" | "recipientUserId" | "recipientDeviceId">) => `${g.projectId}|${g.version}|${g.recipientUserId}|${g.recipientDeviceId}`;

export async function reconcileGrants(ctx: Ctx, pins: PinStore, keyring: Keyring, server: GrantServer, projectId: string, memberIds: string[], isSupervisor: boolean): Promise<number> {
  if (!keyring.has(projectId)) return 0;
  const wanted = await desiredGrants(ctx, pins, keyring, projectId, isSupervisor ? memberIds : [ctx.userId]);
  const existing = server.listGrantIds ? await server.listGrantIds(projectId) : await server.listForProject(projectId);
  const have = new Set(existing.map(grantId));
  const missing = wanted.filter((g) => !have.has(grantId(g)));
  if (missing.length) await server.insert(missing);
  return missing.length;
}

export async function shareKeysWithDevice(ctx: Ctx, keyring: Keyring, server: GrantServer, device: DeviceRow): Promise<number> {
  const local = await ctx.store.load(ctx.userId);
  if (!local?.identitySeed && !local?.signingPrivateKey) throw new CryptoError("deviceUntrusted", "deviceUntrusted");
  if(local.signingPrivateKey) {
    const directory=await verifiedDirectory(ctx,ctx.userId,local.identityPublicKey!);
    if(!directory.devices.some(d=>d.id===device.deviceId && d.encryptionKey===device.publicKey && !d.revoked)) throw new CryptoError("recipientUnauthorized", "Recipient device is not authorized by the verified directory");
  }
  const rows: GrantRow[] = [];
  for (const projectId of keyring.projects()) {
    for (const version of keyring.versions(projectId)) {
      rows.push(await wrapGrant(ctx, projectId, version, keyring.rawFor(projectId, version)!, ctx.userId, device.deviceId, device.publicKey));
    }
  }
  if (rows.length) await server.insert(rows);
  return rows.length;
}

export async function rotateProjectKey(ctx: Ctx, pins: PinStore, keyring: Keyring, server: GrantServer, projectId: string, memberIds: string[], removedUserIds: string[] = []): Promise<number | null> {
  const held = keyring.latest(projectId);
  if (held === null) return null;
  const existing = await server.listForProject(projectId);
  const version = Math.max(held, ...existing.map((g) => g.version)) + 1;
  keyring.add(projectId, version, newProjectKeyBytes());
  try {
    await reconcileGrants(ctx, pins, keyring, server, projectId, memberIds, true);
    const after = await server.listForProject(projectId);
    if (after.some((g) => g.version === version && g.grantedBy !== ctx.userId)) throw new CryptoError("rotationConflict", "rotationConflict");
  } catch (e) {
    keyring.drop(projectId, version);
    throw e;
  }
  if (removedUserIds.length) await server.deleteForUsers(projectId, removedUserIds);
  return version;
}

export async function recoverProjectKeys(ctx: Ctx, pins: PinStore, keyring: Keyring, server: GrantServer, phrase: string): Promise<number> {
  const keys = await ctx.server.getUserKeys(ctx.userId);
  const local = await ctx.store.load(ctx.userId);
  if (!keys || (!local?.identitySeed && !local?.signingPrivateKey)) throw new CryptoError("deviceUntrusted", "deviceUntrusted");
  const recovery = await deriveRecoveryKeyPair(recoverySecretFromPhrase(phrase));
  if (recovery.publicKey !== keys.recoveryPublicKey) throw new CryptoError("phraseWrongAccount", "phraseWrongAccount");

  const rows: GrantRow[] = [];
  for (const g of await server.listMine(ctx.userId, RECOVERY)) {
    if (g.recipientDeviceId !== RECOVERY) continue;
    try {
      const { signature, ...base } = g;
      const granter = await identityAuthority(ctx, pins, g.grantedBy, g.projectId);
      if (!await verifyGrant(ctx,granter.root,g,granter.epoch)) continue;
      const raw = await unwrapProjectKey(recovery.privateKey, g.wrappedKey, { projectId: g.projectId, version: g.version, recipient: recipientTag(ctx.userId, RECOVERY) });
      keyring.add(g.projectId, g.version, raw);
      rows.push(await wrapGrant(ctx, g.projectId, g.version, raw, ctx.userId, local.deviceId, local.publicKey));
    } catch {
    }
  }
  if (rows.length) await server.insert(rows);
  return rows.length;
}

export interface LoadResult {
  loaded: number;
  rejected: { projectId: string; userId: string; reason: string; reasonCode?: import("./cryptoErrors").CryptoErrorCode }[];
}

export async function loadGrants(ctx: Ctx, pins: PinStore, keyring: Keyring, server: GrantServer): Promise<LoadResult> {
  const local = await ctx.store.load(ctx.userId);
  const result: LoadResult = { loaded: 0, rejected: [] };
  if (!local?.identitySeed && !local?.signingPrivateKey) return result;
  for (const g of await server.listMine(ctx.userId, local.deviceId)) {
    if (g.recipientDeviceId !== local.deviceId) continue;
    if (keyring.rawFor(g.projectId, g.version)) continue;
    try {
      const granter = await identityAuthority(ctx, pins, g.grantedBy, g.projectId);
      const { signature, ...base } = g;
      if (!await verifyGrant(ctx,granter.root,g,granter.epoch)) throw new CryptoError("grantSignatureInvalid", "grantSignatureInvalid");
      keyring.add(g.projectId, g.version, await unwrapProjectKey(local.privateKey, g.wrappedKey, { projectId: g.projectId, version: g.version, recipient: recipientTag(ctx.userId, local.deviceId) }));
      result.loaded++;
    } catch (e) {
      result.rejected.push({ projectId: g.projectId, userId: g.grantedBy, reason: e instanceof Error ? e.message : String(e), reasonCode: e instanceof CryptoError ? e.code : "unexpected" });
    }
  }
  return result;
}
