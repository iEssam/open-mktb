"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { repository } from "../data";
import { initialData } from "../data/demo";
import { useStorageStatus } from "../storage";
import { DATA_KEYS, PREF_KEYS } from "../data";
import { repositoryStorage, type Persisted } from "./persistence";
import { createIntegrationsSlice } from "./slices/integrations";
import { createMeetingsSlice } from "./slices/meetings";
import { createNotificationsSlice } from "./slices/notifications";
import { createProjectsSlice } from "./slices/projects";
import { createSessionSlice } from "./slices/session";
import { createSprintsSlice } from "./slices/sprints";
import { createTasksSlice } from "./slices/tasks";
import type { State } from "./types";

export type { Data, State } from "./types";

const persisted = [...DATA_KEYS, ...PREF_KEYS] as const;

export const useStore = create<State>()(
  persist(
    (...a) => ({
      ...initialData(),
      ...createSessionSlice(...a),
      ...createTasksSlice(...a),
      ...createProjectsSlice(...a),
      ...createSprintsSlice(...a),
      ...createMeetingsSlice(...a),
      ...createNotificationsSlice(...a),
      ...createIntegrationsSlice(...a),
    }),
    {
      name: "office",
      storage: repositoryStorage(repository),
      skipHydration: true,
      onRehydrateStorage: () => (_state, error) => {
        useStorageStatus.setState({ error: error ? "readFailed" : null });
      },
      partialize: (s): Persisted => Object.fromEntries(persisted.map((k) => [k, s[k]])),
    },
  ),
);

export const useMe = () => {
  const id = useStore((s) => s.currentUserId);
  const members = useStore((s) => s.members);
  return members.find((m) => m.id === id) ?? null;
};
