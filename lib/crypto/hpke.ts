import { Aes256Gcm, CipherSuite, HkdfSha256, DhkemX25519HkdfSha256 } from "@hpke/core";
import { fromB64u, toB64u, utf8 } from "./bytes";
import { x25519StorableInIndexedDB } from "./keyStorageSupport";

const suite = new CipherSuite({ kem: new DhkemX25519HkdfSha256(), kdf: new HkdfSha256(), aead: new Aes256Gcm() });

export interface DeviceKeyPair {
  publicKey: string;
  privateKey: CryptoKey;
}

export async function generateDeviceKeyPair(): Promise<DeviceKeyPair> {
  const extractable = !(await x25519StorableInIndexedDB());
  const pair = await crypto.subtle.generateKey({ name: "X25519" }, extractable, ["deriveBits"]) as CryptoKeyPair;
  return { publicKey: toB64u(new Uint8Array(await suite.kem.serializePublicKey(pair.publicKey))), privateKey: pair.privateKey };
}

export async function secureDeviceKey(key: CryptoKey): Promise<CryptoKey> {
  if (key instanceof CryptoKey && !key.extractable) return key;
  const legacy = key as unknown as { key?: Uint8Array<ArrayBuffer> };
  const native = legacy.key ? await suite.kem.deserializePrivateKey(legacy.key.slice().buffer) : key;
  const encoded = new Uint8Array(await crypto.subtle.exportKey("pkcs8", native));
  try {
    return await crypto.subtle.importKey("pkcs8", encoded, { name: "X25519" }, false, ["deriveBits"]);
  } finally {
    encoded.fill(0);
  }
}

export async function deriveRecoveryKeyPair(secret: Uint8Array<ArrayBuffer>): Promise<DeviceKeyPair> {
  if (secret.length < 32) throw new Error("Recovery secret is too short");
  const pair = await suite.kem.deriveKeyPair(secret.slice().buffer);
  return { publicKey: toB64u(new Uint8Array(await suite.kem.serializePublicKey(pair.publicKey))), privateKey: pair.privateKey };
}

export async function wrapSecret(recipientPublicKey: string, secret: Uint8Array<ArrayBuffer>, context: string): Promise<string> {
  const key = await suite.kem.deserializePublicKey(fromB64u(recipientPublicKey).buffer);
  const { enc, ct } = await suite.seal({ recipientPublicKey: key, info: utf8(context) }, secret.buffer);
  return `${toB64u(new Uint8Array(enc))}.${toB64u(new Uint8Array(ct))}`;
}

export async function unwrapSecret(privateKey: CryptoKey, wrapped: string, context: string): Promise<Uint8Array<ArrayBuffer>> {
  const [enc, ct, extra] = wrapped.split(".");
  if (!enc || !ct || extra !== undefined) throw new Error("Invalid key grant");
  const plain = await suite.open({ recipientKey: await secureDeviceKey(privateKey), enc: fromB64u(enc).buffer, info: utf8(context) }, fromB64u(ct).buffer);
  return new Uint8Array(plain);
}

interface GrantContext {
  projectId: string;
  version: number;
  recipient: string;
}
const grantInfo = (c: GrantContext) => `office-pk-grant|${c.projectId}|${c.version}|${c.recipient}`;

export const wrapProjectKey = (recipientPublicKey: string, pk: Uint8Array<ArrayBuffer>, ctx: GrantContext) => wrapSecret(recipientPublicKey, pk, grantInfo(ctx));
export const unwrapProjectKey = (privateKey: CryptoKey, wrapped: string, ctx: GrantContext) => unwrapSecret(privateKey, wrapped, grantInfo(ctx));
