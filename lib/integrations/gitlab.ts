import type { Activity, ActivityKind, ActivityMeta, DeployEnv, MergeRequest, PipelineState, Project, Task, TaskStatus } from "../types";

type GitlabPayload =
  | { type: "mr_opened"; iid: number; branch: string; title: string; description?: string; authorId: string; reviewerIds: string[]; draft?: boolean }
  | { type: "review"; iid: number; state: "changes" | "approved"; byId: string; notes?: number }
  | { type: "pipeline"; iid: number; state: PipelineState; job?: string }
  | { type: "merged"; iid: number; byId: string }
  | { type: "deployed"; iid: number; env: DeployEnv };

export type GitlabEvent = GitlabPayload & { projectId: string };

export const GITLAB_ACTOR = "gitlab";

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function matchTaskKeys(text: string, tasks: Task[]): Task[] {
  return tasks.filter((t) => new RegExp(`(^|[^A-Za-z0-9])${escape(t.key)}(?![0-9])`, "i").test(text));
}


export function branchName(task: Pick<Task, "key">): string {
  return task.key.trim().toLowerCase();
}

export function subtaskBranchName(task: Pick<Task, "key">, subtask: { seq?: number }, index: number): string {
  return `${branchName(task)}-${subtask.seq ?? index + 1}`;
}

export function nextSubtaskSeq(subtasks: readonly { seq?: number }[]): number {
  return subtasks.reduce((max, s, i) => Math.max(max, s.seq ?? i + 1), 0) + 1;
}


export type CodeStage = "branch" | "review" | "merge" | "deploy";
export type Tone = "neutral" | "good" | "warn" | "bad";

export function codeStage(mr: MergeRequest): { stage: CodeStage; tone: Tone } {
  if (mr.state === "closed") return { stage: "review", tone: "neutral" };
  if (mr.pipeline === "failed") return { stage: mr.state === "merged" ? "merge" : "review", tone: "bad" };
  if (mr.state === "merged") return { stage: mr.env ? "deploy" : "merge", tone: "good" };
  if (mr.state === "draft") return { stage: "branch", tone: "neutral" };
  if (mr.review === "changes") return { stage: "review", tone: "warn" };
  if (mr.review === "approved") return { stage: "merge", tone: mr.pipeline === "passed" ? "good" : "neutral" };
  return { stage: "review", tone: "neutral" };
}

export function codeAttention(task: Task): Tone | null {
  const live = (task.mrs ?? []).filter((m) => m.state !== "closed");
  if (live.some((m) => m.pipeline === "failed")) return "bad";
  if (live.some((m) => m.state !== "merged" && m.review === "changes")) return "warn";
  return null;
}


interface Snapshot {
  tasks: Task[];
  projects: Project[];
}

const settingsOf = (p: Project | undefined) => p?.gitlab ?? { path: "", autoReview: true, autoDone: true };
const uid = () => Math.random().toString(36).slice(2, 10);

export function applyGitlab(s: Snapshot, e: GitlabEvent): { tasks: Task[]; activity: Activity[]; autoStatus: TaskStatus | null } | null {
  if (!s.projects.some((p) => p.id === e.projectId)) return null;
  const projectTasks = s.tasks.filter((t) => t.projectId === e.projectId);
  const at = new Date().toISOString();
  const activity: Activity[] = [];
  const add = (taskId: string, actorId: string, kind: ActivityKind, meta: ActivityMeta) =>
    activity.push({ id: uid(), taskId, actorId, kind, meta, at });
  let autoStatus: TaskStatus | null = null;

  if (e.type === "mr_opened") {
    const hits = matchTaskKeys(`${e.branch} ${e.title} ${e.description ?? ""}`, projectTasks);
    if (!hits.length) return null;
    const ids = new Set(hits.map((t) => t.id));
    const tasks = s.tasks.map((t) => {
      if (!ids.has(t.id)) return t;
      const project = s.projects.find((p) => p.id === t.projectId);
      const mr: MergeRequest = {
        iid: e.iid,
        title: e.title,
        branch: e.branch,
        url: `https://gitlab.local/${settingsOf(project).path || "team/repo"}/-/merge_requests/${e.iid}`,
        state: e.draft ? "draft" : "open",
        review: "waiting",
        reviewerIds: e.reviewerIds,
        authorId: e.authorId,
        notes: 0,
        pipeline: "running",
        env: null,
        updatedAt: at,
      };
      const auto = !e.draft && settingsOf(project).autoReview && (t.status === "todo" || t.status === "doing") ? "review" : undefined;
      if (auto) autoStatus = auto;
      add(t.id, e.authorId, "mr_opened", { iid: e.iid, auto });
      for (const r of e.reviewerIds) add(t.id, e.authorId, "review_requested", { iid: e.iid, toId: r });
      return { ...t, status: auto ?? t.status, mrs: [...(t.mrs ?? []).filter((m) => m.iid !== e.iid), mr] };
    });
    return { tasks, activity, autoStatus };
  }

  const owner = projectTasks.filter((t) => t.mrs?.some((m) => m.iid === e.iid));
  if (!owner.length) return null;
  const tasks = s.tasks.map((t) => {
    if (t.projectId !== e.projectId) return t;
    const mr = t.mrs?.find((m) => m.iid === e.iid);
    if (!mr) return t;
    const project = s.projects.find((p) => p.id === t.projectId);
    let next: MergeRequest = { ...mr, updatedAt: at };
    let status = t.status;
    let doneAt = t.doneAt;
    switch (e.type) {
      case "review":
        next = { ...next, review: e.state, notes: e.state === "changes" ? (e.notes ?? 1) : 0 };
        add(t.id, e.byId, e.state === "changes" ? "mr_comment" : "mr_approved", { iid: e.iid, toId: mr.authorId });
        break;
      case "pipeline":
        next = { ...next, pipeline: e.state, failedJob: e.state === "failed" ? e.job : undefined };
        if (e.state === "failed") add(t.id, GITLAB_ACTOR, "pipeline_failed", { iid: e.iid, job: e.job, toId: mr.authorId });
        else if (e.state === "passed" && mr.pipeline === "failed") add(t.id, GITLAB_ACTOR, "pipeline_fixed", { iid: e.iid, toId: mr.authorId });
        break;
      case "merged": {
        next = { ...next, state: "merged" };
        const auto = settingsOf(project).autoDone && t.status !== "done" ? "done" : undefined;
        if (auto) {
          status = "done";
          doneAt = at;
          autoStatus = "done";
        }
        add(t.id, e.byId, "mr_merged", { iid: e.iid, auto, toId: mr.authorId });
        break;
      }
      case "deployed":
        next = { ...next, env: e.env };
        add(t.id, GITLAB_ACTOR, "deployed", { iid: e.iid, env: e.env, toId: mr.authorId });
        break;
    }
    return { ...t, status, doneAt, mrs: t.mrs!.map((m) => (m.iid === e.iid ? next : m)) };
  });
  return { tasks, activity, autoStatus };
}


const JOBS = ["test:unit", "lint", "build", "test:e2e"];

export function nextEvent(task: Task, reviewers: string[], nextIid: number): GitlabEvent | null {
  const event = nextPayload(task, reviewers, nextIid);
  return event ? { ...event, projectId: task.projectId } : null;
}

function nextPayload(task: Task, reviewers: string[], nextIid: number): GitlabPayload | null {
  const mr = task.mrs?.filter((m) => m.state !== "closed").at(-1);
  const author = task.assigneeId ?? reviewers[0];
  if (!mr) {
    if (!author) return null;
    return {
      type: "mr_opened",
      iid: nextIid,
      branch: branchName(task),
      title: `${task.key}: ${task.title}`,
      authorId: author,
      reviewerIds: reviewers.filter((r) => r !== author).slice(0, 1),
    };
  }
  if (mr.state === "merged") {
    if (mr.pipeline === "failed") return { type: "pipeline", iid: mr.iid, state: "passed" };
    if (!mr.env) return { type: "deployed", iid: mr.iid, env: "staging" };
    if (mr.env === "staging") return { type: "deployed", iid: mr.iid, env: "production" };
    return null;
  }
  if (mr.pipeline === "running" || mr.pipeline === null)
    return Math.random() < 0.35
      ? { type: "pipeline", iid: mr.iid, state: "failed", job: JOBS[Math.floor(Math.random() * JOBS.length)] }
      : { type: "pipeline", iid: mr.iid, state: "passed" };
  if (mr.pipeline === "failed") return { type: "pipeline", iid: mr.iid, state: "passed" };
  const reviewer = mr.reviewerIds[0] ?? reviewers.find((r) => r !== mr.authorId) ?? mr.authorId;
  if (mr.review === "waiting")
    return Math.random() < 0.5 ? { type: "review", iid: mr.iid, state: "changes", byId: reviewer, notes: 2 } : { type: "review", iid: mr.iid, state: "approved", byId: reviewer };
  if (mr.review === "changes") return { type: "review", iid: mr.iid, state: "approved", byId: reviewer };
  return { type: "merged", iid: mr.iid, byId: reviewer };
}
