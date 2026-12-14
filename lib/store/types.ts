import type { StateCreator } from "zustand";
import type { Theme } from "../design/theme";
import type { GitlabEvent } from "../integrations/gitlab";
import type { ImportPlan } from "../integrations/jira";
import type {
  Activity,
  BrandColor,
  Comment,
  GitlabSettings,
  Meeting,
  Member,
  Nudge,
  Points,
  SubtaskStatus,
  PokerSession,
  Project,
  ProjectMarkKind,
  ProjectStatus,
  Role,
  Sprint,
  Task,
  TaskStatus,
} from "../types";

export interface Data {
  demoLocale?: "ar" | "en";
  members: Member[];
  projects: Project[];
  sprints: Sprint[];
  tasks: Task[];
  comments: Comment[];
  activity: Activity[];
  nudges: Nudge[];
  meetings: Meeting[];
  lastSeen: Record<string, string>;
}

export interface SessionSlice {
  currentUserId: string | null;
  sinceForCurrent: string | null;
  theme: Theme;
  isAdmin: boolean;
  signIn: (id: string) => void;
  attachAccount: (id: string, members: Member[], isAdmin: boolean) => void;
  signOut: () => void;
  setTheme: (theme: Theme) => void;
  resetDemo: () => void;
}

export interface TasksSlice {
  setStatus: (taskId: string, status: TaskStatus) => void;
  assign: (taskId: string, memberId: string | null) => void;
  take: (taskId: string) => void;
  setPoints: (taskId: string, points: Points | null) => void;
  updateTask: (taskId: string, patch: Partial<Pick<Task, "title" | "description" | "dueDate">>) => void;
  addTask: (projectId: string, title: string, sprintId: string | null, opts?: { atTop?: boolean }) => string;
  moveOnBoard: (taskId: string, status: TaskStatus, ranks: Record<string, number>) => void;
  setRanks: (projectId: string, ranks: Record<string, number>) => void;
  deleteTask: (taskId: string) => boolean;
  toggleSubtask: (taskId: string, subtaskId: string) => void;
  setSubtaskStatus: (taskId: string, subtaskId: string, status: SubtaskStatus) => void;
  addSubtask: (taskId: string, title: string) => void;
  renameSubtask: (taskId: string, subtaskId: string, title: string) => void;
  removeSubtask: (taskId: string, subtaskId: string) => void;
  addLink: (taskId: string, label: string, url: string) => void;
  addComment: (taskId: string, body: string) => void;
}

export interface ProjectsSlice {
  updateMember: (id: string, patch: Partial<Omit<Member, "id">>) => void;
  createProject: (p: { name: string; goal: string; color: BrandColor; mark: ProjectMarkKind; members: Record<string, Role>; encrypted?: boolean }) => string;
  updateProject: (id: string, patch: Partial<Pick<Project, "name" | "goal" | "color" | "mark">>) => void;
  setProjectStatus: (id: string, status: ProjectStatus) => void;
  toggleProjectMember: (projectId: string, memberId: string) => void;
  setProjectRole: (projectId: string, memberId: string, role: Role) => void;
}

export interface SprintsSlice {
  poker: PokerSession | null;
  moveToSprint: (taskId: string, sprintId: string | null) => void;
  placeTask: (taskId: string, sprintId: string | null, ranks: Record<string, number>) => void;
  startSprint: (sprintId: string, goal: string) => boolean;
  endSprint: (sprintId: string) => void;
  setSprintGoal: (sprintId: string, goal: string) => void;
  setSprintName: (sprintId: string, name: string | null) => void;
  setSprintDates: (sprintId: string, start: string, end: string) => void;
  setSprintCapacity: (sprintId: string, memberId: string, value: number | null) => void;

  openPoker: (taskId: string) => void;
  vote: (points: Points) => void;
  simulateVote: (memberId: string, points: Points) => void;
  restartPoker: () => void;
  revealPoker: () => void;
  closePoker: (accept: Points | null) => void;
}

export interface MeetingsSlice {
  addMeeting: (m: Omit<Meeting, "id">) => void;
  updateMeeting: (id: string, patch: Partial<Omit<Meeting, "id" | "createdBy">>) => void;
}

export interface NotificationsSlice {
  canNudge: (taskId: string, toId: string) => boolean;
  sendNudge: (taskId: string, toId: string, message: string, format?: "preset") => boolean;
  replyNudge: (nudgeId: string, reply: string, format?: "preset") => void;
  markNudgesRead: () => void;
}

export interface IntegrationsSlice {
  saveJiraMaps: (projectId: string, statusMap: Record<string, TaskStatus>, memberMap: Record<string, string | null>) => void;
  applyJiraImport: (projectId: string, plan: ImportPlan, choices: Record<string, "ours" | "jira">) => { added: number; updated: number; linked: number };
  markJiraExported: (projectId: string, taskIds: string[]) => void;
  setGitlab: (projectId: string, settings: GitlabSettings) => void;
  gitlabEvent: (e: GitlabEvent) => TaskStatus | null;
}

export type State = Data & SessionSlice & TasksSlice & ProjectsSlice & SprintsSlice & MeetingsSlice & NotificationsSlice & IntegrationsSlice;

export type SliceCreator<T> = StateCreator<State, [["zustand/persist", unknown]], [], T>;
