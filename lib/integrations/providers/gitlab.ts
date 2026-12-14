import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { externalId, repositoryLocation, requestReferences, taskKeys } from "../core/validation";
import type { CodeEvent, IntegrationConnection, ProviderAdapter } from "../core/types";
import { ProviderEventError } from "../core/errors";

const record = (v: unknown): Record<string, unknown> => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
const equal = (a: string, b: string) => {
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};
const timestamp = (value: unknown, fallback: string): string => {
  if (typeof value !== "string") return fallback;
  const normalized = value.trim().replace(/ UTC$/, "Z").replace(/ ([+-]\d\d):?(\d\d)$/, "$1:$2").replace(/^(\d{4}-\d\d-\d\d) /, "$1T");
  const date = new Date(normalized);
  if (!Number.isFinite(date.getTime()) || date.getTime() > Date.parse(fallback) + 300000) return fallback;
  return date.toISOString();
};

export const gitlabAdapter: ProviderAdapter = {
  verify(headers, body, secret, mode, now = Date.now()) {
    if (mode === "secret") return secret.length >= 32 && equal(headers.get("x-gitlab-token") ?? "", secret);
    const id = headers.get("webhook-id"), time = headers.get("webhook-timestamp"), signatures = headers.get("webhook-signature");
    if (!id || id.length > 200 || !time || !/^\d{10,11}$/.test(time) || Math.abs(now / 1000 - Number(time)) > 300 || !signatures || signatures.length > 1024) return false;
    if (!/^whsec_[A-Za-z0-9+/]{40,}={0,2}$/.test(secret)) return false;
    const key = Buffer.from(secret.slice(6), "base64");
    const expected = `v1,${createHmac("sha256", key).update(`${id}.${time}.${body}`).digest("base64")}`;
    return signatures.split(" ").some(signature => equal(signature, expected));
  },
  deliveryId(headers, body) {
    const id = headers.get("webhook-id") ?? headers.get("idempotency-key") ?? headers.get("x-gitlab-webhook-uuid");
    return id && /^[A-Za-z0-9_.:-]{1,200}$/.test(id) ? id : createHash("sha256").update(body).digest("hex");
  },
  normalize(payload, connection, receivedAt) {
    const p = record(payload), project = record(p.project), attrs = record(p.object_attributes);
    const location = repositoryLocation(project.web_url);
    if (externalId(project.id) !== connection.repository_id || !location || location.baseUrl !== connection.base_url || location.path !== connection.repository_path) throw new ProviderEventError("repository-mismatch");
    const base = `${connection.base_url}/${connection.repository_path}/-`;
    let event: CodeEvent;
    if (p.object_kind === "merge_request") {
      const id = externalId(attrs.iid);
      if (!id || (attrs.target_project_id !== undefined && externalId(attrs.target_project_id) !== connection.repository_id)) throw new ProviderEventError("invalid-event", "invalid-merge-request");
      const state = attrs.state === "merged" ? "merged" : attrs.state === "closed" ? "closed" : attrs.state === "opened" ? (attrs.draft === true || attrs.work_in_progress === true ? "draft" : "open") : null;
      if (!state) return null;
      const reviewers = Array.isArray(p.reviewers) ? p.reviewers.map(record) : [];
      const review = attrs.action === "approved" ? "approved" : reviewers.some(r => r.state === "requested_changes") ? "changes" : ["unapproved", "unapproval", "open", "reopen"].includes(String(attrs.action)) || attrs.oldrev ? "waiting" : null;
      event = { kind: "merge_request", externalId: id, url: `${base}/merge_requests/${id}`, state,
        occurredAt: timestamp(attrs.actioned_at ?? attrs.updated_at, receivedAt),
        ...requestReferences(attrs.source_branch, attrs.title, attrs.description), sha: null, pushed: !!attrs.oldrev,
        relatedMergeRequestId: null, review, environment: null };
      const commit = record(attrs.last_commit);
      event.sha = state === "merged" && typeof attrs.merge_commit_sha === "string" ? attrs.merge_commit_sha : typeof commit.id === "string" ? commit.id : null;
    } else if (p.object_kind === "pipeline") {
      const id = externalId(attrs.id); if (!id) throw new ProviderEventError("invalid-event", "invalid-pipeline");
      const state = ({ success: "passed", failed: "failed", canceled: "canceled", skipped: "skipped", manual: "manual", running: "running", pending: "pending", created: "pending", preparing: "pending", waiting_for_resource: "pending", scheduled: "pending" } as Record<string,string>)[String(attrs.status)];
      if (!state) return null;
      const mr = record(p.merge_request), commit = record(p.commit);
      event = { kind: "pipeline", externalId: id, url: `${base}/pipelines/${id}`, state,
        occurredAt: ["running", "pending"].includes(state) ? receivedAt : timestamp(attrs.finished_at ?? attrs.updated_at ?? attrs.started_at ?? attrs.created_at, receivedAt),
        taskKeys: taskKeys(attrs.ref, commit.message, mr.source_branch, mr.title), closingKeys: [], titleKeys: [], pushed: false, sha: typeof attrs.sha === "string" ? attrs.sha : null,
        relatedMergeRequestId: externalId(mr.iid), review: null, environment: null };
    } else if (p.object_kind === "deployment") {
      const id = externalId(p.deployment_id); if (!id) throw new ProviderEventError("invalid-event", "invalid-deployment");
      const state = ({ success: "passed", failed: "failed", canceled: "canceled", running: "running", created: "pending", blocked: "manual" } as Record<string,string>)[String(p.status)];
      if (!state) return null;
      event = { kind: "deployment", externalId: id, url: `${base}/environments`, state,
        occurredAt: timestamp(p.status_changed_at, receivedAt), taskKeys: taskKeys(p.ref, p.commit_title), closingKeys: [], titleKeys: [], pushed: false,
        sha: typeof p.sha === "string" ? p.sha : typeof p.commit_url === "string" ? p.commit_url.split("/").at(-1) ?? null : null,
        relatedMergeRequestId: null, review: null,
        environment: p.environment_tier === "production" || p.environment === "production" ? "production" : p.environment_tier === "staging" || p.environment === "staging" ? "staging" : null };
    } else if (p.object_kind === "push") {
      const ref = typeof p.ref === "string" && p.ref.startsWith("refs/heads/") ? p.ref.slice(11) : null;
      if (!ref || !/^0+$/.test(String(p.before)) || /^0+$/.test(String(p.after))) return null;
      event = { kind: "branch", externalId: "0", url: `${base}/branches`, state: "created", occurredAt: receivedAt,
        ...requestReferences(ref), pushed: false, sha: null, relatedMergeRequestId: null, review: null, environment: null };
    } else return null;
    if (event.sha && !/^[a-f0-9]{40,64}$/i.test(event.sha)) event.sha = null;
    return event;
  },
};
