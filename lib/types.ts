export type Role = "developer" | "supervisor";
import type { StatusOverride, WorkSchedule } from "./presence";
export type WorkStatus = "focus" | "available" | "meeting" | "away";
export type TaskStatus = "todo" | "doing" | "blocked" | "review" | "done";
export type Points = 1 | 2 | 3 | 5 | 8 | 13;
export const POINTS: Points[] = [1, 2, 3, 5, 8, 13];

export type BrandColor = "blue" | "red" | "yellow" | "green" | "ivory" | "ink";

export type AvatarPattern = "plain" | "bars" | "arc" | "grid" | "split" | "ring";
export const AVATAR_PATTERNS: AvatarPattern[] = ["plain", "bars", "arc", "grid", "split", "ring"];

export type AvatarKind = "monogram" | "blob" | "photo";

export interface Avatar {
  kind: AvatarKind;
  pattern: AvatarPattern;
  color: BrandColor;
  seed: string;
  /** What <img> shows: /api/avatar/<user>?v=<photoKey>, or a data: URL (demo mode, and photos not yet moved). */
  photo: string | null;
  /** SHA-256 of the stored photo file in the private avatars bucket. Stored in profiles.avatar instead of the image. */
  photoKey?: string | null;
}

export interface Member {
  id: string;
  name: string;
  title: string;
  avatar: Avatar;
  cover: BrandColor;
  bio: string;
  workStatus: WorkStatus;
  schedule?: WorkSchedule | null;
  override?: StatusOverride | null;
  capacity: number;
}

export type ProjectMarkKind = { type: "letter" } | { type: "emoji"; value: string } | { type: "shape"; seed: string } | { type: "image"; src: string };

export type ProjectStatus = "active" | "paused" | "buried";

export interface Project {
  id: string;
  workspaceId?: string;
  rotationRequired?: boolean;
  name: string;
  nameUnavailable?: boolean;
  color: BrandColor;
  mark: ProjectMarkKind;
  memberIds: string[];
  supervisorIds: string[];
  goal: string;
  status: ProjectStatus;
  createdAt: string;
  statusAt: string;
  buriedAt: string | null;
  gitlab?: GitlabSettings;
  jira?: JiraProjectSync;
  encrypted?: boolean;
  keyVersion?: number;
  locked?: boolean;
}

export interface GitlabSettings {
  path: string;
  autoReview: boolean;
  autoDone: boolean;
}

export interface JiraProjectSync {
  source: string;
  statusMap: Record<string, TaskStatus>;
  memberMap: Record<string, string | null>;
  pending: { at: string; taskIds: string[] } | null;
}

export type MRState = "draft" | "open" | "merged" | "closed";
export type ReviewState = "waiting" | "changes" | "approved";
export type PipelineState = "running" | "passed" | "failed";
export type DeployEnv = "staging" | "production";

export interface MergeRequest {
  iid: number;
  title: string;
  branch: string;
  url: string;
  state: MRState;
  review: ReviewState;
  reviewerIds: string[];
  authorId: string;
  notes: number;
  pipeline: PipelineState | null;
  failedJob?: string;
  env: DeployEnv | null;
  updatedAt: string;
}

export interface JiraBase {
  title: string;
  description: string;
  status: TaskStatus;
  assigneeId: string | null;
  points: Points | null;
}

export interface JiraLink {
  key: string;
  syncedAt: string;
  base: JiraBase;
}

export interface ScopeChange {
  at: string;
  taskId: string;
  delta: number;
}

export interface Sprint {
  id: string;
  projectId: string;
  number: number;
  start: string;
  end: string;
  goal: string;
  name?: string | null;
  status: "planning" | "active" | "done";
  committedPoints: number;
  capacity?: Record<string, number>;
  scopeChanges: ScopeChange[];
  closed?: { at: string; tasks: Task[]; to?: "next" | "shelf" };
}

export type SubtaskStatus = "open" | "review" | "done";

export interface Subtask {
  id: string;
  title: string;
  done: boolean;
  inReview?: boolean;
  seq?: number;
}

export interface Task {
  id: string;
  key: string;
  projectId: string;
  sprintId: string | null;
  title: string;
  description: string;
  status: TaskStatus;
  assigneeId: string | null;
  contributorIds: string[];
  points: Points | null;
  dueDate: string | null;
  rank?: number | null;
  subtasks: Subtask[];
  subtaskSequence?: number;
  links: { id: string; label: string; url: string }[];
  createdAt: string;
  doneAt: string | null;
  mrs?: MergeRequest[];
  jira?: JiraLink;
}

export interface Comment {
  id: string;
  taskId: string;
  authorId: string;
  body: string;
  createdAt: string;
}

export type ActivityKind =
  | "status"
  | "assign"
  | "take"
  | "points"
  | "sprint"
  | "comment"
  | "nudge"
  | "nudge-reply"
  | "nudge-preset-reply"
  | "created"
  | "mr_opened"
  | "review_requested"
  | "mr_comment"
  | "pipeline_failed"
  | "pipeline_fixed"
  | "mr_approved"
  | "mr_merged"
  | "deployed"
  | "jira";

export interface ActivityMeta {
  status?: TaskStatus;
  toId?: string | null;
  points?: number | null;
  sprintNumber?: number | null;
  reply?: string;
  iid?: number;
  job?: string;
  env?: DeployEnv;
  auto?: TaskStatus;
  trigger?: string;
  source?: string;
  key?: string;
}

export interface Activity {
  id: string;
  taskId: string;
  actorId: string;
  kind: ActivityKind;
  meta: ActivityMeta;
  at: string;
}

export interface Nudge {
  id: string;
  taskId: string;
  fromId: string;
  toId: string;
  message: string;
  messageFormat?: "preset";
  reply: string | null;
  replyFormat?: "preset";
  at: string;
  read: boolean;
}

export type MeetingKind = "planning" | "review" | "standup" | "other";

export interface Meeting {
  id: string;
  title: string;
  kind: MeetingKind;
  start: string;
  end: string;
  participantIds: string[];
  mode: "room" | "online";
  room: string;
  link: string;
  projectId: string | null;
  description: string;
  createdBy?: string | null;
  cancelled?: boolean;
  responses?: Record<string, "accepted" | "tentative" | "declined">;
}

export interface PokerSession {
  taskId: string;
  votes: Record<string, Points>;
  revealed: boolean;
}
