import { timingSafeEqual } from "node:crypto";
import { json } from "@/lib/supabase/guard";
import { pushConfigured, pushDatabase, sendDevicePush } from "@/lib/push/server";

export const runtime = "nodejs";
export const maxDuration = 60;
export async function GET(req: Request) {
  const expected = process.env.CRON_SECRET;
  const provided = req.headers.get("authorization") ?? "";
  const wanted = Buffer.from(`Bearer ${expected}`);
  const received = Buffer.from(provided);
  if (!expected || received.length !== wanted.length || !timingSafeEqual(received, wanted)) return json({ error: "unauthorized" }, 401);
  if (!pushConfigured()) return json({ error: "push-not-configured" }, 503);
  const db = pushDatabase();
  const { data: jobs, error } = await db.rpc("claim_task_push");
  if (error) return json({ error: "queue-unavailable" }, 503);
  let delivered = 0;
  await Promise.all((jobs ?? []).map(async (job: { id: string; user_id: string; task_id: string; kind: string }) => {
    const [{ data: devices, error: deviceError }, { data: profile, error: profileError }] = await Promise.all([
      db.from("push_subscriptions").select("id,endpoint,p256dh,auth").eq("user_id", job.user_id),
      db.from("profiles").select("locale").eq("id", job.user_id).maybeSingle(),
    ]);
    if (deviceError || profileError || !profile) return;
    const results = await Promise.all((devices ?? []).map(async (device) => {
      try { await sendDevicePush(device, job.kind, job.id, job.task_id, profile.locale); return true; }
      catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) { await db.from("push_subscriptions").delete().eq("id", device.id); return true; }
        return false;
      }
    }));
    if (results.every(Boolean)) {
      const { error: ackError } = await db.from("push_outbox").update({ delivered_at: new Date().toISOString() }).eq("id", job.id);
      if (!ackError) delivered++;
    }
  }));
  return json({ processed: jobs?.length ?? 0, delivered });
}
