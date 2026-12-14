import { now, uid } from "../../domain/ids";
import { assertTextLimit } from "../../inputLimits";
import { newTask, patchTask, setSubtaskStatus } from "../../domain/tasks";
import { DEMO_MODE } from "../../mode";
import { rankAtStart } from "../../domain/rank";
import { nextSubtaskSeq } from "../../integrations/gitlab";
import { isSupervisorOf } from "../../roles";
import { canManage, log } from "../helpers";
import type { SliceCreator, TasksSlice } from "../types";

export const createTasksSlice: SliceCreator<TasksSlice> = (set, get) => ({
  setStatus: (taskId, status) =>
    set((s) => {
      const task = s.tasks.find((t) => t.id === taskId);
      if (!task || task.status === status) return s;
      return {
        tasks: patchTask(s.tasks, taskId, { status, doneAt: status === "done" ? now() : null }),
        activity: log(s, taskId, "status", { status }),
      };
    }),

  assign: (taskId, memberId) =>
    set((s) => ({
      tasks: patchTask(s.tasks, taskId, { assigneeId: memberId }),
      activity: log(s, taskId, "assign", { toId: memberId }),
    })),

  take: (taskId) =>
    set((s) => ({
      tasks: patchTask(s.tasks, taskId, { assigneeId: s.currentUserId }),
      activity: log(s, taskId, "take"),
    })),

  setPoints: (taskId, points) =>
    set((s) => {
      const task = s.tasks.find((t) => t.id === taskId);
      if (!task || task.points === points) return s;
      const delta = (points ?? 0) - (task.points ?? 0);
      return {
        tasks: patchTask(s.tasks, taskId, { points }),
        activity: log(s, taskId, "points", { points }),
        ...(DEMO_MODE && task.sprintId && delta ? {
          sprints: s.sprints.map((sp) => sp.id === task.sprintId && sp.status === "active"
            ? { ...sp, scopeChanges: [...sp.scopeChanges, { at: now(), taskId, delta }] }
            : sp),
        } : {}),
      };
    }),

  updateTask: (taskId, patch) => set((s) => ({ tasks: patchTask(s.tasks, taskId, patch) })),

  addTask: (projectId, title, sprintId, opts) => {
    const s = get();
    const id = uid();
    const projectTasks = s.tasks.filter((t) => t.projectId === projectId);
    const created = newTask({ id, projectId, sprintId, title, projectTasks, at: now() });
    const task = opts?.atTop ? { ...created, rank: rankAtStart(projectTasks.filter((t) => t.sprintId === sprintId)) } : created;
    set({ tasks: [...s.tasks, task], activity: log(s, id, "created") });
    return id;
  },

  moveOnBoard: (taskId, status, ranks) =>
    set((s) => {
      const task = s.tasks.find((t) => t.id === taskId);
      const project = task && s.projects.find((p) => p.id === task.projectId);
      if (!task || !project || !s.currentUserId) return {};
      const manager = canManage(s, task.projectId);
      const member = project.memberIds.includes(s.currentUserId);
      const ordering = manager || (member && task.sprintId !== null) ? ranks : {};
      const ids = new Set(Object.keys(ordering));
      const moving = task.status !== status;
      if (!moving && !ids.size) return {};
      const at = now();
      const tasks = s.tasks.map((t) => {
        const rank = ids.has(t.id) && t.projectId === task.projectId && t.sprintId === task.sprintId ? ordering[t.id] : t.rank;
        const st = t.id === taskId ? status : t.status;
        if (rank === t.rank && st === t.status) return t;
        return { ...t, rank, status: st, ...(t.id === taskId && moving ? { doneAt: status === "done" ? at : null } : {}) };
      });
      return moving ? { tasks, activity: log(s, taskId, "status", { status }) } : { tasks };
    }),

  setRanks: (projectId, ranks) =>
    set((s) => {
      if (!canManage(s, projectId)) return {};
      const ids = new Set(Object.keys(ranks));
      if (!ids.size) return {};
      return { tasks: s.tasks.map((t) => (ids.has(t.id) && t.projectId === projectId && t.rank !== ranks[t.id] ? { ...t, rank: ranks[t.id] } : t)) };
    }),

  deleteTask: (taskId) => {
    const s = get();
    const task = s.tasks.find((t) => t.id === taskId);
    const project = task && s.projects.find((p) => p.id === task.projectId);
    if (!task || !project || !s.currentUserId || !isSupervisorOf(project, s.currentUserId)) return false;
    set({
      tasks: s.tasks.filter((t) => t.id !== taskId),
      comments: s.comments.filter((c) => c.taskId !== taskId),
      activity: s.activity.filter((a) => a.taskId !== taskId),
      nudges: s.nudges.filter((n) => n.taskId !== taskId),
    });
    return true;
  },

  toggleSubtask: (taskId, subtaskId) => {
    const subtask = get().tasks.find(t => t.id === taskId)?.subtasks.find(s => s.id === subtaskId);
    if (subtask) get().setSubtaskStatus(taskId, subtaskId, subtask.done ? "open" : "done");
  },
  setSubtaskStatus: (taskId, subtaskId, status) => set(s => ({
    tasks: s.tasks.map(t => t.id === taskId ? setSubtaskStatus(t, subtaskId, status) : t),
  })),

  addSubtask: (taskId, title) =>
    set(s => ({ tasks: s.tasks.map(t => {
      if (t.id !== taskId) return t;
      assertTextLimit("subtaskTitle", title);
      const seq = Math.max(nextSubtaskSeq(t.subtasks), (t.subtaskSequence ?? 0) + 1);
      return { ...t, subtaskSequence: seq, subtasks: [...t.subtasks, { id: uid(), title, done: false, seq }] };
    }) })),

  renameSubtask: (taskId, subtaskId, title) => {
    const name = title.trim();
    if (!name) return;
    set(s => ({
      tasks: s.tasks.map(t => t.id === taskId ? {
        ...t,
        subtasks: t.subtasks.map(subtask => {
          if (subtask.id !== subtaskId || subtask.title === title || subtask.title === name) return subtask;
          assertTextLimit("subtaskTitle", name, subtask.title);
          return { ...subtask, title: name };
        }),
      } : t),
    }));
  },

  removeSubtask: (taskId, subtaskId) =>
    set((s) => ({ tasks: s.tasks.map((t) => (t.id === taskId ? { ...t, subtasks: t.subtasks.filter((st) => st.id !== subtaskId) } : t)) })),

  addLink: (taskId, label, url) => set((s) => ({ tasks: s.tasks.map((t) => (t.id === taskId ? { ...t, links: [...t.links, { id: uid(), label, url }] } : t)) })),

  addComment: (taskId, body) =>
    set((s) => {
      assertTextLimit("comment", body);
      return { comments: [...s.comments, { id: uid(), taskId, authorId: s.currentUserId ?? "", body, createdAt: now() }] };
    }),
});
