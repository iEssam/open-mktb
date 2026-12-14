import { addDays, differenceInCalendarDays, format, parseISO } from "date-fns";
import type { Sprint, Task } from "../types";
import { assertTextLimit, INPUT_LIMITS } from "../inputLimits";

export function firstSprint(a: { id: string; projectId: string; start: Date }): Sprint {
  return {
    id: a.id,
    projectId: a.projectId,
    number: 1,
    start: format(a.start, "yyyy-MM-dd"),
    end: format(addDays(a.start, 13), "yyyy-MM-dd"),
    goal: "",
    status: "planning",
    committedPoints: 0,
    scopeChanges: [],
  };
}

export function recordScopeChange(sprints: Sprint[], task: Task, toSprintId: string | null, at: string): Sprint[] {
  return sprints.map((sp) => {
    if (sp.status !== "active") return sp;
    if (sp.id === toSprintId) return { ...sp, scopeChanges: [...sp.scopeChanges, { at, taskId: task.id, delta: task.points ?? 0 }] };
    if (sp.id === task.sprintId) return { ...sp, scopeChanges: [...sp.scopeChanges, { at, taskId: task.id, delta: -(task.points ?? 0) }] };
    return sp;
  });
}

export function planSprintStart(a: { sprints: Sprint[]; tasks: Task[]; sprintId: string; goal: string; at: string; nextId: string }): { sprints: Sprint[]; tasks: Task[] } | null {
  const sp = a.sprints.find((x) => x.id === a.sprintId);
  if (!sp || sp.status !== "planning") return null;
  assertTextLimit("sprintGoal", a.goal, sp.goal);

  const sum = (ts: Task[]) => ts.reduce((n, t) => n + (t.points ?? 0), 0);
  const committed = sum(a.tasks.filter((t) => t.sprintId === a.sprintId));
  const prevActive = a.sprints.find((x) => x.projectId === sp.projectId && x.status === "active");
  const carry = prevActive ? a.tasks.filter((t) => t.sprintId === prevActive.id && t.status !== "done") : [];

  const end = parseISO(sp.end);
  const len = differenceInCalendarDays(end, parseISO(sp.start));
  const nextStart = addDays(end, 1);
  const next: Sprint = {
    id: a.nextId,
    projectId: sp.projectId,
    number: sp.number + 1,
    start: format(nextStart, "yyyy-MM-dd"),
    end: format(addDays(nextStart, len), "yyyy-MM-dd"),
    goal: "",
    status: "planning",
    committedPoints: 0,
    capacity: sp.capacity ? { ...sp.capacity } : undefined,
    scopeChanges: [],
  };

  return {
    sprints: [
      ...a.sprints.map((x) =>
        x.id === a.sprintId
          ? { ...x, status: "active" as const, goal: a.goal, committedPoints: committed + sum(carry) }
          : x.id === prevActive?.id
            ? { ...x, status: "done" as const, closed: { at: a.at, tasks: structuredClone(a.tasks.filter((t) => t.sprintId === x.id)) } }
            : x,
      ),
      next,
    ],
    tasks: a.tasks.map((t) => (carry.some((c) => c.id === t.id) ? { ...t, sprintId: a.sprintId } : t)),
  };
}

export function planSprintEnd(a: { sprints: Sprint[]; tasks: Task[]; sprintId: string; at: string; nextId: string }): { sprints: Sprint[]; tasks: Task[] } | null {
  const sp = a.sprints.find((x) => x.id === a.sprintId);
  if (!sp || sp.status !== "active") return null;

  const inSprint = a.tasks.filter((t) => t.sprintId === sp.id);
  const closed: Sprint = { ...sp, status: "done", closed: { at: a.at, tasks: structuredClone(inSprint), to: "shelf" } };
  const sprints = a.sprints.map((x) => (x.id === sp.id ? closed : x));
  if (!sprints.some((x) => x.projectId === sp.projectId && x.status === "planning")) {
    const end = parseISO(sp.end);
    const len = differenceInCalendarDays(end, parseISO(sp.start));
    const nextStart = addDays(end, 1);
    sprints.push({
      id: a.nextId,
      projectId: sp.projectId,
      number: Math.max(...a.sprints.filter((x) => x.projectId === sp.projectId).map((x) => x.number)) + 1,
      start: format(nextStart, "yyyy-MM-dd"),
      end: format(addDays(nextStart, len), "yyyy-MM-dd"),
      goal: "",
      status: "planning",
      committedPoints: 0,
      capacity: sp.capacity ? { ...sp.capacity } : undefined,
      scopeChanges: [],
    });
  }
  return { sprints, tasks: a.tasks.map((t) => (t.sprintId === sp.id && t.status !== "done" ? { ...t, sprintId: null } : t)) };
}

export const CAPACITY_MAX = 60;

export function withCapacity(sp: Sprint, memberId: string, value: number | null): Sprint {
  const next = { ...(sp.capacity ?? {}) };
  if (value === null) delete next[memberId];
  else next[memberId] = Math.max(0, Math.min(CAPACITY_MAX, Math.round(value)));
  return { ...sp, capacity: next };
}

export const SPRINT_NAME_MAX = INPUT_LIMITS.sprintName;
export function cleanSprintName(name: string | null | undefined): string | null {
  const text = (name ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, SPRINT_NAME_MAX).trim();
  return text ? text : null;
}
