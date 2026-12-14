import { DEMO_MODE } from "../mode";
import { isSupervisorOf } from "../roles";
import { uid, now } from "../domain/ids";
import type { Activity, ActivityKind, ActivityMeta } from "../types";
import type { State } from "./types";

export function log(s: Pick<State, "activity" | "currentUserId">, taskId: string, kind: ActivityKind, meta: ActivityMeta = {}): Activity[] {
  return [...s.activity, { id: uid(), taskId, actorId: s.currentUserId ?? "", kind, meta, at: now() }];
}

export function canManage(s: Pick<State, "projects" | "currentUserId">, projectId: string) {
  const p = s.projects.find((x) => x.id === projectId);
  return !!p && !!s.currentUserId && isSupervisorOf(p, s.currentUserId);
}

export function canManageProject(s: Pick<State, "projects" | "currentUserId" | "isAdmin">, projectId: string) {
  if (canManage(s, projectId)) return true;
  const p = s.projects.find((x) => x.id === projectId);
  return !!p && s.isAdmin && !p.encrypted && !p.locked && !DEMO_MODE;
}
