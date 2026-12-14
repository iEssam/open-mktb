import type { TaskStatus } from "../../types";

export const AUTOMATION_EVENTS = ["branch_created", "draft_opened", "opened", "ready", "pushed", "merged", "closed"] as const;
export type AutomationEvent = (typeof AUTOMATION_EVENTS)[number];
export const COMPLETION_POLICIES = ["closing_keywords", "branch_title", "any_reference"] as const;
export const MANUAL_POLICIES = ["respect", "override"] as const;
export const MULTIPLE_POLICIES = ["all_required", "first"] as const;
const STATUSES: TaskStatus[] = ["todo", "doing", "review", "blocked", "done"];

export interface GitAutomation {
  events: Record<AutomationEvent, { enabled: boolean; status: TaskStatus }>;
  completion: (typeof COMPLETION_POLICIES)[number];
  manual: (typeof MANUAL_POLICIES)[number];
  multiple: (typeof MULTIPLE_POLICIES)[number];
  protectDone: boolean;
  protectBlocked: boolean;
}
export const DEFAULT_AUTOMATION: GitAutomation = {
  events: {
    branch_created: { enabled: true, status: "doing" }, draft_opened: { enabled: false, status: "doing" },
    opened: { enabled: true, status: "review" }, ready: { enabled: true, status: "review" },
    pushed: { enabled: false, status: "review" }, merged: { enabled: true, status: "done" },
    closed: { enabled: false, status: "todo" },
  },
  completion: "closing_keywords", manual: "respect", multiple: "all_required", protectDone: true, protectBlocked: true,
};

export function parseAutomation(value: unknown): GitAutomation | null {
  const body = value as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || !body.events || typeof body.events !== "object") return null;
  const events = {} as GitAutomation["events"];
  for (const key of AUTOMATION_EVENTS) {
    const e = (body.events as Record<string, unknown>)[key] as Record<string, unknown> | undefined;
    if (!e || typeof e.enabled !== "boolean" || !STATUSES.includes(e.status as TaskStatus)) return null;
    events[key] = { enabled: e.enabled, status: e.status as TaskStatus };
  }
  const { completion, manual, multiple, protectDone, protectBlocked } = body as Record<string, never>;
  if (!COMPLETION_POLICIES.includes(completion) || !MANUAL_POLICIES.includes(manual) || !MULTIPLE_POLICIES.includes(multiple)) return null;
  if (typeof protectDone !== "boolean" || typeof protectBlocked !== "boolean") return null;
  return { events, completion, manual, multiple, protectDone, protectBlocked };
}
