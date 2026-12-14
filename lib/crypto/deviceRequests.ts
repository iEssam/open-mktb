
export type RejectResult = "rejected" | "active" | "revoked" | "gone";

export type DeviceAction = "review" | "revoke" | "none";

export class DeviceRequestError extends Error {
  readonly code = "unexpectedResponse" as const;
  constructor() { super("Unexpected server response"); this.name = "DeviceRequestError"; }
}

export function deviceAction(status: string, isThisDevice: boolean): DeviceAction {
  if (isThisDevice) return "none";
  if (status === "pending") return "review";
  if (status === "active") return "revoke";
  return "none";
}

export function asRejectResult(value: unknown): RejectResult {
  if (value === "rejected" || value === "active" || value === "revoked" || value === "gone") return value;
  throw new DeviceRequestError();
}

