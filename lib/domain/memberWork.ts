import type { Task } from "../types";

export type SprintPhase = "planning" | "active";

export type MemberWork =
  | { kind: "planning"; assigned: number; capacity: number; free: number; over: number }
  | { kind: "none" }
  | { kind: "active"; unit: "points" | "tasks"; done: number; review: number; total: number; remaining: number }
  | { kind: "complete"; unit: "points" | "tasks"; total: number };

type WorkTask = Pick<Task, "status" | "points">;
const pts = (t: WorkTask) => t.points ?? 0;
const sum = (ts: readonly WorkTask[]) => ts.reduce((a, t) => a + pts(t), 0);

export function memberWork(tasks: readonly WorkTask[], phase: SprintPhase, capacity: number): MemberWork {
  if (phase === "planning") {
    const assigned = sum(tasks);
    return { kind: "planning", assigned, capacity, free: Math.max(0, capacity - assigned), over: Math.max(0, assigned - capacity) };
  }
  if (!tasks.length) return { kind: "none" };
  const unit = tasks.every((t) => (t.points ?? 0) > 0) ? "points" : "tasks";
  const measure = unit === "points" ? sum : (ts: readonly WorkTask[]) => ts.length;
  const total = measure(tasks);
  if (tasks.every((t) => t.status === "done")) return { kind: "complete", unit, total };
  const done = measure(tasks.filter((t) => t.status === "done"));
  const review = measure(tasks.filter((t) => t.status === "review"));
  return { kind: "active", unit, done, review, total, remaining: total - done };
}

export function memberWorkText(w: MemberWork, t: (key: "planning" | "planningFree" | "planningOver" | "none" | "complete" | "active", values?: Record<string, string | number>) => string): string {
  switch (w.kind) {
    case "planning":
      return t(w.over ? "planningOver" : w.free ? "planningFree" : "planning", { assigned: w.assigned, capacity: w.capacity, amount: w.over || w.free });
    case "none": return t("none");
    case "complete": return t("complete", { unit: w.unit, total: w.total });
    case "active": return t("active", { unit: w.unit, total: w.total, done: w.done, remaining: w.remaining, review: w.review });
  }
}

export function memberWorkLabel(w: MemberWork, describe: (work: MemberWork) => string): { text: string; tone: "muted" | "over" | "success"; fill: number; pending: number; figure: string } {
  switch (w.kind) {
    case "planning":
      return {
        text: describe(w),
        tone: w.over ? "over" : "muted",
        fill: w.capacity ? Math.min(100, (w.assigned / w.capacity) * 100) : w.assigned ? 100 : 0,
        pending: 0,
        figure: `${w.assigned} / ${w.capacity}`,
      };
    case "none":
      return { text: describe(w), tone: "muted", fill: 0, pending: 0, figure: "—" };
    case "complete":
      return { text: describe(w), tone: "success", fill: 100, pending: 0, figure: `${w.total} / ${w.total}` };
    case "active": {
      const share = (n: number) => (w.total ? (n / w.total) * 100 : 0);
      return {
        text: describe(w),
        tone: "muted",
        fill: share(w.done),
        pending: share(w.review),
        figure: `${w.done} / ${w.total}`,
      };
    }
  }
}
