import { codeOf, reasonOf } from "./errors";


export interface HiddenItem {
  table: string;
  id: string;
  projectId: string;
}

export type HiddenDeleteFailureCode = "kind" | "revision" | "missingKey" | "supervisorOnly" | "untrustedPolicy" | "restoredRevision" | "changed" | "denied" | "sessionExpired" | "unknown";
export type HiddenDeleteFailure = { item: HiddenItem; code: HiddenDeleteFailureCode };
export class HiddenDeleteError extends Error {
  constructor(public readonly code: HiddenDeleteFailureCode) { super(code); this.name = "HiddenDeleteError"; }
}
export function hiddenDeleteFailureCode(error: unknown): HiddenDeleteFailureCode {
  if (error instanceof HiddenDeleteError) return error.code;
  const code = codeOf(error);
  if (code === "PT409") return "changed";
  if (code === "42501" || reasonOf(error) === "authenticated_deletion_required") return "denied";
  if (code && /^PGRST3\d\d$/.test(code)) return "sessionExpired";
  return "unknown";
}

export const HIDDEN_KINDS = ["projects", "tasks", "subtasks", "comments", "task_links", "nudges", "activity", "sprints", "meetings"] as const;
export type HiddenKind = typeof HIDDEN_KINDS[number];
export function isHiddenKind(table: string): table is HiddenKind {
  return (HIDDEN_KINDS as readonly string[]).includes(table);
}

export function describeHidden(items: readonly HiddenItem[], locale: string, formatCount: (kind: HiddenKind | "other", count: number) => string): string {
  const by = new Map<string, number>();
  for (const item of uniqueHidden(items)) by.set(item.table, (by.get(item.table) ?? 0) + 1);
  const order = (table: string) => isHiddenKind(table) ? HIDDEN_KINDS.indexOf(table) : HIDDEN_KINDS.length;
  const parts = [...by.keys()].sort((a, b) => order(a) - order(b)).map((table) => formatCount(isHiddenKind(table) ? table : "other", by.get(table)!));
  return new Intl.ListFormat(locale, { style: "long", type: "conjunction" }).format(parts);
}

export function uniqueHidden<T extends HiddenItem>(items: readonly T[]): T[] {
  const seen = new Set<string>();
  return items.filter((i) => {
    const k = `${i.table}:${i.id}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export const DELETABLE_HIDDEN = new Set(["tasks", "subtasks", "task_links"]);

export interface HiddenDeletion<T extends HiddenItem = HiddenItem> {
  item: T;
  step: { table: string; action: "delete"; id: string; expectedRevision: number };
}

export function planHiddenDeletion<T extends HiddenItem>(items: readonly T[], revisionOf: (table: string, id: string) => number | undefined) {
  const plan: HiddenDeletion<T>[] = [];
  const skipped: { item: T; reason: "kind" | "revision" }[] = [];
  const ordered = uniqueHidden(items).sort((a, b) => Number(b.table === "tasks") - Number(a.table === "tasks"));
  for (const item of ordered) {
    if (!DELETABLE_HIDDEN.has(item.table)) { skipped.push({ item, reason: "kind" }); continue; }
    const revision = revisionOf(item.table, item.id);
    if (revision === undefined) { skipped.push({ item, reason: "revision" }); continue; }
    plan.push({ item, step: { table: item.table, action: "delete", id: item.id, expectedRevision: revision } });
  }
  return { plan, skipped };
}
