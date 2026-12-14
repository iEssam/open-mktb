import { CodedError } from "../errors";

export const supportsPush = () => typeof window !== "undefined" && window.isSecureContext && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

export async function pushRequest(path: string, method: string, body?: unknown) {
  const response = await fetch(`/api/push/${path}`, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body), cache: "no-store" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new CodedError("push-request-failed", null, typeof data?.error === "string" ? data.error : null, response.status);
  return data;
}

export async function pushRegistration() {
  await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
  return navigator.serviceWorker.ready;
}

export async function disableDevicePush() {
  if (!supportsPush()) return;
  const subscription = await (await navigator.serviceWorker.getRegistration("/"))?.pushManager.getSubscription();
  if (!subscription) return;
  try { await pushRequest("subscription", "DELETE", { endpoint: subscription.endpoint }); }
  finally { await subscription.unsubscribe(); }
}

export function applicationServerKey(value: string) {
  const raw = atob(value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4));
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}
