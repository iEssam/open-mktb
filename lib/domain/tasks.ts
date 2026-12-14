import type { JiraBase, Subtask, SubtaskStatus, Task } from "../types";
import { assertTextLimit, INPUT_LIMITS } from "../inputLimits";

export const TASK_TITLE_MAX_LENGTH = INPUT_LIMITS.taskTitle;

export const taskTitleFits = (title: string) => title.length <= TASK_TITLE_MAX_LENGTH;

export function validateTaskTitle(title: string) {
  assertTextLimit("taskTitle", title);
}

export const patchTask = (tasks: Task[], id: string, patch: Partial<Task>): Task[] => tasks.map((task) => {
  if (task.id !== id) return task;
  assertTextLimit("taskTitle", patch.title, task.title);
  assertTextLimit("taskDescription", patch.description, task.description);
  return { ...task, ...patch };
});

export const taskKeyPrefix = (projectTasks: Task[]) => projectTasks[0]?.key.split("-")[0] ?? "TSK";

export function nextTaskSequence(keys: Iterable<string>): number {
  let max = 0;
  for (const key of keys) {
    const suffix = Number(/-(\d+)$/.exec(key)?.[1]);
    if (Number.isSafeInteger(suffix)) max = Math.max(max, suffix);
  }
  return max + 1;
}

export function newTask(a: { id: string; projectId: string; sprintId: string | null; title: string; projectTasks: Task[]; at: string }): Task {
  validateTaskTitle(a.title);
  return {
    id: a.id,
    key: `${taskKeyPrefix(a.projectTasks)}-${nextTaskSequence(a.projectTasks.map((task) => task.key))}`,
    projectId: a.projectId,
    sprintId: a.sprintId,
    title: a.title,
    description: "",
    status: "todo",
    assigneeId: null,
    contributorIds: [],
    points: null,
    dueDate: null,
    subtasks: [],
    links: [],
    createdAt: a.at,
    doneAt: null,
  };
}

export const subtaskStatus = (subtask: Subtask): SubtaskStatus => subtask.done ? "done" : subtask.inReview ? "review" : "open";

export function setSubtaskStatus(task: Task, subtaskId: string, status: SubtaskStatus): Task {
  return {
    ...task,
    subtasks: task.subtasks.map(subtask => {
      if (subtask.id !== subtaskId || subtaskStatus(subtask) === status) return subtask;
      const { inReview: _inReview, ...fields } = subtask;
      return { ...fields, done: status === "done", ...(status === "review" ? { inReview: true } : {}) };
    }),
  };
}

export const snapshotOf = (t: Task): JiraBase => ({ title: t.title, description: t.description, status: t.status, assigneeId: t.assigneeId, points: t.points });
