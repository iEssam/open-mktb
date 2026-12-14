import type { ImportPlan, Field } from "../integrations/jira";
import type { Activity, JiraBase, Project, Task } from "../types";
import { patchProject } from "./projects";
import { nextTaskSequence, patchTask, snapshotOf, taskKeyPrefix, validateTaskTitle } from "./tasks";
import { assertTextLimit } from "../inputLimits";

export class StaleJiraPlanError extends Error {}

export const JIRA_IMPORT_MAX_OPERATIONS = 1000;

export function jiraImportOperations(plan: Pick<ImportPlan, "created" | "changed" | "linked"> & { rebased?: ImportPlan["rebased"] }): number {
  const changed = new Set(plan.changed.map(({ task }) => task.id));
  const linked = plan.linked.filter(({ task }) => !changed.has(task.id)).length;
  const rebased = (plan.rebased ?? []).filter(({ task }) => !changed.has(task.id) && task.jira).length;
  return 2 * plan.created.length + 4 * (changed.size + linked) + 3 * rebased + 1;
}

export function applyJiraPlan(a: {
  tasks: Task[];
  activity: Activity[];
  projects: Project[];
  projectId: string;
  plan: ImportPlan;
  choices: Record<string, "ours" | "jira">;
  actorId: string;
  at: string;
  newId: () => string;
}): { tasks: Task[]; activity: Activity[]; projects: Project[]; result: { added: number; updated: number; linked: number } } {
  const { plan, choices, at } = a;
  const project = a.projects.find((p) => p.id === a.projectId);
  const projectTasks = a.tasks.filter((t) => t.projectId === a.projectId);
  const byId = new Map(projectTasks.map((task) => [task.id, task]));
  const linkedKeys = new Set(projectTasks.flatMap((task) => task.jira ? [task.jira.key] : []));
  const rebased = plan.rebased ?? [];
  const targets = [...plan.changed, ...plan.linked, ...rebased];
  if (!project || targets.some(({ task }) => {
    const current = byId.get(task.id);
    return !current || JSON.stringify(snapshotOf(current)) !== JSON.stringify(snapshotOf(task))
      || JSON.stringify(current.jira) !== JSON.stringify(task.jira);
  }) || plan.created.some(({ row }) => (row.key && linkedKeys.has(row.key)) || (row.officeId && byId.has(row.officeId)))
    || plan.linked.some(({ key }) => linkedKeys.has(key))) {
    throw new StaleJiraPlanError("Task data changed after the Jira preview");
  }
  let tasks = a.tasks;
  let activity = a.activity;
  const note = (taskId: string, key: string) => {
    activity = [...activity, { id: a.newId(), taskId, actorId: a.actorId, kind: "jira", meta: { key }, at }];
  };

  const linkedIds = new Set(plan.linked.map((l) => l.task.id));
  const agreedById = new Map(rebased.map(({ task, values }) => [task.id, values]));
  const changedIds = new Set(plan.changed.map(({ task }) => task.id));
  for (const { task, key } of plan.linked) {
    if (changedIds.has(task.id)) continue;
    tasks = patchTask(tasks, task.id, { jira: { key, syncedAt: at, base: snapshotOf(task) } });
    note(task.id, key);
  }

  for (const { task, row, changes } of plan.changed) {
    const patch: Partial<Task> = {};
    const base: JiraBase = { ...(task.jira?.base ?? snapshotOf(task)), ...agreedById.get(task.id) };
    for (const c of changes) {
      const pick = choices[`${task.id}:${c.field}`] ?? (c.conflict && !c.jiraNewer ? "ours" : "jira");
      (base as Record<Field, unknown>)[c.field] = c.to;
      if (pick === "jira") (patch as Record<string, unknown>)[c.field] = c.to;
    }
    if (patch.status) patch.doneAt = patch.status === "done" ? at : null;
    const key = row.key || task.jira?.key || "";
    tasks = patchTask(tasks, task.id, { ...patch, jira: key ? { key, syncedAt: at, base } : task.jira });
    note(task.id, key);
  }

  for (const { task, values } of rebased) {
    if (changedIds.has(task.id) || !task.jira) continue;
    tasks = patchTask(tasks, task.id, { jira: { ...task.jira, syncedAt: at, base: { ...task.jira.base, ...values } } });
  }

  const prefix = taskKeyPrefix(projectTasks);
  let n = nextTaskSequence(projectTasks.map((task) => task.key));
  for (const { row, values } of plan.created) {
    validateTaskTitle(values.title);
    assertTextLimit("taskDescription", values.description);
    const id = a.newId();
    tasks = [
      ...tasks,
      {
        id,
        key: `${prefix}-${n++}`,
        projectId: a.projectId,
        sprintId: null,
        ...values,
        contributorIds: [],
        dueDate: null,
        subtasks: [],
        links: [],
        createdAt: at,
        doneAt: values.status === "done" ? at : null,
        jira: row.key ? { key: row.key, syncedAt: at, base: values } : undefined,
      },
    ];
    note(id, row.key);
  }

  const pending = project.jira?.pending;
  const left = pending?.taskIds.filter((id) => byId.has(id) && !byId.get(id)?.jira && !linkedIds.has(id)) ?? [];
  const projects = patchProject(a.projects, a.projectId, {
    jira: { source: "Jira", statusMap: {}, memberMap: {}, ...project.jira, pending: pending && left.length ? { ...pending, taskIds: left } : null },
  });
  return { tasks, activity, projects, result: { added: plan.created.length, updated: plan.changed.length, linked: plan.linked.length } };
}
