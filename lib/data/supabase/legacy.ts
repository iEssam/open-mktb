import { isUuid, uid } from "../../domain/ids";
import { assertTextLimit } from "../../inputLimits";
import type { Sprint, Task } from "../../types";
import type { SyncedData } from "./mappers";

export function validateLegacyImport(data: SyncedData) {
  for (const project of data.projects) {
    assertTextLimit("projectName", project.name);
    assertTextLimit("projectDescription", project.goal);
  }
  for (const sprint of data.sprints) {
    assertTextLimit("sprintName", sprint.name);
    assertTextLimit("sprintGoal", sprint.goal);
  }
  for (const task of data.tasks) {
    assertTextLimit("taskTitle", task.title);
    assertTextLimit("taskDescription", task.description);
    for (const subtask of task.subtasks) assertTextLimit("subtaskTitle", subtask.title);
  }
  for (const { body } of data.comments) assertTextLimit("comment", body);
  for (const meeting of data.meetings) {
    assertTextLimit("meetingTitle", meeting.title);
    assertTextLimit("meetingDescription", meeting.description);
    assertTextLimit("meetingLink", meeting.link);
  }
}

export function remapLegacyIds(data: SyncedData, newId: () => string = uid): SyncedData {
  const ids = new Map<string, string>();
  const map = (id: string): string => {
    if (isUuid(id)) return id;
    if (!ids.has(id)) ids.set(id, newId());
    return ids.get(id)!;
  };
  const maybe = (id: string | null): string | null => (id === null ? null : map(id));

  const task = (t: Task): Task => ({
    ...t,
    id: map(t.id),
    projectId: map(t.projectId),
    sprintId: maybe(t.sprintId),
    links: (t.links ?? []).map((link) => ({ ...link, id: link.id ? map(link.id) : newId() })),
    subtasks: t.subtasks.map((s) => ({ ...s, id: map(s.id) })),
  });
  const sprint = (s: Sprint): Sprint => ({
    ...s,
    id: map(s.id),
    projectId: map(s.projectId),
    scopeChanges: s.scopeChanges.map((c) => ({ ...c, taskId: map(c.taskId) })),
    ...(s.closed ? { closed: { ...s.closed, tasks: s.closed.tasks.map(task) } } : {}),
  });

  return {
    projects: data.projects.map((p) => ({
      ...p,
      id: map(p.id),
      ...(p.jira ? { jira: { ...p.jira, pending: p.jira.pending ? { ...p.jira.pending, taskIds: p.jira.pending.taskIds.map(map) } : null } } : {}),
    })),
    sprints: data.sprints.map(sprint),
    tasks: data.tasks.map(task),
    comments: data.comments.map((c) => ({ ...c, id: map(c.id), taskId: map(c.taskId) })),
    activity: data.activity.map((a) => ({ ...a, id: map(a.id), taskId: map(a.taskId) })),
    nudges: data.nudges.map((n) => ({ ...n, id: map(n.id), taskId: map(n.taskId) })),
    meetings: data.meetings.map((m) => ({ ...m, id: map(m.id), projectId: maybe(m.projectId) })),
  };
}
