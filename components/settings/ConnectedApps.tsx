"use client";

import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { Button, Skeleton } from "@/components/ui";
import { ago } from "@/lib/format";
import type { AppLocale } from "@/i18n/config";
import type { Brand } from "@/lib/mcp/oauth/brands";
import { listConnectedApps, setAppAccess, disconnectApp } from "./connectedAppsActions";
import { AppMark } from "./AppMark";
import { ConnectGuide } from "./ConnectGuide";

type App = { clientId: string; name: string; access: "read" | "write"; lastUsedAt: string | null; brand: Brand | null; host: string | null };

export function ConnectedApps() {
  const t = useTranslations("mcp");
  const locale = useLocale() as AppLocale;
  const [apps, setApps] = useState<App[] | null>(null);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    setApps(await listConnectedApps());
  }, []);
  useEffect(() => { void load().catch(() => { setApps([]); setError(true); }); }, [load]);

  const run = async (fn: () => Promise<unknown>) => {
    setError(false);
    try { await fn(); await load(); } catch { setError(true); }
  };
  const setAccess = (a: App, access: "read" | "write") => run(() => setAppAccess(a.clientId, access));
  const disconnect = (a: App) => run(() => disconnectApp(a.clientId));

  if (apps === null) return (
    <div role="status" aria-label={t("loading")} className="flex flex-col gap-1 p-1">
      {[0, 1].map((i) => <div key={i} className="flex items-center gap-3 px-2 py-2"><Skeleton className="size-5 rounded-full" /><div className="flex-1 space-y-1.5"><Skeleton className="h-3.5 w-32" /><Skeleton className="h-3 w-20" /></div><Skeleton className="h-8 w-24" /></div>)}
    </div>
  );
  if (!apps.length) return (
    <div className="flex flex-col gap-1">
      {error && <p role="alert" className="px-3 pt-2 text-12 text-red">{t("saveError")}</p>}
      <ConnectGuide collapsible={false} />
    </div>
  );
  return (
    <div className="flex flex-col gap-1">
      {apps.map((a) => (
        <div key={a.clientId} className="flex flex-wrap items-center gap-3 rounded-12 px-3 py-2">
          <AppMark brand={a.brand} />
          <span className="min-w-0 flex-1 basis-48">
            <span className="block truncate text-legacy-0.9063 font-medium">{a.name}</span>
            <span className="block truncate text-12 text-muted">
              {[a.access === "write" ? t("canChange") : t("readOnly"), a.lastUsedAt ? t("lastUsed", { when: ago(a.lastUsedAt, locale) }) : t("neverUsed"), !a.brand && a.host ? a.host : null].filter(Boolean).join(" · ")}
            </span>
          </span>
          <Button variant="ghost" onClick={() => void setAccess(a, a.access === "write" ? "read" : "write")}>{a.access === "write" ? t("makeReadOnly") : t("allowChanges")}</Button>
          <Button variant="danger" onClick={() => void disconnect(a)}>{t("disconnect")}</Button>
        </div>
      ))}
      {error && <p role="alert" className="px-3 text-12 text-red">{t("saveError")}</p>}
      <ConnectGuide collapsible />
    </div>
  );
}
