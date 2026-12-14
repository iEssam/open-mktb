"use client";

import { DATA_KEYS, type OfficeRepository, type OfficeSnapshot } from "./repository";
import { emptyState } from "./empty";
import { workspaceScope } from "./workspaceScope";

let accountId: string | null = null;

export function bindWorkspace(id: string) {
  accountId = id;
}

const key = () => accountId ? `office-workspace-v2:${accountId}:${workspaceScope().workspaceId}` : null;

export const accountRepository: OfficeRepository = {
  kind: "account-local",
  saveDebounceMs: 0,
  async load() {
    const name = key();
    const raw = name ? window.localStorage.getItem(name) ?? (workspaceScope().isDefault ? window.localStorage.getItem(`office-workspace-v1:${accountId}`) : null) : null;
    if (!raw) return emptyState();
    const parsed = JSON.parse(raw) as { state?: Record<string, unknown> };
    if (!parsed.state || typeof parsed.state !== "object") throw new Error("invalid-snapshot");
    const data = Object.fromEntries(DATA_KEYS.filter((k) => k in parsed.state!).map((k) => [k, parsed.state![k]]));
    return { ...emptyState(), ...data, members: [] } as OfficeSnapshot;
  },
  async save(snapshot) {
    const name = key();
    if (name) window.localStorage.setItem(name, JSON.stringify({ state: snapshot, version: 0 }));
  },
  async clear() {
    const name = key();
    if (name) window.localStorage.removeItem(name);
    if (workspaceScope().isDefault) window.localStorage.removeItem(`office-workspace-v1:${accountId}`);
  },
  async exportBackup() {
    const name = key();
    const raw = name ? window.localStorage.getItem(name) : null;
    if (!raw) throw new Error("no-backup");
    return raw;
  },
};
