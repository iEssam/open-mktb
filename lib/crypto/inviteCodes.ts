import { fromB64u, toB64u, utf8 } from "./bytes";
import type { ContentCheckpoint } from "./contentCheckpoint";

export const INVITE_CODE_PREFIX = "MKTBI1.";
export const JOIN_CODE_PREFIX = "MKTBJ1.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX64 = /^[A-F0-9]{64}$/;
const HEX32 = /^[A-F0-9]{32}$/;
const LOWER64 = /^[a-f0-9]{64}$/;
const MAX_CODE = 4_000_000;

export interface InviteBundle {
  v: 1 | 2; invite: string; project: string; name: string; supervisor: string; invitee: string;
  directory: string; policy: string; content?: ContentCheckpoint; contentDigest?: string;
}
export const INVITE_CODE_MAX = 4000;
export interface JoinBundle { v: 1; invite: string; project: string; user: string; directory: string }
export type InviteCodeErrorCode = "wrongInviteFormat" | "wrongJoinFormat" | "damagedInvite" | "damagedJoin" | "invalidInvite" | "invalidJoin" | "wrongAccount" | "missingCheckpoint" | "checkpointMismatch" | "wrongInvitation";
export class InviteCodeError extends Error {
  constructor(public readonly code: InviteCodeErrorCode) { super(code); this.name = "InviteCodeError"; }
}

const encode = (prefix: string, value: unknown) => prefix + toB64u(utf8(JSON.stringify(value)));
function parse(code: string, prefix: string): Record<string, unknown> {
  const text = code.replace(/\s/g, "");
  if (!text.startsWith(prefix) || text.length > MAX_CODE) throw new InviteCodeError(prefix === INVITE_CODE_PREFIX ? "wrongInviteFormat" : "wrongJoinFormat");
  try {
    const raw = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(fromB64u(text.slice(prefix.length))));
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error();
    return raw as Record<string, unknown>;
  } catch { throw new InviteCodeError(prefix === INVITE_CODE_PREFIX ? "damagedInvite" : "damagedJoin"); }
}

export const encodeInviteCode = (bundle: InviteBundle) => encode(INVITE_CODE_PREFIX, bundle);
export const encodeJoinCode = (bundle: JoinBundle) => encode(JOIN_CODE_PREFIX, bundle);

export function decodeInviteCode(code: string, expectedInvitee: string): InviteBundle {
  const b = parse(code, INVITE_CODE_PREFIX) as Partial<InviteBundle>;
  const bad = () => new InviteCodeError("invalidInvite");
  if ((b.v !== 1 && b.v !== 2) || ![b.invite, b.project, b.supervisor, b.invitee].every((x) => typeof x === "string" && UUID.test(x))) throw bad();
  if (typeof b.name !== "string" || b.name.length > 120 || typeof b.directory !== "string" || !HEX64.test(b.directory) || typeof b.policy !== "string" || !HEX32.test(b.policy)) throw bad();
  if (b.v === 1 && (b.content == null) !== (b.contentDigest == null)) throw bad();
  if (b.v === 2 && (b.content != null || b.contentDigest == null)) throw bad();
  if (b.contentDigest != null && (typeof b.contentDigest !== "string" || !LOWER64.test(b.contentDigest))) throw bad();
  if (b.content != null && b.content.projectId !== b.project) throw bad();
  if (b.invitee !== expectedInvitee) throw new InviteCodeError("wrongAccount");
  if (b.supervisor === b.invitee) throw bad();
  return b as InviteBundle;
}

export function decodeJoinCode(code: string): JoinBundle {
  const b = parse(code, JOIN_CODE_PREFIX) as Partial<JoinBundle>;
  if (b.v !== 1 || ![b.invite, b.project, b.user].every((x) => typeof x === "string" && UUID.test(x)) || typeof b.directory !== "string" || !HEX64.test(b.directory)) throw new InviteCodeError("invalidJoin");
  return b as JoinBundle;
}
