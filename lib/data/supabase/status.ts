"use client";

import { create } from "zustand";
import type { Task } from "../../types";
import { uniqueHidden, type HiddenItem } from "../../hiddenItems";
import { CryptoError, type CryptoErrorCode } from "../../crypto/cryptoErrors";
import { reasonOf } from "../../errors";

export const useSyncStatus = create<{
  error: string | null;
  kind: SyncErrorKind | null;
  hidden: HiddenItem[];
  dismissed: string[];
  saveSessionBlocked: boolean;
  deletedTaskDrafts: Task[];
  sprintConflict: boolean;
  overlaps: string[];
  addOverlaps: (taskKeys: string[]) => void;
  dismissOverlaps: () => void;
  addDeletedTaskDrafts: (tasks: Task[]) => void;
  dismissDeletedTaskDrafts: () => void;
  fail: (message: string, kind?: SyncErrorKind) => void;
  ok: () => void;
  setHidden: (items: HiddenItem[]) => void;
  addHidden: (items: HiddenItem[]) => void;
  removeHidden: (items: HiddenItem[]) => void;
  dismiss: (projectId: string) => void;
}>((set) => ({
  error: null,
  kind: null,
  hidden: [],
  dismissed: [],
  saveSessionBlocked: false,
  deletedTaskDrafts: [],
  sprintConflict: false,
  overlaps: [],
  addOverlaps: (taskKeys) => set((s) => ({ overlaps: [...new Set([...s.overlaps, ...taskKeys])] })),
  dismissOverlaps: () => set({ overlaps: [], sprintConflict: false }),
  addDeletedTaskDrafts: (tasks) => set((s) => ({ deletedTaskDrafts: [...new Map([...s.deletedTaskDrafts, ...tasks].map((task) => [task.id, task])).values()] })),
  dismissDeletedTaskDrafts: () => set({ deletedTaskDrafts: [] }),
  fail: (error, kind = "generic") => set({ error, kind }),
  ok: () => set({ error: null, kind: null }),
  setHidden: (items) => set({ hidden: uniqueHidden(items) }),
  addHidden: (items) => { if (items.length) set((s) => ({ hidden: uniqueHidden([...s.hidden, ...items]) })); },
  removeHidden: (items) => {
    const gone = new Set(items.map((i) => `${i.table}:${i.id}`));
    set((s) => ({ hidden: s.hidden.filter((h) => !gone.has(`${h.table}:${h.id}`)) }));
  },
  dismiss: (projectId) => set((s) => ({ dismissed: s.dismissed.includes(projectId) ? s.dismissed : [...s.dismissed, projectId] })),
}));

export type SyncErrorKind = "verification" | "downgrade" | "recovered" | "sessionRequired" | "generic";

export class SyncError extends Error {
  constructor(readonly kind: Exclude<SyncErrorKind, "generic">, message: string) {
    super(message);
    this.name = "SyncError";
  }
}

const VERIFY_CODES = new Set<CryptoErrorCode>([
  "verifyMembers", "verifyCheckpoint", "verifyCheckpointFirst", "verifyPolicySigner", "verifyProjectPolicy",
  "verifyProjectCheckpoint", "verifiedPolicyRequired", "verifyDirectoryFirst",
]);
const VERIFY_REASONS = new Set(["verify_member_directories"]);

export const SAVE_SESSION_REQUIRED = "Save requires the current account session";

export function syncErrorKindOf(error: unknown): SyncErrorKind {
  if (error instanceof SyncError) return error.kind;
  if (error instanceof CryptoError) {
    if (error.code === "previousOperationRecovered") return "recovered";
    return VERIFY_CODES.has(error.code) ? "verification" : "generic";
  }
  const reason = reasonOf(error);
  return reason && VERIFY_REASONS.has(reason) ? "verification" : "generic";
}
