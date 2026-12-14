import { now, uid } from "../../domain/ids";
import { applyJiraPlan, JIRA_IMPORT_MAX_OPERATIONS, jiraImportOperations } from "../../domain/jira";
import { patchProject } from "../../domain/projects";
import { applyGitlab } from "../../integrations/gitlab";
import { canManage } from "../helpers";
import type { IntegrationsSlice, SliceCreator } from "../types";

const emptyJira = { source: "Jira", statusMap: {}, memberMap: {}, pending: null };

export const createIntegrationsSlice: SliceCreator<IntegrationsSlice> = (set, get) => ({
  saveJiraMaps: (projectId, statusMap, memberMap) =>
    set((s) => {
      const p = s.projects.find((x) => x.id === projectId);
      if (!p) return {};
      const prev = p.jira ?? emptyJira;
      return { projects: patchProject(s.projects, projectId, { jira: { ...prev, statusMap: { ...prev.statusMap, ...statusMap }, memberMap: { ...prev.memberMap, ...memberMap } } }) };
    }),

  applyJiraImport: (projectId, plan, choices) => {
    if (plan.duplicates.length) throw new Error("Resolve duplicate Jira rows before importing.");
    if (plan.longTitles.length) throw new Error("Shorten the Jira task titles before importing.");
    if (plan.longDescriptions.length) throw new Error("Shorten the Jira task descriptions before importing.");
    if (jiraImportOperations(plan) > JIRA_IMPORT_MAX_OPERATIONS) throw new Error("Split the Jira file into smaller imports.");
    const s = get();
    const next = applyJiraPlan({ tasks: s.tasks, activity: s.activity, projects: s.projects, projectId, plan, choices, actorId: s.currentUserId ?? "", at: now(), newId: uid });
    set({ tasks: next.tasks, activity: next.activity, projects: next.projects });
    return next.result;
  },

  markJiraExported: (projectId, taskIds) =>
    set((s) => {
      const p = s.projects.find((x) => x.id === projectId);
      if (!p) return {};
      const prev = p.jira ?? emptyJira;
      const unlinked = new Set(s.tasks.filter((task) => task.projectId === projectId && !task.jira).map((task) => task.id));
      const waiting = [...new Set([...(prev.pending?.taskIds ?? []), ...taskIds])].filter((id) => unlinked.has(id));
      return { projects: patchProject(s.projects, projectId, { jira: { ...prev, pending: waiting.length ? { at: prev.pending?.at ?? now(), taskIds: waiting } : null } }) };
    }),

  setGitlab: (projectId, settings) => set((s) => (canManage(s, projectId) ? { projects: patchProject(s.projects, projectId, { gitlab: settings }) } : {})),

  gitlabEvent: (e) => {
    const s = get();
    const res = applyGitlab(s, e);
    if (!res) return null;
    set({ tasks: res.tasks, activity: [...s.activity, ...res.activity] });
    return res.autoStatus;
  },
});
