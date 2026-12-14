import { InviteCodeError, type InviteCodeErrorCode } from "./inviteCodes";
import { CryptoError } from "./cryptoErrors";

export type InviteFlowErrorCode = "readInvitations" | "untrustedDevice" | "cannotIssueInvite" | "policyRequired" | "projectNotTrusted" | "codeTooLarge" | "readInvitation" | "inviterNoEncryption" | "cannotIssueJoin" | "verifyOnDevice" | "notWaitingForJoin" | "inviteeNoEncryption" | "verificationLost" | "readProject" | "policyMismatch" | "rotationRequired" | "memberVerification" | "securityFailure" | "generic";
export class InviteFlowError extends Error {
  constructor(public readonly code: InviteFlowErrorCode) { super(code); this.name = "InviteFlowError"; }
}
export type InviteFailure = { kind: "flow"; code: InviteFlowErrorCode } | { kind: "code"; code: InviteCodeErrorCode };

export function inviteFailure(error: unknown): InviteFailure {
  if (error instanceof InviteCodeError) return {kind: "code", code: error.code};
  if (error instanceof InviteFlowError) return {kind: "flow", code: error.code};
  if (error instanceof CryptoError) return {kind: "flow", code: error.code === "rotationBeforeWriting" || error.code === "revocationRequiresRotation" ? "rotationRequired" : "securityFailure"};
  return {kind: "flow", code: "generic"};
}
export function inviteFailureNeedsSecurity(failure: InviteFailure): boolean {
  return failure.kind === "flow" && ["untrustedDevice", "policyRequired", "securityFailure"].includes(failure.code);
}
export function inviteFailureNeedsNewInvitation(failure: InviteFailure): boolean {
  return (failure.kind === "flow" && failure.code === "policyMismatch") || (failure.kind === "code" && failure.code === "checkpointMismatch");
}
