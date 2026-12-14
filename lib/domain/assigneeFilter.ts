import type { Task } from "../types";

export type AssigneeFilter = "all" | "none" | string;

export function filterByAssignee<T extends Pick<Task, "assigneeId">>(tasks: readonly T[], filter: AssigneeFilter): T[] {
  if (filter === "all") return [...tasks];
  if (filter === "none") return tasks.filter((t) => !t.assigneeId);
  return tasks.filter((t) => t.assigneeId === filter);
}

export type AssigneeChoice =
  | { kind: "mine"; value: string }
  | { kind: "none"; value: "none" }
  | { kind: "all"; value: "all" }
  | { kind: "member"; value: string; separated: boolean };

export function assigneeChoices<M extends { id: string }>(members: readonly M[], meId: string): AssigneeChoice[] {
  const others = members.filter((m) => m.id !== meId);
  return [
    { kind: "mine", value: meId },
    { kind: "none", value: "none" },
    { kind: "all", value: "all" },
    ...others.map((m, i) => ({ kind: "member" as const, value: m.id, separated: i === 0 })),
  ];
}
