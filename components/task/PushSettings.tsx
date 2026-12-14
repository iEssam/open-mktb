"use client";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Settings2 } from "lucide-react";
import { Button } from "@/components/ui";
import { DEMO_MODE } from "@/lib/mode";
import { applicationServerKey, disableDevicePush, pushRegistration, pushRequest, supportsPush } from "@/lib/push/client";
import { reasonOf } from "@/lib/errors";

export function PushSettings({ title }: { title: string }) {
  const t = useTranslations("push");
  const [open, setOpen] = useState(false);
  return <div className="border-b border-line px-3 py-2">
    <div className="flex items-center justify-between gap-3">
      <div className="display text-16">{title}</div>
      <button type="button" aria-expanded={open} aria-label={t("settings")} title={t("settings")} onClick={() => setOpen(v => !v)} className="rounded-full p-2 text-muted transition hover:bg-surface-2 hover:text-text">
        <Settings2 size={17} />
      </button>
    </div>
    {open && <DeviceSettings />}
  </div>;
}

function DeviceSettings() {
  const t = useTranslations("push");
  const [key, setKey] = useState<string | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState<"demo" | "unsupported" | "unconfigured" | "denied" | "requestError" | "disabled" | "permission" | "enabled" | "enableFirst" | "testSent" | null>(null);
  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        if (DEMO_MODE) { setMessage("demo"); return; }
        if (!supportsPush()) { setMessage("unsupported"); return; }
        const config = await pushRequest("subscription", "GET");
        if (cancelled) return;
        setKey(config.publicKey);
        if (!config.publicKey) { setMessage("unconfigured"); return; }
        const subscription = await (await pushRegistration()).pushManager.getSubscription();
        if (!cancelled) setEnabled(!!subscription && config.endpoints.includes(subscription.endpoint));
        if (subscription && !config.endpoints.includes(subscription.endpoint)) await subscription.unsubscribe();
        if (Notification.permission === "denied" && !cancelled) setMessage("denied");
      } catch { if (!cancelled) setMessage("requestError"); }
      finally { if (!cancelled) setBusy(false); }
    }
    void load();
    return () => { cancelled = true; };
  }, []);
  const failed = (error: unknown) => {
    const reason = reasonOf(error);
    setMessage(reason === "push-not-configured" ? "unconfigured" : reason === "subscription-not-found" ? "enableFirst" : "requestError");
  };
  async function toggle() {
    setBusy(true); setMessage(null);
    try {
      if (enabled) { await disableDevicePush(); setEnabled(false); setMessage("disabled"); }
      else {
        if (await Notification.requestPermission() !== "granted") { setMessage("permission"); return; }
        const registration = await pushRegistration();
        const subscription = await registration.pushManager.getSubscription() ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: applicationServerKey(key!) });
        try { await pushRequest("subscription", "POST", subscription.toJSON()); }
        catch (error) { await subscription.unsubscribe(); throw error; }
        setEnabled(true); setMessage("enabled");
      }
    } catch (error) { failed(error); }
    finally { setBusy(false); }
  }
  async function test() {
    setBusy(true); setMessage(null);
    try {
      const subscription = await (await pushRegistration()).pushManager.getSubscription();
      if (!subscription) { setMessage("enableFirst"); return; }
      await pushRequest("test", "POST", { endpoint: subscription.endpoint });
      setMessage("testSent");
    } catch (error) {
      if (reasonOf(error) === "subscription-not-found") setEnabled(false);
      failed(error);
    }
    finally { setBusy(false); }
  }
  if (message === "unconfigured") return <div role="status" className="rounded-10 bg-surface-2 px-3 py-2 text-13 leading-6 text-muted">{t("unconfigured")}</div>;
  return <div className="space-y-3 py-3 text-13">
    <p className="leading-6 text-muted">{t("explanation")}</p>
    <div className="flex flex-wrap gap-2">
      <Button variant="soft" disabled={busy || (!key && !enabled)} onClick={() => void toggle()}>{busy ? t("updating") : enabled ? t("disable") : t("enable")}</Button>
      {enabled && <Button variant="ghost" disabled={busy} onClick={() => void test()}>{t("sendTest")}</Button>}
    </div>
    <p role="status" aria-live="polite" className="leading-6 text-muted">{message && t(message)}</p>
  </div>;
}
