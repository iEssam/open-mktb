"use client";

import type { PersistStorage, StorageValue } from "zustand/middleware";
import { DATA_KEYS, devicePreferences, PREF_KEYS, type OfficeRepository } from "../data";
import { RETRY_SAVE } from "../data/repository";
import { useStorageStatus } from "../storage";
import { isTheme } from "../design/theme";
import type { State } from "./types";
import { onWorkspaceScopeChange } from "../data/workspaceScope";
import { initialData } from "../data/demo";

export type Persisted = Partial<Pick<State, (typeof DATA_KEYS)[number] | (typeof PREF_KEYS)[number]>>;

const pick = (o: Record<string, unknown>, keys: readonly string[]) => Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]));

const pendingCancellations = new Set<() => void>();
export function cancelPendingPersistence() { for (const cancel of pendingCancellations) cancel(); }
onWorkspaceScopeChange(cancelPendingPersistence);
const pendingFlushes = new Set<() => Promise<void>>();
let inFlight = 0;
export async function flushPendingSaves(timeoutMs = 5000, strict = false): Promise<void> {
  const all = Promise.all([...pendingFlushes].map((f) => strict ? f() : f().catch(() => undefined)));
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([all, new Promise<void>((resolve, reject) => {
      timer = setTimeout(() => strict ? reject(new Error("save-timeout")) : resolve(), timeoutMs);
    })]);
  } finally { clearTimeout(timer); }
}
export const hasUnsavedChanges = () => inFlight > 0 || [...pendingFlushes].some((f) => (f as { waiting?: () => boolean }).waiting?.());
let unloadHooked = false;
function hookUnload() {
  if (unloadHooked || typeof window === "undefined" || typeof window.addEventListener !== "function" || typeof document === "undefined") return;
  unloadHooked = true;
  const now = () => void flushPendingSaves();
  window.addEventListener("pagehide", now);
  window.addEventListener("online", now);
  window.addEventListener(RETRY_SAVE, now);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") now(); });
  window.addEventListener("beforeunload", (e) => {
    now();
    if (hasUnsavedChanges()) { e.preventDefault(); e.returnValue = ""; }
  });
}

export function repositoryStorage(repo: OfficeRepository): PersistStorage<Persisted> {
  let lastSaved: Record<string, unknown> | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let waitingData: Record<string, unknown> | null = null;
  let lastRun: Promise<void> = Promise.resolve();
  let saveError: unknown = null;

  let generation = 0;
  const reset = () => {
    generation++;
    if (timer) clearTimeout(timer);
    timer = null;
    waitingData = null;
    lastSaved = null;
    lastRun = Promise.resolve();
    saveError = null;
  };
  pendingCancellations.add(reset);

  const changed = (data: Record<string, unknown>) => !lastSaved || DATA_KEYS.some((k) => lastSaved![k] !== data[k]);

  const flush = (data: Record<string, unknown>) => {
    if (timer) clearTimeout(timer);
    timer = null; waitingData = null;
    lastSaved = data;
    inFlight++;
    saveError = null;
    const scope = generation;
    const run = repo.save(data as never).then(() => {
      if (repo.kind === "local" && lastSaved === data && useStorageStatus.getState().demoSaveFailed) {
        useStorageStatus.setState({ demoSaveFailed: false });
      }
    }).catch((e) => {
      if (scope !== generation || lastSaved !== data) return;
      if (repo.kind === "local") useStorageStatus.setState({ demoSaveFailed: true });
      saveError = e;
      lastSaved = null;
      waitingData ??= data;
      console.warn(`[${repo.kind}] Failed to save data`, e);
    }).finally(() => { inFlight--; });
    lastRun = run;
    return run;
  };
  const flushNow = Object.assign(async () => {
    await (waitingData ? flush(waitingData) : lastRun);
    if (saveError) throw saveError;
  }, { waiting: () => waitingData !== null });
  pendingFlushes.add(flushNow);
  hookUnload();

  return {
    async getItem() {
      const snapshot = await repo.load();
      let prefs: ReturnType<typeof devicePreferences.load> = null;
      try { prefs = devicePreferences.load(); }
      catch { useStorageStatus.setState({ preferencesFailed: true }); }
      if (prefs && !isTheme(prefs.theme)) delete prefs.theme;
      const freshDemo = !snapshot && process.env.NEXT_PUBLIC_DEMO_MODE === "1" && typeof document !== "undefined"
        ? initialData(document.documentElement.lang) : null;
      if (!snapshot && !prefs && !freshDemo) return null;
      // A legacy demo must not inherit the initial store's default Arabic marker.
      const loaded = snapshot && repo.kind === "local" ? { demoLocale: undefined, ...snapshot } : snapshot;
      lastSaved = loaded ? { ...loaded } : null;
      return { state: { ...(loaded ?? freshDemo ?? {}), ...(prefs ?? {}) } as Persisted, version: 0 } satisfies StorageValue<Persisted>;
    },

    setItem(_name, value) {
      const state = value.state as Record<string, unknown>;
      // Preferences are best-effort. A quota error must never bypass the data queue.
      try {
        devicePreferences.save(pick(state, PREF_KEYS));
        if (useStorageStatus.getState().preferencesFailed) useStorageStatus.setState({ preferencesFailed: false });
      } catch {
        useStorageStatus.setState({ preferencesFailed: true });
      }
      if (repo.kind === "supabase" && state.currentUserId === null) return;
      const data = pick(state, DATA_KEYS);
      if (!changed(data)) {
        if (timer) clearTimeout(timer);
        timer = null;
        waitingData = null;
        return;
      }
      if (timer) clearTimeout(timer);
      if (repo.saveDebounceMs <= 0) void flush(data);
      else { waitingData = data; timer = setTimeout(() => void flush(data), repo.saveDebounceMs); }
    },

    async removeItem() {
      reset();
      devicePreferences.clear();
      await repo.clear();
    },
  };
}
