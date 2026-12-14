import { differenceInCalendarDays, parseISO } from "date-fns";
import type { Activity, Comment, Project, ProjectStatus, Role, Task } from "./types";

export function roleIn(project: Pick<Project, "memberIds" | "supervisorIds">, memberId: string): Role | null {
  if (!project.memberIds.includes(memberId)) return null;
  return project.supervisorIds.includes(memberId) ? "supervisor" : "developer";
}

export const isSupervisorOf = (project: Pick<Project, "memberIds" | "supervisorIds">, memberId: string) => roleIn(project, memberId) === "supervisor";

export function myProjectsByRole(projects: Project[], memberId: string) {
  const live = projects.filter((p) => p.status !== "buried" && p.memberIds.includes(memberId));
  return {
    all: live,
    developing: live.filter((p) => roleIn(p, memberId) === "developer"),
    supervising: live.filter((p) => roleIn(p, memberId) === "supervisor"),
  };
}

export const STALE_DAYS = 14;

export function lastActivityAt(project: Project, tasks: Task[], activity: Activity[], comments: Comment[]) {
  const taskIds = new Set(tasks.filter((t) => t.projectId === project.id).map((t) => t.id));
  let last = project.statusAt > project.createdAt ? project.statusAt : project.createdAt;
  const bump = (iso: string | null | undefined) => {
    if (iso && iso > last) last = iso;
  };
  for (const t of tasks) if (t.projectId === project.id) (bump(t.createdAt), bump(t.doneAt));
  for (const a of activity) if (taskIds.has(a.taskId)) bump(a.at);
  for (const c of comments) if (taskIds.has(c.taskId)) bump(c.createdAt);
  return last;
}

export function effectiveStatus(project: Project, lastActivity: string): { status: ProjectStatus; auto: boolean; idleDays: number } {
  const idleDays = differenceInCalendarDays(new Date(), parseISO(lastActivity));
  if (project.status === "buried") return { status: "buried", auto: false, idleDays };
  if (project.status === "paused") return { status: "paused", auto: false, idleDays };
  if (idleDays >= STALE_DAYS) return { status: "paused", auto: true, idleDays };
  return { status: "active", auto: false, idleDays };
}

