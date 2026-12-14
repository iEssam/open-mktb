import { CryptoError } from "./cryptoErrors";
import { toB64u, utf8 } from "./bytes";
import { identityPublicKey, signText, verifyText } from "./identity";

export interface DirectoryDevice {
  id: string;
  encryptionKey: string;
  signingKey: string;
  revoked: boolean;
}
export interface DeviceDirectory {
  schema: 1;
  userId: string;
  rootKey: string;
  revision: number;
  revocationEpoch: number;
  previous: string | null;
  devices: DirectoryDevice[];
  retainedOperations?: string[];
  signature: string;
}

const directoryBody = (d: Omit<DeviceDirectory, "signature">) => JSON.stringify([
  "office-device-directory-v1", d.userId, d.rootKey, d.revision, d.previous,
  d.devices.map(x => [x.id,x.encryptionKey,x.signingKey,x.revoked]),
  d.revocationEpoch,
  ...(d.retainedOperations ? [d.retainedOperations] : []),
]);
function validate(d: DeviceDirectory, userId: string, rootKey: string) {
  if (!d || d.schema !== 1 || d.userId !== userId || d.rootKey !== rootKey || !Number.isSafeInteger(d.revision) || d.revision < 1 || !Array.isArray(d.devices) || d.devices.length > 256) throw new CryptoError("invalidDirectory", "Invalid device directory");
  if(!Number.isSafeInteger(d.revocationEpoch) || d.revocationEpoch<0) throw new CryptoError("invalidRevocationEpoch", "Invalid revocation epoch");
  let previous = "";
  if (d.retainedOperations && (!Array.isArray(d.retainedOperations) || d.retainedOperations.length > 100000 || d.retainedOperations.some((x,i,a)=>!/^[A-Za-z0-9_-]{43}$/.test(x) || (i>0 && x<=a[i-1])))) throw new CryptoError("invalidRetainedOperations", "Invalid retained operations");
  for (const device of d.devices) {
    if (!device.id || device.id <= previous || typeof device.encryptionKey !== "string" || typeof device.signingKey !== "string" || typeof device.revoked !== "boolean") throw new CryptoError("invalidDeviceEntry", "Invalid device entry");
    previous = device.id;
  }
  if (!verifyText(rootKey,directoryBody(d),d.signature)) throw new CryptoError("invalidDirectorySignature", "Invalid directory signature");
}
function validateTransition(next: DeviceDirectory, anchor: DeviceDirectory) {
  if(next.revocationEpoch<anchor.revocationEpoch) throw new Error("Revocation epoch rollback");
  if(next.devices.some(d=>d.revoked && !anchor.devices.find(old=>old.id===d.id)?.revoked) && next.revocationEpoch<=anchor.revocationEpoch) throw new CryptoError("revocationRequiresEpoch", "Revocation requires a new epoch");
  if (anchor.retainedOperations?.some(hash=>!next.retainedOperations?.includes(hash))) throw new CryptoError("retainedOperationRemoved", "Retained operation removed");
  if (next.revision < anchor.revision || (next.revision === anchor.revision && next.signature !== anchor.signature)) throw new CryptoError("directoryRollback", "Device directory rollback or fork");
  for (const old of anchor.devices) {
    const entry = next.devices.find(d=>d.id === old.id);
    if (!entry || entry.encryptionKey !== old.encryptionKey || entry.signingKey !== old.signingKey || (old.revoked && !entry.revoked)) throw new CryptoError("deviceIdentityChanged", "Device identity or revocation changed");
  }
  if (next.revision === anchor.revision + 1 && next.previous !== anchor.signature) throw new CryptoError("directoryFork", "Device directory fork");
}

export function signDirectory(userId: string, rootSeed: Uint8Array, devices: DirectoryDevice[], previous: DeviceDirectory | null, retainedOperations: string[] = []): DeviceDirectory {
  const revoked=!!previous && devices.some(d=>d.revoked && !previous.devices.find(old=>old.id===d.id)?.revoked);
  const unsigned: Omit<DeviceDirectory,"signature"> = { schema:1,userId,rootKey:identityPublicKey(rootSeed),revision:(previous?.revision ?? 0)+1,revocationEpoch:(previous?.revocationEpoch ?? 0)+(revoked ? 1:0),previous:previous?.signature ?? null,devices:[...devices].sort((a,b)=>a.id < b.id ? -1 : a.id > b.id ? 1 : 0) };
  const retained=[...new Set([...(previous?.retainedOperations ?? []),...retainedOperations])].sort();
  if(retained.length) unsigned.retainedOperations=retained;
  const result = {...unsigned,signature:signText(rootSeed,directoryBody(unsigned))};
  validate(result,userId,result.rootKey);
  if (previous) { validate(previous,userId,result.rootKey); validateTransition(result,previous); }
  return result;
}

export function verifyDirectorySignature(directory: DeviceDirectory, userId: string, rootKey: string): void {
  validate(directory,userId,rootKey);
}

export function verifyDirectory(directory: DeviceDirectory, userId: string, rootKey: string, anchor: DeviceDirectory | null): void {
  validate(directory,userId,rootKey);
  if (!anchor) throw new CryptoError("verifyDirectoryFirst", "Verify a directory checkpoint on a trusted device first");
  validate(anchor,userId,rootKey);
  validateTransition(directory,anchor);
}
export async function directoryFingerprint(directory: DeviceDirectory): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256",utf8(directoryBody(directory)+directory.signature)));
  return Array.from(hash,b=>b.toString(16).padStart(2,"0")).join("").toUpperCase();
}
export async function acceptDirectoryCheckpoint(directory: DeviceDirectory, userId: string, rootKey: string, independentlyVerifiedDigest: string): Promise<DeviceDirectory> {
  validate(directory,userId,rootKey);
  if ((await directoryFingerprint(directory)) !== independentlyVerifiedDigest.replace(/\s/g,"").toUpperCase()) throw new CryptoError("directoryCheckpointMismatch", "Directory checkpoint mismatch");
  return structuredClone(directory);
}

export async function createSigningAuthority(): Promise<{publicKey:string;privateKey:CryptoKey}> {
  const pair = await crypto.subtle.generateKey("Ed25519",false,["sign","verify"]) as CryptoKeyPair;
  return { publicKey:toB64u(new Uint8Array(await crypto.subtle.exportKey("raw",pair.publicKey))),privateKey:pair.privateKey };
}
export async function authorityDeviceFingerprint(device: {deviceId:string;publicKey:string;signingPublicKey?:string}): Promise<string> {
  const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",utf8(JSON.stringify(["office-device-fingerprint-v2",device.deviceId,device.publicKey,device.signingPublicKey ?? null]))));
  return Array.from(digest,b=>b.toString(16).padStart(2,"0")).join("").toUpperCase();
}
const operationBody = (domain: string, payload: unknown) => JSON.stringify(["office-device-operation-v1",domain,payload]);
export async function operationDigest(domain: string,payload: unknown,signature: string): Promise<string> {
  return toB64u(new Uint8Array(await crypto.subtle.digest("SHA-256",utf8(JSON.stringify(["office-retained-operation-v1",domain,payload,signature])))));
}
export async function signDeviceOperation(privateKey: CryptoKey, domain: string, payload: unknown): Promise<string> {
  return toB64u(new Uint8Array(await crypto.subtle.sign("Ed25519",privateKey,utf8(operationBody(domain,payload)))));
}
export function verifyDeviceOperation(directory: DeviceDirectory, deviceId: string, domain: string, payload: unknown, signature: string): boolean {
  const device = directory.devices.find(d=>d.id === deviceId && !d.revoked);
  return !!device && verifyText(device.signingKey,operationBody(domain,payload),signature);
}
