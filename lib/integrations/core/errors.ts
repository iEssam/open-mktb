export type ProviderEventReason = "repository-mismatch" | "invalid-event";

export class ProviderEventError extends Error {
  constructor(readonly reason: ProviderEventReason, message: string = reason) {
    super(message);
    this.name = "ProviderEventError";
  }
}
