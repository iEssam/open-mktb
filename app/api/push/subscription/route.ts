import { json, rejectCrossSite } from "@/lib/supabase/guard";
import { workspaceSession } from "@/lib/supabase/workspace";
import { pushConfigured } from "@/lib/push/server";
import { validPushEndpoint, validSubscription } from "@/lib/push/validation";

export async function GET() {
  const session = await workspaceSession();
  if (!session) return json({ error: "unauthenticated" }, 401);
  if (!pushConfigured()) return json({ publicKey: null, endpoints: [] });
  const { data, error } = await session.sb.from("push_subscriptions").select("endpoint").eq("user_id", session.user.id);
  if (error) return json({ error: "subscriptions-unavailable" }, 503);
  return json({ publicKey: process.env.VAPID_PUBLIC_KEY, endpoints: (data ?? []).map(d => d.endpoint) });
}

export async function POST(req: Request) {
  const blocked = rejectCrossSite(req); if (blocked) return blocked;
  const session = await workspaceSession(); if (!session) return json({ error: "unauthenticated" }, 401);
  if (!pushConfigured()) return json({ error: "push-not-configured" }, 503);
  const body = await req.json().catch(() => null);
  if (!validSubscription(body)) return json({ error: "invalid-subscription" }, 400);
  const { error } = await session.sb.from("push_subscriptions").upsert({ user_id: session.user.id, endpoint: body.endpoint, p256dh: body.keys.p256dh, auth: body.keys.auth }, { onConflict: "endpoint" });
  return error ? json({ error: "subscription-save-failed" }, 400) : json({ ok: true });
}

export async function DELETE(req: Request) {
  const blocked = rejectCrossSite(req); if (blocked) return blocked;
  const session = await workspaceSession(); if (!session) return json({ error: "unauthenticated" }, 401);
  const body = await req.json().catch(() => null);
  if (!validPushEndpoint(body?.endpoint)) return json({ error: "invalid-subscription" }, 400);
  const { error } = await session.sb.from("push_subscriptions").delete().eq("endpoint", body.endpoint).eq("user_id", session.user.id);
  return error ? json({ error: "subscription-delete-failed" }, 500) : json({ ok: true });
}
