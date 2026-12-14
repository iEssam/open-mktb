export type AuthFailure =
  | "invalidCredentials" | "accountDisabled" | "emailNotConfirmed" | "passwordWeak" | "passwordSame"
  | "expiredLink" | "sessionExpired" | "tooManyAttempts" | "serviceUnavailable" | "unknown";

const BY_CODE: Record<string, AuthFailure> = {
  invalid_credentials: "invalidCredentials",
  user_banned: "accountDisabled",
  email_not_confirmed: "emailNotConfirmed",
  weak_password: "passwordWeak",
  same_password: "passwordSame",
  otp_expired: "expiredLink",
  flow_state_expired: "expiredLink",
  flow_state_not_found: "expiredLink",
  invite_not_found: "expiredLink",
  session_not_found: "sessionExpired",
  session_expired: "sessionExpired",
  refresh_token_not_found: "sessionExpired",
  refresh_token_already_used: "sessionExpired",
  reauthentication_needed: "sessionExpired",
  reauthentication_not_valid: "sessionExpired",
  bad_jwt: "sessionExpired",
  over_request_rate_limit: "tooManyAttempts",
  over_email_send_rate_limit: "tooManyAttempts",
  request_timeout: "serviceUnavailable",
  hook_timeout: "serviceUnavailable",
  hook_timeout_after_retry: "serviceUnavailable",
  unexpected_failure: "serviceUnavailable",
};

export function authFailure(error: unknown): AuthFailure {
  const e = error as { code?: unknown; status?: unknown; name?: unknown } | null;
  if (typeof e?.code === "string" && Object.hasOwn(BY_CODE, e.code)) return BY_CODE[e.code];
  if (e?.name === "AuthRetryableFetchError") return "serviceUnavailable";
  const status = typeof e?.status === "number" ? e.status : null;
  if (status === 0 || (status !== null && status >= 500)) return "serviceUnavailable";
  if (status === 429) return "tooManyAttempts";
  return "unknown";
}
