"use client";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { DEMO_MODE } from "@/lib/mode";
import type { IntegrationItem } from "@/lib/integrations/core/types";
import { createDemand, isStale, type Demand } from "@/lib/integrations/statusDemand";

type Status = { items: Map<string, IntegrationItem[]>; error: boolean; loaded: boolean };
type LinkedItem = { task_id: string; integration_items: IntegrationItem };
type Demands = ReturnType<typeof createDemand>;
const StatusContext = createContext<Status>({ items: new Map(), error: false, loaded: false });
const DemandContext = createContext<Demands | null>(null);
/** `detail`: a task's own view (fresher polling). `list`: status dots on lists. Nothing is fetched while neither is on screen. */
export const useIntegrationStatus = (taskId: string, demand: Demand = "list") => {
  const status = useContext(StatusContext);
  const demands = useContext(DemandContext);
  useEffect(() => (taskId ? demands?.register(demand) : undefined), [demands, demand, taskId]);
  return { ...status, items: status.items.get(taskId) ?? [] };
};

export function IntegrationStatusProvider({ children, userId }: { children: ReactNode; userId: string }) {
  const [links, setLinks] = useState<LinkedItem[]>([]);
  const [error, setError] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const demands = useRef<Demands>(null as unknown as Demands);
  demands.current ??= createDemand();
  useEffect(() => {
    if (DEMO_MODE) return;
    const demand = demands.current;
    const controller = new AbortController(); let running = false; let lastFetchAt: number | null = null;
    let timer: ReturnType<typeof setInterval> | undefined; let timerMs: number | null = null;
    async function refresh(force = false) {
      if (running || document.visibilityState === "hidden" || demand.interval() === null) return;
      if (!force && !isStale(lastFetchAt, Date.now())) return;
      running = true;
      try {
        const collected: LinkedItem[] = [];
        let offset: number | null = 0;
        while (offset !== null) {
          const response: Response = await fetch(`/api/integrations/items?offset=${offset}`, { signal: controller.signal, cache: "no-store" });
          if (!response.ok) throw new Error("integration-status-unavailable");
          const data: { links: LinkedItem[]; nextOffset: number | null } = await response.json();
          if (data.nextOffset !== null && (!Number.isSafeInteger(data.nextOffset) || data.nextOffset <= offset)) throw new Error("invalid-integration-page");
          collected.push(...data.links); offset = data.nextOffset;
        }
        if (!controller.signal.aborted) { lastFetchAt = Date.now(); setLinks(collected); setError(false); setLoaded(true); }
      } catch { if (!controller.signal.aborted) setError(true); }
      finally { running = false; }
    }
    // Follow demand: start or stop polling, and fetch right away when something starts needing the data.
    const sync = () => {
      const ms = demand.interval();
      if (ms === timerMs) return;
      if (timer) clearInterval(timer);
      timer = ms === null ? undefined : setInterval(() => void refresh(true), ms);
      timerMs = ms;
      if (ms !== null) void refresh();
    };
    const unsubscribe = demand.subscribe(sync);
    sync();
    const onVisible = () => void refresh();
    document.addEventListener("visibilitychange", onVisible); window.addEventListener("focus", onVisible);
    return () => { controller.abort(); unsubscribe(); if (timer) clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); window.removeEventListener("focus", onVisible); };
  }, [userId]);
  const value = useMemo(() => {
    const items = new Map<string, IntegrationItem[]>();
    for (const link of links) if (link.integration_items) {
      const existing = items.get(link.task_id) ?? [];
      if (!existing.some(item => item.id === link.integration_items.id)) existing.push(link.integration_items);
      items.set(link.task_id, existing);
    }
    return { items, error, loaded };
  }, [links, error, loaded]);
  return <DemandContext.Provider value={demands.current}><StatusContext.Provider value={value}>{children}</StatusContext.Provider></DemandContext.Provider>;
}

const knownStates = ["open", "draft", "merged", "closed", "running", "pending", "passed", "failed", "canceled", "skipped", "manual"] as const;
type KnownState = typeof knownStates[number];
export function ExternalCodeStatus({ taskId }: { taskId: string }) {
  const t = useTranslations("externalCodeStatus");
  const { items, error, loaded } = useIntegrationStatus(taskId, "detail");
  if (DEMO_MODE) return null;
  return <div className="space-y-2">
    {error ? <p role="status" className="text-12 text-muted">{t("updateError")}</p> : !loaded ? <p role="status" className="text-12 text-muted">{t("loading")}</p> : null}
    {[...items].sort((a,b) => b.occurred_at.localeCompare(a.occurred_at)).map(item => <a key={item.id} href={item.url} target="_blank" rel="noreferrer" className="block rounded-14 border border-line bg-surface px-4 py-3 text-13 hover:bg-surface-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>{t(`kind.${item.kind}`)} <b dir="ltr" className="num">{item.kind === "merge_request" ? "!" : "#"}{item.external_id}</b></span>
        <span className={item.state === "failed" ? "text-red" : item.state === "passed" || item.state === "merged" ? "text-green" : "text-muted"}>{(knownStates as readonly string[]).includes(item.state) ? t(`state.${item.state as KnownState}`) : item.state}</span>
      </div>
      {item.review === "approved" && <p className="mt-1 text-green">{t("approved")}</p>}
      {item.review === "changes" && <p className="mt-1 text-muted">{t("changesRequested")}</p>}
      {item.environment && <p className="mt-1 text-muted">{t(item.environment === "production" ? "production" : "staging")}</p>}
    </a>)}
  </div>;
}
