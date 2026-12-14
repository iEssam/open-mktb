import { CryptoError } from "./cryptoErrors";
import { identityPublicKey, signText, verifyText } from "./identity";
import type { Project } from "../types";

export type PolicyProject = Pick<Project, "id" | "encrypted" | "keyVersion" | "memberIds" | "supervisorIds">;
export type ProjectAuthorities=Record<string,{rootKey:string;revocationEpoch:number}>;
export interface ProjectPolicy {
  schema: 1;
  projectId: string;
  encrypted: boolean;
  keyVersion: number;
  members: string[];
  supervisors: string[];
  revision: number;
  signer: string;
  signerKey: string;
  previous: ProjectPolicy | null;
  previousSignature?: string;
  signature: string;
  authorities?:ProjectAuthorities;
  epochs?: Record<string, string[]>;
}
export const MAX_POLICY_CHAIN = 256;
export const COMPACT_AT = 192;
export const COMPACT_KEEP = 128;
export const FINGERPRINT_WINDOW = 64;
const sorted = (values: string[]) => [...new Set(values)].sort();
const body = (p: Omit<ProjectPolicy, "signature">) => JSON.stringify([
  "office-project-policy-v1", p.projectId, p.encrypted, p.keyVersion,
  p.members, p.supervisors, p.revision, p.signer, p.signerKey, previousSignatureOf(p),
  ...(p.authorities ? [Object.keys(p.authorities).sort().map(id=>[id,p.authorities![id].rootKey,p.authorities![id].revocationEpoch])] : []),
  ...(p.epochs ? [["epochs", Object.keys(p.epochs).sort((a, b) => Number(a) - Number(b)).map((v) => [Number(v), sorted(p.epochs![v])])]] : []),
]);
const previousSignatureOf = (p: Pick<ProjectPolicy, "previous" | "previousSignature">) => p.previous?.signature ?? p.previousSignature ?? null;
export const projectPolicySigningPayload = (p: ProjectPolicy) => body(p);
function historyText(policy:ProjectPolicy, window = MAX_POLICY_CHAIN):string {
  const history:string[][]=[];
  for(let p:ProjectPolicy|null=policy;p && history.length<window;p=p.previous) history.push([body(p),p.signature]);
  return JSON.stringify(history);
}
function sameHistory(a: ProjectPolicy, b: ProjectPolicy): boolean {
  let x: ProjectPolicy | null = a, y: ProjectPolicy | null = b;
  for (let depth = 0; x && y && depth < MAX_POLICY_CHAIN; depth++, x = x.previous, y = y.previous) {
    if (x.signature !== y.signature || body(x) !== body(y)) return false;
    if (!x.previous || !y.previous) return true;
  }
  return true;
}
export const chainLength = (policy: ProjectPolicy | null) => { let n = 0; for (let p = policy; p && n <= MAX_POLICY_CHAIN; p = p.previous) n++; return n; };

export function compactHistory(previous: ProjectPolicy, keep: number): { previous: ProjectPolicy; epochs: Record<string, string[]> } {
  if (keep < 2) throw new CryptoError("historyTooShort", "A compacted history keeps at least the previous link and one before it");
  const copy = (p: ProjectPolicy, left: number): ProjectPolicy => {
    if (left > 1 || !p.previous) return { ...p, previous: p.previous ? copy(p.previous, left - 1) : null };
    const { previous: _dropped, ...rest } = p;
    return { ...rest, previous: null, previousSignature: p.previous.signature };
  };
  let cut: ProjectPolicy | null = previous;
  for (let i = 0; i < keep && cut; i++) cut = cut.previous;
  const epochs: Record<string, Set<string>> = {};
  const add = (v: number | string, ids: string[]) => { for (const id of ids) (epochs[String(v)] ??= new Set()).add(id); };
  for (let p: ProjectPolicy | null = cut, depth = 0; p && depth < MAX_POLICY_CHAIN; p = p.previous, depth++) {
    add(p.keyVersion, p.supervisors);
    for (const [v, ids] of Object.entries(p.epochs ?? {})) add(v, ids);
  }
  return { previous: copy(previous, keep), epochs: Object.fromEntries(Object.entries(epochs).map(([v, ids]) => [v, sorted([...ids])])) };
}
export function policyAuthoritiesMatch(policy:ProjectPolicy,authorities:ProjectAuthorities):boolean {
  return !!policy.authorities && policy.members.every(id=>policy.authorities?.[id]?.rootKey===authorities[id]?.rootKey && policy.authorities[id].revocationEpoch===authorities[id]?.revocationEpoch);
}
export function delegatedAuthority(policy: ProjectPolicy | null, userId: string): { rootKey: string; revocationEpoch: number } | null {
  const entry = policy?.authorities?.[userId];
  return policy && entry && policy.members.includes(userId) && typeof entry.rootKey === "string" && entry.rootKey && Number.isSafeInteger(entry.revocationEpoch) && entry.revocationEpoch >= 0 ? entry : null;
}
export const policyMatches = (policy: ProjectPolicy, p: PolicyProject) =>
  policy.projectId === p.id && policy.encrypted === !!p.encrypted && policy.keyVersion === (p.keyVersion ?? 1) &&
  JSON.stringify(policy.members) === JSON.stringify(sorted(p.memberIds)) &&
  JSON.stringify(policy.supervisors) === JSON.stringify(sorted(p.supervisorIds));

export function policyAllowsGrant(policy: ProjectPolicy | null, grant: { projectId: string; version: number; grantedBy: string; recipientUserId: string }): boolean {
  if (!policy || policy.projectId !== grant.projectId || !policy.encrypted || !policy.members.includes(grant.recipientUserId) || grant.version > policy.keyVersion || grant.version < 1) return false;
  if (grant.grantedBy === grant.recipientUserId) return true;
  for (let current: ProjectPolicy | null = policy; current; current = current.previous) {
    if (current.keyVersion === grant.version && current.supervisors.includes(grant.grantedBy)) return true;
    if (current.epochs?.[String(grant.version)]?.includes(grant.grantedBy)) return true;
  }
  return false;
}

export function signProjectPolicy(p: PolicyProject, signer: string, seed: Uint8Array, previous: ProjectPolicy | null): ProjectPolicy {
  const unsigned = unsignedProjectPolicy(p,signer,identityPublicKey(seed),previous);
  return { ...unsigned, signature: signText(seed, body(unsigned)) };
}
export function unsignedProjectPolicy(p: PolicyProject, signer: string, signerKey: string, previous: ProjectPolicy | null): Omit<ProjectPolicy,"signature"> {
  if (!(previous?.supervisors ?? p.supervisorIds).includes(signer)) throw new CryptoError("policySupervisorRequired", "Trusted supervisor required to approve the policy");
  if (previous && (previous.projectId !== p.id || previous.encrypted !== !!p.encrypted || (p.keyVersion ?? 1) < previous.keyVersion)) throw new CryptoError("policyDowngrade", "Project policy protection cannot be downgraded");
  const compacted = previous && chainLength(previous) + 1 > COMPACT_AT ? compactHistory(previous, COMPACT_KEEP - 1) : null;
  const unsigned: Omit<ProjectPolicy, "signature"> = {
    schema: 1, projectId: p.id, encrypted: !!p.encrypted, keyVersion: p.keyVersion ?? 1,
    members: sorted(p.memberIds), supervisors: sorted(p.supervisorIds), revision: (previous?.revision ?? 0) + 1,
    signer, signerKey, previous: compacted?.previous ?? previous,
    ...(compacted && Object.keys(compacted.epochs).length ? { epochs: compacted.epochs } : {}),
  };
  if (!unsigned.supervisors.length || unsigned.supervisors.some(id => !unsigned.members.includes(id))) throw new CryptoError("invalidSupervisors", "Invalid project policy supervisors");
  return unsigned;
}

export function verifyProjectPolicy(policy: ProjectPolicy, project: PolicyProject, trusted: string | null | ((userId: string) => string | null), anchor: ProjectPolicy | null, verifiedDeviceSignatures?: ReadonlySet<string>): void {
  if (!policy || !policyMatches(policy, project)) throw new CryptoError("policyMismatch", "Project policy does not match server data");
  const keyFor = typeof trusted === "function" ? trusted : () => trusted;
  let current: ProjectPolicy | null = policy;
  for (let depth = 0; current && depth < MAX_POLICY_CHAIN; depth++) {
    if (anchor && current.signature === anchor.signature) {
      if (!sameHistory(current, anchor)) throw new CryptoError("policyTampered", "Project policy history was modified");
      return;
    }
    if (anchor && current.revision <= anchor.revision) throw new CryptoError("policyRollback", "Project policy rollback rejected");
    const key = keyFor(current.signer);
    if (!key || !(verifiedDeviceSignatures?.has(current.signature) || (key === current.signerKey && !current.signature.startsWith("d2.") && verifyText(key, body(current), current.signature)))) throw new CryptoError("verifyPolicySigner", "Verify the project policy signer first");
    if (current.schema !== 1 || !Number.isSafeInteger(current.revision) || current.revision < 1 || !Number.isSafeInteger(current.keyVersion) || current.keyVersion < 1) throw new CryptoError("invalidPolicy", "Invalid project policy");
    if (current.epochs !== undefined && !validEpochs(current.epochs, current.keyVersion)) throw new CryptoError("invalidPolicy", "Invalid project policy");
    const prev: ProjectPolicy | null = current.previous;
    if (!prev && current.previousSignature) {
      throw new CryptoError("compactedPolicyHistory", "Project policy history was compacted; verify a fresh checkpoint");
    }
    if (!prev) {
      if (anchor || current.revision !== 1 || !current.supervisors.includes(current.signer)) throw new CryptoError("incompleteTrustChain", "Project policy trust chain is incomplete");
      return;
    }
    if (prev.projectId !== current.projectId || current.revision !== prev.revision + 1 || current.encrypted !== prev.encrypted || current.keyVersion < prev.keyVersion || !prev.supervisors.includes(current.signer)) throw new CryptoError("unauthorizedPolicyChange", "Unauthorized project policy change");
    if(current.encrypted && current.authorities && !policyAuthoritiesMatch(prev,current.authorities) && current.keyVersion<=prev.keyVersion) throw new CryptoError("revocationRequiresRotation", "Device revocation requires a fresh project key epoch");
    current = prev;
  }
  throw new CryptoError("invalidPolicyChain", "Project policy chain is invalid or too long");
}

function validEpochs(epochs: unknown, keyVersion: number): boolean {
  if (!epochs || typeof epochs !== "object" || Array.isArray(epochs)) return false;
  return Object.entries(epochs).every(([v, ids]) => /^[1-9]\d*$/.test(v) && Number(v) <= keyVersion && Array.isArray(ids) && ids.length > 0 && ids.every((id) => typeof id === "string" && id));
}

export async function projectPolicyFingerprint(policy: ProjectPolicy): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(historyText(policy, FINGERPRINT_WINDOW))));
  return Array.from(hash.slice(0, 16), b => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}
