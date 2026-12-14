import { DEMO_MODE } from "../../mode";
import { now, uid } from "../../domain/ids";
import { assertTextLimit } from "../../inputLimits";
import { cleanSprintName, planSprintEnd, planSprintStart, recordScopeChange, withCapacity } from "../../domain/sprints";
import { patchTask } from "../../domain/tasks";
import { canManageProject, log } from "../helpers";
import type { SliceCreator, SprintsSlice } from "../types";

export const createSprintsSlice: SliceCreator<SprintsSlice> = (set, get) => ({
  poker: null,

  moveToSprint: (taskId, sprintId) =>
    set((s) => {
      const task = s.tasks.find((t) => t.id === taskId);
      if (!task || task.sprintId === sprintId) return {};
      const target = s.sprints.find((sp) => sp.id === sprintId);
      return {
        sprints: recordScopeChange(s.sprints, task, sprintId, now()),
        tasks: patchTask(s.tasks, taskId, { sprintId }),
        activity: log(s, taskId, "sprint", { sprintNumber: target?.number ?? null }),
      };
    }),

  placeTask: (taskId, sprintId, ranks) =>
    set((s) => {
      const task = s.tasks.find((t) => t.id === taskId);
      if (!task) return {};
      const moving = task.sprintId !== sprintId;
      const ordering = canManageProject(s, task.projectId) ? ranks : {};
      if (!moving && !Object.keys(ordering).length) return {};
      const ids = new Set(Object.keys(ordering));
      const tasks = s.tasks.map((t) => {
        if (t.projectId !== task.projectId) return t;
        const rank = ids.has(t.id) ? ordering[t.id] : t.rank;
        const sprint = t.id === taskId ? sprintId : t.sprintId;
        return rank === t.rank && sprint === t.sprintId ? t : { ...t, rank, sprintId: sprint };
      });
      if (!moving) return { tasks };
      const target = s.sprints.find((sp) => sp.id === sprintId);
      return {
        sprints: recordScopeChange(s.sprints, task, sprintId, now()),
        tasks,
        activity: log(s, taskId, "sprint", { sprintNumber: target?.number ?? null }),
      };
    }),

  startSprint: (sprintId, goal) => {
    const s = get();
    const sprint = s.sprints.find((sp) => sp.id === sprintId);
    if (!sprint || !canManageProject(s, sprint.projectId)) return false;
    const next = planSprintStart({ sprints: s.sprints, tasks: s.tasks, sprintId, goal, at: now(), nextId: uid() });
    if (!next) return false;
    set(next);
    return true;
  },

  endSprint: (sprintId) =>
    set((s) => {
      const sp = s.sprints.find((x) => x.id === sprintId);
      if (!sp || !canManageProject(s, sp.projectId)) return {};
      return planSprintEnd({ sprints: s.sprints, tasks: s.tasks, sprintId, at: now(), nextId: uid() }) ?? {};
    }),

  setSprintGoal: (sprintId, goal) => set((s) => {
    const sprint = s.sprints.find((sp) => sp.id === sprintId);
    if (!sprint || sprint.goal === goal || sprint.status === "done" || !canManageProject(s, sprint.projectId)) return s;
    assertTextLimit("sprintGoal", goal, sprint.goal);
    return { sprints: s.sprints.map((sp) => sp.id === sprintId ? { ...sp, goal } : sp) };
  }),

  setSprintName: (sprintId, name) =>
    set((s) => {
      const sp = s.sprints.find((x) => x.id === sprintId);
      if (!sp || sp.status === "done" || !canManageProject(s, sp.projectId)) return {};
      if ((sp.name ?? null) === name) return {};
      assertTextLimit("sprintName", name, sp.name);
      const next = cleanSprintName(name);
      if ((sp.name ?? null) === next) return {};
      return { sprints: s.sprints.map((x) => (x.id === sprintId ? { ...x, name: next } : x)) };
    }),

  setSprintDates: (sprintId, start, end) =>
    set((s) => {
      const sp = s.sprints.find((x) => x.id === sprintId);
      if (!sp || sp.status !== "planning" || !canManageProject(s, sp.projectId) || end < start) return {};
      return { sprints: s.sprints.map((x) => (x.id === sprintId ? { ...x, start, end } : x)) };
    }),

  setSprintCapacity: (sprintId, memberId, value) =>
    set((s) => {
      const sp = s.sprints.find((x) => x.id === sprintId);
      if (!sp || sp.status !== "planning") return {};
      if (memberId !== s.currentUserId && !canManageProject(s, sp.projectId)) return {};
      return { sprints: s.sprints.map((x) => (x.id === sprintId ? withCapacity(x, memberId, value) : x)) };
    }),

  openPoker: (taskId) => set({ poker: { taskId, votes: {}, revealed: false } }),

  vote: (points) =>
    set((s) => {
      if (!DEMO_MODE || !s.poker || !s.currentUserId) return {};
      const task = s.tasks.find((t) => t.id === s.poker!.taskId), project = task && s.projects.find((p) => p.id === task.projectId);
      if (!project || project.supervisorIds.includes(s.currentUserId) || !project.memberIds.includes(s.currentUserId)) return {};
      return { poker: { ...s.poker, votes: { ...s.poker.votes, [s.currentUserId]: points } } };
    }),

  simulateVote: (memberId, points) => set((s) => (DEMO_MODE && s.poker && !s.poker.revealed ? { poker: { ...s.poker, votes: { ...s.poker.votes, [memberId]: points } } } : {})),

  restartPoker: () => set((s) => (s.poker ? { poker: { ...s.poker, votes: {}, revealed: false } } : {})),

  revealPoker: () => set((s) => (s.poker ? { poker: { ...s.poker, revealed: true } } : {})),

  closePoker: (accept) => {
    const p = get().poker;
    if (DEMO_MODE && p && accept) get().setPoints(p.taskId, accept);
    set({ poker: null });
  },
});
