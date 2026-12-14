import type { Data } from "@/lib/store/types";
import type { HiddenDeleteFailure, HiddenItem } from "@/lib/hiddenItems";

export type OfficeSnapshot = Data;

export interface OfficeRepository {
  readonly kind: string;
  readonly saveDebounceMs: number;
  load(): Promise<Partial<OfficeSnapshot> | null>;
  save(snapshot: OfficeSnapshot): Promise<void>;
  clear(): Promise<void>;
  exportBackup(): Promise<string>;
  subscribe?(host: RemoteHost): () => void;
  loadRest?(host: RemoteHost): Promise<void>;
  deleteHidden?(items: HiddenItem[]): Promise<{ deleted: HiddenItem[]; failed: HiddenDeleteFailure[] }>;
}

export interface RemoteHost {
  getLocal(): OfficeSnapshot;
  apply(patch: Partial<OfficeSnapshot>): void;
}

export const DATA_KEYS = ["members", "projects", "sprints", "tasks", "comments", "activity", "nudges", "meetings", "lastSeen", "demoLocale"] as const satisfies readonly (keyof Data)[];

export const RETRY_SAVE = "office:retry-save";

export const PREF_KEYS = ["currentUserId", "sinceForCurrent", "theme"] as const;
