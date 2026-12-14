import { fromB64u, fromUtf8, randomBytes, toB64u, utf8 } from "./bytes";

export const ENVELOPE_PREFIX = "e1.";

export interface AadContext {
  revision?: number;
  table?: string;
  projectId: string;
  rowId: string;
  field: string;
}

export const isEnvelope = (value: unknown): value is string => typeof value === "string" && /^e[123]\./.test(value);

const aad = (ctx: AadContext, version: number) => utf8(ctx.revision !== undefined
  ? JSON.stringify(["office-content-v3",ctx.table,ctx.projectId,ctx.rowId,ctx.field,version,ctx.revision])
  : ctx.table ? JSON.stringify(["office-content-v2",ctx.table,ctx.projectId,ctx.rowId,ctx.field,version]) : `${ctx.projectId}|${ctx.rowId}|${ctx.field}|${version}`);

export function newProjectKeyBytes(): Uint8Array<ArrayBuffer> {
  return randomBytes(32);
}

export function importProjectKey(raw: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  if (raw.length !== 32) throw new Error("Project key must be 256 bits");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function encryptText(key: CryptoKey, version: number, ctx: AadContext, plain: string): Promise<string> {
  if(ctx.revision!==undefined && (!ctx.table || !Number.isSafeInteger(ctx.revision) || ctx.revision<1)) throw new Error("Invalid authenticated content revision");
  const nonce = randomBytes(12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce, additionalData: aad(ctx, version) }, key, utf8(plain)));
  return `${ctx.revision!==undefined ? `e3.${version}.${ctx.revision}.` : `${ctx.table ? "e2." : ENVELOPE_PREFIX}${version}.`}${toB64u(nonce)}.${toB64u(ct)}`;
}

export function envelopeVersion(envelope: string): number {
  const parts = envelope.split(".");
  const version = Number(parts[1]);
  if (!/^(?:e[12]\.[1-9][0-9]*|e3\.[1-9][0-9]*\.[1-9][0-9]*)\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22,}$/.test(envelope) || !Number.isSafeInteger(version) || version < 1 || (parts[0]==="e3" && !Number.isSafeInteger(Number(parts[2])))) throw new Error("Invalid encrypted envelope");
  return version;
}
export function envelopeRevision(envelope:string):number {
  envelopeVersion(envelope);
  return envelope.startsWith("e3.") ? Number(envelope.split(".")[2]) : 0;
}

export async function decryptText(key: CryptoKey, ctx: AadContext, envelope: string): Promise<string> {
  const version = envelopeVersion(envelope);
  const parts=envelope.split(".");
  if(parts[0]==="e3" && ctx.revision!==envelopeRevision(envelope)) throw new Error("Authenticated content revision mismatch");
  const [nonce,ct]=parts.slice(-2);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64u(nonce), additionalData: aad(ctx, version) }, key, fromB64u(ct));
  return fromUtf8(new Uint8Array(plain));
}
