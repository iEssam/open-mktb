import { asUser, gateway, insertAudit } from "./gateway";
import { store } from "./oauth/store";
import type { Audit } from "./server";

export type Caller = { userId: string; clientId: string; access: "read" | "write"; tx: Tx; audit: Audit };
export type Tx = <T>(mode: "read" | "write", fn: (db: import("./db").Db, audit: Audit) => Promise<T>) => Promise<T>;
export type AuthFailure = { status: 401 | 403 | 503; error: string; description: string };

export function bearerOf(header: string | null): string | null {
  const m = /^Bearer\s+([A-Za-z0-9._~+/=-]+)$/i.exec(header ?? "");
  return m ? m[1] : null;
}

export async function authenticate(request: Request, deps = { store, asUser, gateway }): Promise<{ ok: true; caller: Caller } | { ok: false; failure: AuthFailure }> {
  const fail = (status: AuthFailure["status"], error: string, description: string) => ({ ok: false as const, failure: { status, error, description } });
  const token = bearerOf(request.headers.get("authorization"));
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return fail(401, "invalid_token", "Sign in is required.");
  if (!process.env.MCP_DATABASE_URL || !process.env.MCP_OAUTH_SECRET) return fail(503, "server_error", "Not configured.");
  try {
    const grant = await deps.store.lookup(token);
    if (!grant) return fail(401, "invalid_token", "The token is invalid or expired.");
    const { user_id: userId, client_id: clientId, access } = grant;
    const [profile] = await deps.asUser(userId, clientId, "read", db => db.select("profiles", { columns: "id,active", filter: { eq: { id: userId } }, limit: 1 }));
    if (!profile?.active) return fail(403, "access_denied", "This account is not active.");
    const audit: Audit = async entry => {
      try { await deps.gateway(tx => insertAudit(tx, userId, clientId, entry)); }
      catch { console.error("MCP audit insert failed"); }
    };
    return { ok: true, caller: { userId, clientId, access, tx: (mode, fn) => deps.asUser(userId, clientId, mode, fn), audit } };
  } catch { return fail(503, "server_error", "The request could not be completed."); }
}
