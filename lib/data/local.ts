"use client";

import { DEMO_MODE } from "../mode";
import { DATA_KEYS, PREF_KEYS, type OfficeRepository } from "./repository";
import { workspaceScope } from "./workspaceScope";

export const DATA_KEY = "office-demo-v4";
export const PREFS_KEY = "office-prefs-v1";

const store = () => window.localStorage;
const preferencesKey = () => {
  if (DEMO_MODE) return PREFS_KEY;
  try { const s = workspaceScope(); return `office-prefs-v2:${s.userId}:${s.workspaceId}`; }
  catch { return "office-prefs-unbound"; }
};

const pick = (o: Record<string, unknown>, keys: readonly string[]) => Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]));

export const localRepository: OfficeRepository = {
  kind: "local",
  saveDebounceMs: 0,

  async load() {
    const raw = store().getItem(DATA_KEY);
    if (raw === null) return null;
    const parsed = JSON.parse(raw) as { state?: Record<string, unknown> };
    if (!parsed.state || typeof parsed.state !== "object") throw new Error("invalid-snapshot");
    return pick(parsed.state, DATA_KEYS) as never;
  },

  async save(snapshot) {
    store().setItem(DATA_KEY, JSON.stringify({ state: snapshot, version: 0 }));
  },

  async clear() {
    store().removeItem(DATA_KEY);
  },

  async exportBackup() {
    const raw = store().getItem(DATA_KEY);
    if (raw === null) throw new Error("no-backup");
    return raw;
  },
};

export const devicePreferences = {
  load(): Record<string, unknown> | null {
    const raw = store().getItem(preferencesKey());
    if (raw !== null) return pick(JSON.parse(raw) as Record<string, unknown>, PREF_KEYS);
    if (!DEMO_MODE) return null;
    const legacy = store().getItem(DATA_KEY);
    if (legacy === null) return null;
    const state = (JSON.parse(legacy) as { state?: Record<string, unknown> }).state ?? {};
    const prefs = pick(state, PREF_KEYS);
    return Object.keys(prefs).length ? prefs : null;
  },
  save(prefs: Record<string, unknown>) {
    store().setItem(preferencesKey(), JSON.stringify(prefs));
  },
  clear() {
    store().removeItem(preferencesKey());
  },
};
