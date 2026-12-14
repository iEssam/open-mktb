import "server-only";
import webpush from "web-push";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { validPushEndpoint } from "./validation";
import { pushPayload } from "./payload";
import { englishEnabled, resolveLocale } from "@/i18n/config";

export const pushDatabase = () => supabaseAdmin() as unknown as SupabaseClient;
export const pushConfigured = () => !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY && process.env.VAPID_SUBJECT && process.env.SUPABASE_SECRET_KEY);

export async function sendDevicePush(device: { endpoint: string; p256dh: string; auth: string }, kind: string, id: string, taskId?: string, profileLocale?: unknown) {
  if (!validPushEndpoint(device.endpoint)) throw new Error("invalid-push-endpoint");
  const locale = resolveLocale(null, profileLocale, null, englishEnabled());
  return webpush.sendNotification({ endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } }, JSON.stringify(await pushPayload(kind, id, taskId, locale)), { TTL: 3600, timeout: 8000, vapidDetails: {
    subject: process.env.VAPID_SUBJECT!, publicKey: process.env.VAPID_PUBLIC_KEY!, privateKey: process.env.VAPID_PRIVATE_KEY!,
  } });
}
