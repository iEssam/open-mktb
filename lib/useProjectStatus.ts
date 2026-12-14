"use client";

import { useMemo } from "react";
import { useFullyLoaded } from "./data/loadState";
import { effectiveStatus, lastActivityAt } from "./roles";
import { useStore } from "./store";
import type { Project } from "./types";
import { useShallow } from "zustand/react/shallow";

export function useProjectStatuses() {
  const { projects, tasks, activity, comments } = useStore(useShallow((s) => ({ projects: s.projects, tasks: s.tasks, activity: s.activity, comments: s.comments })));
  const full = useFullyLoaded();
  return useMemo(() => {
    const map = new Map<string, ReturnType<typeof effectiveStatus> & { lastActivity: string }>();
    for (const p of projects) {
      const last = full ? lastActivityAt(p, tasks, activity, comments) : new Date().toISOString();
      map.set(p.id, { ...effectiveStatus(p, last), lastActivity: last });
    }
    return map;
  }, [projects, tasks, activity, comments, full]);
}

export function useProjectStatus(project: Project) {
  return useProjectStatuses().get(project.id)!;
}
