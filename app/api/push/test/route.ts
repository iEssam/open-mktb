import { json, rejectCrossSite } from "@/lib/supabase/guard";
import { workspaceSession } from "@/lib/supabase/workspace";
import { pushConfigured, sendDevicePush } from "@/lib/push/server";
import { validPushEndpoint } from "@/lib/push/validation";

export async function POST(req: Request) {
  const blocked = rejectCrossSite(req); if (blocked) return blocked;
  const session = await workspaceSession(); if (!session) return json({ error: "unauthenticated" }, 401);
  if (!pushConfigured()) return json({ error: "push-not-configured" }, 503);
  const body = await req.json().catch(() => null);
  if (!validPushEndpoint(body?.endpoint)) return json({ error: "invalid-subscription" }, 400);
  const { data } = await session.sb.from("push_subscriptions").select("endpoint,p256dh,auth").eq("user_id", session.user.id).eq("endpoint", body.endpoint).maybeSingle();
  if (!data) return json({ error: "subscription-not-found" }, 404);
  const { data: profile, error: profileError } = await session.sb.from("profiles").select("locale").eq("id", session.user.id).maybeSingle();
  if (profileError || !profile) return json({ error: "profile-unavailable" }, 503);
  try { await sendDevicePush(data, "test", `test-${Date.now()}`, undefined, profile.locale); return json({ ok: true }); }
  catch { return json({ error: "push-send-failed" }, 502); }
}
