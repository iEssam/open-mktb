import { differenceInCalendarDays, parseISO } from "date-fns";
import type { Member, Sprint, Task } from "./types";
import { SPRINT_BASE_DAYS, workdaysBetween } from "./workweek";

const pts = (t: Task) => t.points ?? 0;

export function sum(tasks: Task[]) {
  return tasks.reduce((a, t) => a + pts(t), 0);
}

export function sprintStats(sprint: Sprint, allTasks: Task[]) {
  const tasks = sprint.status === "done" && sprint.closed
    ? sprint.closed.tasks
    : allTasks.filter((t) => t.sprintId === sprint.id);
  const total = sum(tasks);
  const done = sum(tasks.filter((t) => t.status === "done"));
  const review = sum(tasks.filter((t) => t.status === "review"));
  const blocked = tasks.filter((t) => t.status === "blocked");
  const remaining = tasks.filter((t) => t.status !== "done");
  const unassigned = remaining.filter((t) => !t.assigneeId);
  const scopeDelta = sprint.scopeChanges.reduce((a, c) => a + c.delta, 0);
  const days = Math.max(1, differenceInCalendarDays(parseISO(sprint.end), parseISO(sprint.start)) + 1);
  const asOf = sprint.status === "done" && sprint.closed ? parseISO(sprint.closed.at) : new Date();
  const today = Math.min(days, Math.max(0, differenceInCalendarDays(asOf, parseISO(sprint.start)) + 1));
  return {
    tasks,
    total,
    done,
    progress: total ? Math.round((done / total) * 100) : 0,
    review,
    reviewProgress: total ? Math.round(((done + review) / total) * 100) - Math.round((done / total) * 100) : 0,
    blocked,
    remaining,
    unassigned,
    scopeDelta,
    days,
    today,
    timeProgress: Math.round((today / days) * 100),
  };
}

export function burndown(sprint: Sprint, allTasks: Task[]) {
  const { tasks, total, days, today } = sprintStats(sprint, allTasks);
  const start = parseISO(sprint.start);
  const dayOf = (iso: string) => Math.max(0, differenceInCalendarDays(parseISO(iso), start));
  const later = (d: number, taskId?: string) =>
    sprint.scopeChanges.reduce((a, c) => (dayOf(c.at) > d && (!taskId || c.taskId === taskId) ? a + c.delta : a), 0);
  const scopeOn = (d: number) => total - later(d);
  const initial = scopeOn(0);
  const ideal: number[] = [];
  const actual: (number | null)[] = [];
  let peak = Math.max(total, initial);
  for (let d = 0; d < days; d++) {
    ideal.push(initial - (initial * d) / (days - 1 || 1));
    if (d >= today) {
      actual.push(null);
      continue;
    }
    const doneByDay = tasks
      .filter((t) => t.doneAt && dayOf(t.doneAt) <= d)
      .reduce((a, t) => a + pts(t) - later(d, t.id), 0);
    const scope = scopeOn(d);
    peak = Math.max(peak, scope);
    actual.push(Math.max(0, scope - doneByDay));
  }
  return { ideal, actual, total, peak, days, today };
}

export function isToday(iso: string | null) {
  return !!iso && differenceInCalendarDays(parseISO(iso), new Date()) === 0;
}

export function daysUntil(iso: string) {
  return differenceInCalendarDays(parseISO(iso), new Date());
}

export const hasDeclared = (sprint: Sprint, memberId: string) => sprint.capacity?.[memberId] !== undefined;

export function capacityOf(sprint: Sprint, member: Member) {
  const declared = sprint.capacity?.[member.id];
  if (declared !== undefined) return declared;
  return Math.round((member.capacity * workdaysBetween(sprint.start, sprint.end)) / SPRINT_BASE_DAYS);
}

export type Pace = { kind: "on-track" | "slightly-behind" | "behind" | "awaiting-review"; color: string };
export function sprintPace(st: Pick<ReturnType<typeof sprintStats>, "progress" | "reviewProgress" | "timeProgress" | "remaining">): Pace {
  const submitted = st.progress + st.reviewProgress;
  if (st.remaining.length > 0 && st.remaining.every((t) => t.status === "review")) return { kind: "awaiting-review", color: "var(--yellow)" };
  const gap = st.timeProgress - submitted;
  if (gap <= 0) return { kind: "on-track", color: "var(--green)" };
  if (gap <= 15) return { kind: "slightly-behind", color: "var(--yellow)" };
  return { kind: "behind", color: "var(--red)" };
}

export const allAwaitingReview = (tasks: readonly Pick<Task, "status">[]) =>
  tasks.length > 0 && tasks.every((t) => t.status === "review" || t.status === "done") && tasks.some((t) => t.status === "review");
