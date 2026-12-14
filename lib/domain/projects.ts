import type { BrandColor, Project, ProjectMarkKind, Role } from "../types";
import { assertTextLimit, exceedsTextLimit, INPUT_LIMITS } from "../inputLimits";

export const PROJECT_GOAL_MAX_LENGTH = INPUT_LIMITS.projectDescription;

export function isProjectGoalAllowed(goal: string, previous?: string) {
  return !exceedsTextLimit("projectDescription", goal, previous);
}

export const patchProject = (projects: Project[], id: string, patch: Partial<Project>) => projects.map((p) => {
  if (p.id !== id) return p;
  assertTextLimit("projectName", patch.name, p.name);
  assertTextLimit("projectDescription", patch.goal, p.goal);
  return { ...p, ...patch };
});

export function newProject(a: { id: string; name: string; goal: string; color: BrandColor; mark: ProjectMarkKind; members: Record<string, Role>; creatorId: string; at: string; encrypted?: boolean }): Project {
  assertTextLimit("projectName", a.name);
  assertTextLimit("projectDescription", a.goal);
  const roles: Record<string, Role> = { ...a.members, [a.creatorId]: "supervisor" };
  const memberIds = Object.keys(roles);
  return {
    id: a.id,
    name: a.name,
    goal: a.goal,
    color: a.color,
    mark: a.mark,
    memberIds,
    supervisorIds: memberIds.filter((m) => roles[m] === "supervisor"),
    status: "active",
    createdAt: a.at,
    statusAt: a.at,
    buriedAt: null,
    ...(a.encrypted ? { encrypted: true, keyVersion: 1 } : {}),
  };
}

export function withMemberToggled(p: Project, memberId: string): Project {
  const has = p.memberIds.includes(memberId);
  return {
    ...p,
    memberIds: has ? p.memberIds.filter((x) => x !== memberId) : [...p.memberIds, memberId],
    supervisorIds: p.supervisorIds.filter((x) => x !== memberId),
  };
}

export function withRole(p: Project, memberId: string, role: Role): Project {
  const others = p.supervisorIds.filter((x) => x !== memberId);
  if (role === "developer" && others.length === 0) return p;
  return { ...p, supervisorIds: role === "supervisor" ? [...others, memberId] : others };
}
