"use client";

import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { resolvePresence, type Presence, type StatusOverride } from "./presence";
import { useStore } from "./store";
import type { Member, WorkStatus } from "./types";

const MAX_DELAY = 2 ** 31 - 1;
const wanted = new Map<symbol, number>();
const listeners = new Set<() => void>();
let version = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

function bump() {
  version++;
  for (const l of listeners) l();
}
function arm() {
  if (timer) clearTimeout(timer);
  timer = undefined;
  const next = Math.min(...wanted.values());
  if (!Number.isFinite(next)) return;
  timer = setTimeout(() => { timer = undefined; bump(); }, Math.min(Math.max(next - Date.now(), 0) + 50, MAX_DELAY));
}
const onVisible = () => { if (document.visibilityState === "visible") bump(); };
function subscribe(listener: () => void) {
  if (!listeners.size) document.addEventListener("visibilitychange", onVisible);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) document.removeEventListener("visibilitychange", onVisible);
  };
}
const snapshot = () => version;

export function usePresenceMap(members: readonly Member[]): Map<string, Presence> {
  const meetings = useStore((s) => s.meetings);
  const v = useSyncExternalStore(subscribe, snapshot, snapshot);
  const key = members.map((m) => `${m.id}|${m.schedule ? JSON.stringify(m.schedule) : ""}|${m.override?.status ?? ""}|${m.override?.until ?? ""}`).join("\n");
  const result = useMemo(() => {
    const now = Date.now();
    return new Map(members.map((m) => [m.id, resolvePresence({ userId: m.id, now, schedule: m.schedule, override: m.override, meetings })]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, meetings, v]);
  useEffect(() => {
    const key = Symbol("presence");
    const next = [...result.values()].reduce<number>((min, p) => (p.nextChange !== null && p.nextChange < min ? p.nextChange : min), Infinity);
    if (Number.isFinite(next)) { wanted.set(key, next); arm(); }
    return () => { wanted.delete(key); arm(); };
  }, [result]);
  return result;
}

export function usePresence(member: Pick<Member, "id" | "schedule" | "override">): Presence {
  return usePresenceMap([member as Member]).get(member.id)!;
}

export function usePresenceActions() {
  const updateMember = useStore((s) => s.updateMember);
  const meId = useStore((s) => s.currentUserId);
  const setOverride = useCallback((status: WorkStatus, until: string | null = null) => {
    if (!meId) return;
    const override: StatusOverride = { status, until };
    updateMember(meId, { override, workStatus: status });
  }, [updateMember, meId]);
  const clearOverride = useCallback(() => {
    if (meId) updateMember(meId, { override: null, workStatus: "available" });
  }, [updateMember, meId]);
  return { setOverride, clearOverride };
}
