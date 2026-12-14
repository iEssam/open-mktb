import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { externalId, repositoryLocation, requestReferences, taskKeys } from "../core/validation";
import type { CodeEvent, IntegrationConnection, ProviderAdapter } from "../core/types";
import { ProviderEventError } from "../core/errors";

const record = (v: unknown): Record<string, unknown> => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
const text = (v: unknown): string | undefined => typeof v === "string" ? v : undefined;
const equal = (a: string, b: string) => {
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};
const timestamp = (value: unknown, fallback: string): string => {
  if (typeof value !== "string") return fallback;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || date.getTime() > Date.parse(fallback) + 300000) return fallback;
  return date.toISOString();
};

export const githubAdapter: ProviderAdapter = {
  verify(headers, body, secret, mode) {
    if (mode !== "signing" || secret.length < 32) return false;
    const signature = headers.get("x-hub-signature-256") ?? "";
    if (!/^sha256=[a-f0-9]{64}$/.test(signature)) return false;
    return equal(signature, `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`);
  },
  deliveryId(headers, body) {
    const id = headers.get("x-github-delivery");
    return id && /^[A-Za-z0-9_.:-]{1,200}$/.test(id) ? id : createHash("sha256").update(body).digest("hex");
  },
  normalize(payload, connection: IntegrationConnection, receivedAt, headers) {
    const name = headers?.get("x-github-event") ?? "";
    const p = record(payload), repository = record(p.repository);
    const location = repositoryLocation(repository.html_url);
    if (externalId(repository.id) !== connection.repository_id || !location || location.baseUrl !== connection.base_url ||
      location.path.toLowerCase() !== connection.repository_path.toLowerCase()) throw new ProviderEventError("repository-mismatch");
    const base = `${connection.base_url}/${connection.repository_path}`;
    if (name === "pull_request" || name === "pull_request_review") {
      const pr = record(p.pull_request), id = externalId(pr.number);
      if (!id) throw new ProviderEventError("invalid-event", "invalid-pull-request");
      const state = pr.merged === true ? "merged" : pr.state === "closed" ? "closed" : pr.state === "open" ? (pr.draft === true ? "draft" : "open") : null;
      if (!state) return null;
      const action = String(p.action), review = record(p.review);
      let reviewState: CodeEvent["review"] = null, occurred = pr.updated_at;
      if (name === "pull_request_review") {
        if (action === "dismissed") reviewState = "waiting";
        else if (action === "submitted") reviewState = review.state === "approved" ? "approved" : review.state === "changes_requested" ? "changes" : null;
        occurred = review.submitted_at ?? pr.updated_at;
      } else if (["opened", "reopened", "synchronize", "review_requested", "ready_for_review"].includes(action)) reviewState = "waiting";
      else if (action === "closed") occurred = pr.merged_at ?? pr.closed_at ?? pr.updated_at;
      const head = record(pr.head), ref = text(head.ref), title = text(pr.title), body = text(pr.body);
      return { kind: "merge_request", externalId: id, url: `${base}/pull/${id}`, state, occurredAt: timestamp(occurred, receivedAt),
        ...requestReferences(ref, title, body),
        pushed: name === "pull_request" && action === "synchronize",
        sha: state === "merged" && typeof pr.merge_commit_sha === "string" ? pr.merge_commit_sha : typeof head.sha === "string" ? head.sha : null,
        relatedMergeRequestId: null, review: reviewState, environment: null };
    }
    if (name === "workflow_run") {
      const run = record(p.workflow_run), id = externalId(run.id);
      if (!id) throw new ProviderEventError("invalid-event", "invalid-workflow-run");
      const conclusion = ({ success: "passed", failure: "failed", timed_out: "failed", startup_failure: "failed", cancelled: "canceled", skipped: "skipped", action_required: "manual" } as Record<string, string>)[String(run.conclusion)];
      const state = run.status === "completed" ? conclusion : run.status === "in_progress" ? "running" : run.status === "queued" || run.status === "requested" || run.status === "waiting" || run.status === "pending" ? "pending" : undefined;
      if (!state) return null;
      const pulls = Array.isArray(run.pull_requests) ? run.pull_requests.map(record) : [];
      return { kind: "pipeline", externalId: id, url: `${base}/actions/runs/${id}`, state,
        occurredAt: state === "running" || state === "pending" ? receivedAt : timestamp(run.updated_at, receivedAt),
        taskKeys: taskKeys(run.head_branch, run.display_title), sha: text(run.head_sha) ?? null, relatedMergeRequestId: externalId(pulls[0]?.number),
        closingKeys: [], titleKeys: [], pushed: false, review: null, environment: null };
    }
    if (name === "deployment_status") {
      const deployment = record(p.deployment), status = record(p.deployment_status), id = externalId(deployment.id);
      if (!id) throw new ProviderEventError("invalid-event", "invalid-deployment");
      const state = ({ success: "passed", failure: "failed", error: "failed", pending: "pending", queued: "pending", in_progress: "running" } as Record<string, string>)[String(status.state)];
      if (!state) return null;
      const environment = String(deployment.environment ?? "").toLowerCase();
      return { kind: "deployment", externalId: id, url: `${base}/deployments`, state,
        occurredAt: timestamp(status.created_at, receivedAt), taskKeys: taskKeys(deployment.ref), sha: text(deployment.sha) ?? null,
        relatedMergeRequestId: null, closingKeys: [], titleKeys: [], pushed: false, review: null,
        environment: /^prod(uction)?$/.test(environment) ? "production" : /^stag(e|ing)$/.test(environment) ? "staging" : null };
    }
    if (name === "create" && p.ref_type === "branch" && typeof p.ref === "string") {
      return { kind: "branch", externalId: "0", url: `${base}/branches`, state: "created", occurredAt: receivedAt,
        ...requestReferences(p.ref), pushed: false, sha: null, relatedMergeRequestId: null, review: null, environment: null };
    }
    return null;
  },
};
