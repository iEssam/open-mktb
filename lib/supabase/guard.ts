import "server-only";
import { NextResponse } from "next/server";
import { AdminNotConfigured, supabaseAdmin } from "./admin";
import type { ProfileRow } from "./database.types";
import { supabaseServer } from "./server";

export const NO_STORE = { "Cache-Control": "no-store, max-age=0" } as const;

export const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE });

type Guard = { ok: true; userId: string; profile: ProfileRow } | { ok: false; response: NextResponse };

export function rejectCrossSite(req: Request, opts: { json?: boolean } = { json: true }): NextResponse | null {
  const origin = req.headers.get("origin");
  const own = new URL(req.url).origin;
  const allowed = new Set([process.env.NEXT_PUBLIC_SELF_HOSTED === "1" ? undefined : own, process.env.NEXT_PUBLIC_SITE_URL].filter(Boolean) as string[]);
  if (!origin || !allowed.has(origin)) return json({ error: "forbidden" }, 403);
  if (opts.json && !(req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) return json({ error: "invalid-request" }, 415);
  return null;
}

export async function requireSuperAdmin(): Promise<Guard> {
  const supabase = await supabaseServer();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return { ok: false, response: json({ error: "unauthenticated" }, 401) };
  const { data: profile } = await supabase.from("profiles").select("*").eq("id", data.user.id).maybeSingle();
  if (!profile || !profile.is_super_admin || !profile.active) return { ok: false, response: json({ error: "forbidden" }, 403) };
  return { ok: true, userId: data.user.id, profile };
}

export async function auditAdminAction(actor: string, action: string, target: string | null) {
  const { error } = await supabaseAdmin().rpc("log_admin_action" as never, { p_actor: actor, p_action: action, p_target: target } as never);
  if (error) throw new Error("audit log write failed");
}

export function failure(e: unknown) {
  if (e instanceof AdminNotConfigured) return json({ error: "not-configured" }, 503);
  console.error("[admin]", e instanceof Error ? e.message : "unknown error");
  return json({ error: "server-error" }, 500);
}

export const siteOrigin = (req: Request) => process.env.NEXT_PUBLIC_SITE_URL || new URL(req.url).origin;

export function acceptLink(req: Request, tokenHash: string, type: "invite" | "recovery") {
  return `${siteOrigin(req)}/auth/accept?token_hash=${encodeURIComponent(tokenHash)}&type=${type}`;
}

export const isEmail = (v: unknown): v is string => typeof v === "string" && v.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
