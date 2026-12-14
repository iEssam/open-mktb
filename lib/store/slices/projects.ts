import { createProjectKey } from "../../crypto/projectKeys";
import { keyring } from "../../crypto/runtime";
import { now, uid } from "../../domain/ids";
import { assertTextLimit } from "../../inputLimits";
import { newProject, patchProject, withMemberToggled, withRole } from "../../domain/projects";
import { firstSprint } from "../../domain/sprints";
import { saveOwnProfile } from "../../data/profile";
import { profileSaves } from "../../data/profileSaves";
import { useUI } from "../../ui";

let profileQueue: Promise<unknown> = Promise.resolve();
import { DEMO_MODE } from "../../mode";
import { canManageProject as canManage } from "../helpers";
import type { ProjectsSlice, SliceCreator } from "../types";

export const createProjectsSlice: SliceCreator<ProjectsSlice> = (set, get) => ({
  updateMember: (id, patch) => {
    const previous = get().members.find((member) => member.id === id);
    if (!previous) return;
    assertTextLimit("profileName", patch.name, previous.name);
    assertTextLimit("profileTitle", patch.title, previous.title);
    assertTextLimit("profileBio", patch.bio, previous.bio);
    if (patch.name === previous.name || patch.title === previous.title || patch.bio === previous.bio) {
      patch = { ...patch };
      if (patch.name === previous.name) delete patch.name;
      if (patch.title === previous.title) delete patch.title;
      if (patch.bio === previous.bio) delete patch.bio;
    }
    set((s) => ({ members: s.members.map((m) => (m.id === id ? { ...m, ...patch } : m)) }));
    if (!DEMO_MODE && id === get().currentUserId) {
      const token = profileSaves.begin(patch);
      profileQueue = profileQueue.then(() => saveOwnProfile(patch)).then(
        () => profileSaves.settle(token),
        () => {
          profileSaves.fail(token);
          useUI.getState().sayKey("profileSaveFailed");
          if (typeof window !== "undefined") window.dispatchEvent(new Event("office:refresh-data"));
        },
      );
    }
  },

  createProject: ({ name, goal, color, mark, members, encrypted }) => {
    const s = get();
    const id = uid();
    const secret = !!encrypted && !DEMO_MODE;
    const project = newProject({ id, name, goal, color, mark, members, creatorId: s.currentUserId ?? "", at: now(), encrypted: secret });
    if (secret) createProjectKey(keyring, id);
    set({
      projects: [...s.projects, project],
      sprints: [...s.sprints, firstSprint({ id: uid(), projectId: id, start: new Date() })],
    });
    return id;
  },

  updateProject: (id, patch) => set((s) => (canManage(s, id) ? { projects: patchProject(s.projects, id, patch) } : {})),

  setProjectStatus: (id, status) =>
    set((s) => {
      if (!canManage(s, id)) return {};
      return { projects: patchProject(s.projects, id, { status, statusAt: now(), buriedAt: status === "buried" ? now() : null }) };
    }),

  toggleProjectMember: (projectId, memberId) =>
    set((s) => {
      if (!canManage(s, projectId) || memberId === s.currentUserId) return {};
      return { projects: s.projects.map((p) => (p.id === projectId ? withMemberToggled(p, memberId) : p)) };
    }),

  setProjectRole: (projectId, memberId, role) =>
    set((s) => {
      if (!canManage(s, projectId)) return {};
      return { projects: s.projects.map((p) => (p.id === projectId ? withRole(p, memberId, role) : p)) };
    }),
});
