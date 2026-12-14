import { fromB64u, toB64u, utf8 } from "./bytes";
import type { ContentCheckpoint } from "./contentCheckpoint";
import { projectPolicyFingerprint, type ProjectPolicy } from "./projectPolicy";
import { CryptoError, type CryptoErrorCode } from "./cryptoErrors";

export const SETUP_CODE_PREFIX = "MKTB1.";
const HEX64 = /^[A-F0-9]{64}$/;
const HEX32 = /^[A-F0-9]{32}$/;
const LOWER64 = /^[a-f0-9]{64}$/;
const MAX_CODE = 4_000_000;

export interface SetupProject { id: string; policy: string; content?: ContentCheckpoint; contentDigest?: string }
export interface SetupBundle { v: 1; user: string; directory: string; projects: SetupProject[] }

export type SetupCodeErrorCode = "invalid" | "wrongFormat" | "damaged" | "wrongAccount" | "policyUnavailable" | "policyChanged" | "policyOlder" | "deviceNotTrusted" | "policyReadError" | "directoryUnavailable" | "directoryMismatch" | "directoryOlder" | "directorySignature" | "deviceNotListed";
export class SetupCodeError extends Error {
  constructor(public readonly code: SetupCodeErrorCode) { super(code); this.name = "SetupCodeError"; }
}

export function encodeSetupCode(bundle: SetupBundle): string {
  return SETUP_CODE_PREFIX + toB64u(utf8(JSON.stringify(bundle)));
}

export function decodeSetupCode(code: string, expectedUser: string): SetupBundle {
  const text = code.replace(/\s/g, "");
  if (!text.startsWith(SETUP_CODE_PREFIX) || text.length > MAX_CODE) throw new SetupCodeError("wrongFormat");
  let raw: unknown;
  try { raw = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(fromB64u(text.slice(SETUP_CODE_PREFIX.length)))); }
  catch { throw new SetupCodeError("damaged"); }
  const b = raw as Partial<SetupBundle>;
  if (!b || b.v !== 1 || typeof b.user !== "string" || typeof b.directory !== "string" || !Array.isArray(b.projects)) throw new SetupCodeError("invalid");
  if (b.user !== expectedUser) throw new SetupCodeError("wrongAccount");
  if (!HEX64.test(b.directory)) throw new SetupCodeError("invalid");
  const seen = new Set<string>();
  for (const p of b.projects) {
    if (!p || typeof p.id !== "string" || !p.id || seen.has(p.id) || typeof p.policy !== "string" || !HEX32.test(p.policy)) throw new SetupCodeError("invalid");
    if ((p.content == null) !== (p.contentDigest == null)) throw new SetupCodeError("invalid");
    if (p.contentDigest != null && (typeof p.contentDigest !== "string" || !LOWER64.test(p.contentDigest) || p.content?.projectId !== p.id)) throw new SetupCodeError("invalid");
    seen.add(p.id);
  }
  return b as SetupBundle;
}

export async function setupCheckCode(code: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", utf8(code.replace(/\s/g, ""))));
  const hex = Array.from(digest.slice(0, 4), (x) => x.toString(16).padStart(2, "0")).join("").toUpperCase();
  return `${hex.slice(0, 4)}-${hex.slice(4)}`;
}

export interface SetupDeps {
  acceptDirectory(fingerprint: string): Promise<void>;
  acceptProject(project: SetupProject): Promise<void>;
}
export interface SetupResult { verified: string[]; failed: { id: string; reason: string; code?: SetupCodeErrorCode; cryptoCode?: CryptoErrorCode }[] }

export async function applySetupBundle(bundle: SetupBundle, deps: SetupDeps): Promise<SetupResult> {
  await deps.acceptDirectory(bundle.directory);
  const result: SetupResult = { verified: [], failed: [] };
  for (const project of bundle.projects) {
    try { await deps.acceptProject(project); result.verified.push(project.id); }
    catch (e) { result.failed.push({ id: project.id, reason: e instanceof Error ? e.message : String(e), ...(e instanceof SetupCodeError ? {code:e.code} : e instanceof CryptoError ? {cryptoCode:e.code} : {}) }); }
  }
  return result;
}

export async function checkSetupPolicy(
  projectId: string, remote: ProjectPolicy | null, fingerprint: string, existing: ProjectPolicy | null,
): Promise<ProjectPolicy | null> {
  if (!remote || remote.schema !== 1 || remote.projectId !== projectId || !remote.signature) throw new SetupCodeError("policyUnavailable");
  if ((await projectPolicyFingerprint(remote)) !== fingerprint) throw new SetupCodeError("policyChanged");
  if (existing) {
    if (existing.signature === remote.signature) return null;
    if (existing.revision >= remote.revision) throw new SetupCodeError("policyOlder");
  }
  return remote;
}
