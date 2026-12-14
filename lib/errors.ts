export type ErrorShape = { message?: string; code?: string | null; details?: string | null; hint?: string | null; status?: number; reason?: string | null };

export class CodedError extends Error {
  constructor(message: string, readonly code: string | null = null, readonly reason: string | null = null, readonly status: number | null = null, readonly details: string | null = null) {
    super(message);
    this.name = "CodedError";
  }
}

export function reasonFromDetails(details: unknown): string | null {
  if (typeof details !== "string" || !details.startsWith("{")) return null;
  try {
    const reason = (JSON.parse(details) as { reason?: unknown }).reason;
    return typeof reason === "string" ? reason : null;
  } catch {
    return null;
  }
}

export function codedError(error: ErrorShape | null | undefined, status: number | null = null): CodedError {
  if (error instanceof CodedError) return error;
  const details = typeof error?.details === "string" ? error.details : null;
  return new CodedError(error?.message ?? "Unknown error", error?.code ?? null, error?.reason ?? reasonFromDetails(details), status ?? error?.status ?? null, details);
}

export function codeOf(error: unknown): string | null {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : null;
}

export function reasonOf(error: unknown): string | null {
  const value = error as { reason?: unknown; details?: unknown } | null;
  if (typeof value?.reason === "string") return value.reason;
  return reasonFromDetails(value?.details);
}

export const isConflict = (error: unknown) => codeOf(error) === "PT409";
