import Papa from "papaparse";
import { taskTitleFits } from "../domain/tasks";
import { assertByteLimit, exceedsTextLimit, ImportLimitError, INPUT_LIMITS } from "../inputLimits";
import { POINTS, type JiraBase, type JiraProjectSync, type Member, type Points, type Project, type Task, type TaskStatus } from "../types";

export const officeLabel = (taskId: string) => `office-${taskId}`;
const OFFICE_LABEL = /^office-(.+)$/;

export interface JiraRow {
  key: string;
  summary: string;
  description?: string;
  status: string;
  assignee?: string;
  points?: Points | null;
  updated: string | null;
  officeId: string | null;
}

export interface ParsedCsv {
  rows: JiraRow[];
  missing: string[];
}

const norm = (s: string) => s.replace(/^﻿/, "").trim().toLowerCase().replace(/\s+/g, " ");

const COLUMNS = {
  key: ["issue key", "key", "مفتاح المشكلة", "مفتاح القضية", "المفتاح"],
  summary: ["summary", "الملخص", "العنوان"],
  description: ["description", "الوصف"],
  status: ["status", "الحالة"],
  assignee: ["assignee", "المسؤول", "المكلف", "المحال إليه"],
  points: ["story points", "custom field (story points)", "story point estimate", "custom field (story point estimate)", "نقاط القصة"],
  updated: ["updated", "تاريخ التحديث", "تم التحديث"],
  labels: ["labels", "التسميات", "الوسوم"],
  officeId: ["office id", "custom field (office id)"],
} as const;

export function parseJiraCsv(text: string): ParsedCsv {
  assertByteLimit("jiraBytes", text);
  const { data } = Papa.parse<string[]>(text.replace(/^﻿/, ""), { skipEmptyLines: "greedy" });
  if (data.length > INPUT_LIMITS.jiraRows + 1) throw new ImportLimitError("jiraRows");
  if (!data.length) return { rows: [], missing: ["Summary"] };
  const header = data[0].map(norm);
  const find = (names: readonly string[]) => header.findIndex((h) => names.includes(h));
  const all = (names: readonly string[]) => header.flatMap((h, i) => (names.includes(h) ? [i] : []));

  const idx = {
    key: find(COLUMNS.key),
    summary: find(COLUMNS.summary),
    description: find(COLUMNS.description),
    status: find(COLUMNS.status),
    assignee: find(COLUMNS.assignee),
    points: find(COLUMNS.points),
    updated: find(COLUMNS.updated),
    officeId: find(COLUMNS.officeId),
  };
  const labelCols = all(COLUMNS.labels);
  const missing = [idx.summary < 0 && "Summary", idx.status < 0 && "Status"].filter(Boolean) as string[];

  const cell = (r: string[], i: number) => (i >= 0 ? (r[i] ?? "").trim() : "");
  const rows = data.slice(1).flatMap((r): JiraRow[] => {
    const summary = cell(r, idx.summary);
    if (!summary) return [];
    const labels = labelCols.flatMap((i) => cell(r, i).split(/\s+/)).filter(Boolean);
    const fromLabel = labels.map((l) => l.match(OFFICE_LABEL)?.[1]).find(Boolean) ?? null;
    return [
      {
        key: cell(r, idx.key),
        summary,
        description: idx.description < 0 ? undefined : cell(r, idx.description),
        status: cell(r, idx.status),
        assignee: idx.assignee < 0 ? undefined : cell(r, idx.assignee),
        points: idx.points < 0 ? undefined : snapPoints(cell(r, idx.points)),
        updated: parseJiraDate(cell(r, idx.updated)),
        officeId: cell(r, idx.officeId) || fromLabel,
      },
    ];
  });
  return { rows, missing };
}

function snapPoints(v: string): Points | null {
  const n = parseFloat(v);
  if (!Number.isFinite(n) || n <= 0) return null;
  return POINTS.reduce((best, p) => (Math.abs(p - n) < Math.abs(best - n) ? p : best));
}

function parseJiraDate(v: string): string | null {
  if (!v) return null;
  const d = new Date(v.replace(/(\d{2})\/(\w{3})\/(\d{2}) /, "$1 $2 20$3 "));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}


const DEFAULT_STATUS: Record<string, TaskStatus> = {
  "to do": "todo", todo: "todo", open: "todo", backlog: "todo", "selected for development": "todo", new: "todo",
  "لم تبدأ": "todo", "للقيام به": "todo", مفتوح: "todo", جديد: "todo",
  "in progress": "doing", "قيد التنفيذ": "doing", "قيد العمل": "doing", جاري: "doing", "جاري العمل": "doing",
  "in review": "review", review: "review", "code review": "review", "للمراجعة": "review", مراجعة: "review", "قيد المراجعة": "review",
  done: "done", closed: "done", resolved: "done", تم: "done", تمت: "done", مغلق: "done", منجز: "done",
  blocked: "blocked", "on hold": "blocked", impediment: "blocked", متعثرة: "blocked", معلق: "blocked", "فيه خلل": "blocked",
};

export const JIRA_STATUS_OUT: Record<TaskStatus, string> = {
  todo: "To Do",
  doing: "In Progress",
  blocked: "Blocked",
  review: "In Review",
  done: "Done",
};

export function resolveStatus(raw: string, sync?: JiraProjectSync): TaskStatus | undefined {
  return sync?.statusMap[raw] ?? DEFAULT_STATUS[norm(raw)];
}

const nameKey = (s: string) => norm(s).replace(/[إأآ]/g, "ا").replace(/ة/g, "ه");

export function resolvePerson(raw: string, members: Member[], sync?: JiraProjectSync): string | null | undefined {
  if (!raw || norm(raw) === "unassigned" || raw === "غير معين") return null;
  if (sync && raw in sync.memberMap) return sync.memberMap[raw];
  return members.find((m) => nameKey(m.name) === nameKey(raw))?.id;
}


export type Field = keyof JiraBase;
const FIELDS: Field[] = ["title", "description", "status", "assigneeId", "points"];

export interface FieldChange {
  field: Field;
  from: JiraBase[Field];
  to: JiraBase[Field];
  conflict: boolean;
  jiraNewer: boolean;
}

export interface ImportPlan {
  duplicates: string[];
  longTitles: string[];
  longDescriptions: string[];
  created: { row: JiraRow; values: JiraBase }[];
  changed: { task: Task; row: JiraRow; changes: FieldChange[] }[];
  rebased: { task: Task; values: Partial<JiraBase> }[];
  linked: { task: Task; key: string }[];
  unchanged: number;
  unmappedStatuses: string[];
  unmappedPeople: string[];
}

interface PlanContext {
  project: Project;
  tasks: Task[];
  members: Member[];
  lastLocal: Map<string, string>;
}

const snapshot = (t: Task): JiraBase => ({ title: t.title, description: t.description, status: t.status, assigneeId: t.assigneeId, points: t.points });

export function planImport(rows: JiraRow[], ctx: PlanContext): ImportPlan {
  if (rows.length > INPUT_LIMITS.jiraRows) throw new ImportLimitError("jiraRows");
  const { project, members } = ctx;
  const sync = project.jira;
  const tasks = ctx.tasks.filter((t) => t.projectId === project.id);
  const byKey = new Map(tasks.filter((t) => t.jira).map((t) => [t.jira!.key, t]));
  const byId = new Map(tasks.map((t) => [t.id, t]));

  const plan: ImportPlan = { duplicates: [], longTitles: [], longDescriptions: [], created: [], changed: [], rebased: [], linked: [], unchanged: 0, unmappedStatuses: [], unmappedPeople: [] };
  const statuses = new Set<string>();
  const people = new Set<string>();
  const seen = new Set<string>();
  const duplicates = new Set<string>();

  for (const [index, row] of rows.entries()) {
    const task = (row.key && byKey.get(row.key)) || (row.officeId && byId.get(row.officeId)) || null;
    const identities = [row.key && `jira:${row.key}`, row.officeId && `office:${row.officeId}`, task && `task:${task.id}`].filter(Boolean) as string[];
    const repeated = identities.some((id) => seen.has(id));
    identities.forEach((id) => seen.add(id));
    if (repeated) {
      duplicates.add(row.key || row.officeId || task!.key);
      continue;
    }
    const titleTooLong = !taskTitleFits(row.summary) && row.summary !== task?.title && row.summary !== task?.jira?.base?.title;
    const descriptionTooLong = exceedsTextLimit("taskDescription", row.description, task?.description) && row.description !== task?.jira?.base?.description;
    const reference = row.key || row.officeId || String(index + 1);
    if (titleTooLong) plan.longTitles.push(reference);
    if (descriptionTooLong) plan.longDescriptions.push(reference);
    if (titleTooLong || descriptionTooLong) continue;
    const status = resolveStatus(row.status, sync);
    const assigneeId = row.assignee === undefined ? undefined : resolvePerson(row.assignee, members, sync);
    if (row.status && !status) statuses.add(row.status);
    if (row.assignee !== undefined && assigneeId === undefined) people.add(row.assignee);

    const incoming: JiraBase = {
      title: row.summary,
      description: row.description ?? task?.description ?? "",
      status: status ?? task?.status ?? "todo",
      assigneeId: assigneeId === undefined ? (task?.assigneeId ?? null) : assigneeId,
      points: row.points === undefined ? (task?.points ?? null) : row.points,
    };

    if (!task) {
      plan.created.push({ row, values: incoming });
      continue;
    }
    if (row.key && !task.jira) plan.linked.push({ task, key: row.key });

    const base = task.jira?.base ?? snapshot(task);
    const ours = snapshot(task);
    const local = ctx.lastLocal.get(task.id);
    const jiraNewer = !row.updated || !local || row.updated >= local;
    const changes: FieldChange[] = [];
    const agreed: Partial<JiraBase> = {};
    for (const field of FIELDS) {
      const theirs = incoming[field];
      if (field === "description" && row.description === undefined) continue;
      if (field === "assigneeId" && row.assignee === undefined) continue;
      if (field === "points" && row.points === undefined) continue;
      if (field === "status" && status === undefined) continue;
      if (field === "assigneeId" && assigneeId === undefined) continue;
      if (theirs === ours[field]) {
        if (task.jira && theirs !== base[field]) (agreed as Record<Field, unknown>)[field] = theirs;
        continue;
      }
      const jiraChanged = theirs !== base[field];
      const weChanged = ours[field] !== base[field];
      if (!jiraChanged) continue;
      changes.push({ field, from: ours[field], to: theirs, conflict: weChanged, jiraNewer });
    }
    if (Object.keys(agreed).length) plan.rebased.push({ task, values: agreed });
    if (changes.length) plan.changed.push({ task, row, changes });
    else if (!plan.linked.some((l) => l.task.id === task.id)) plan.unchanged++;
  }
  plan.unmappedStatuses = [...statuses];
  plan.unmappedPeople = [...people];
  plan.duplicates = [...duplicates];
  return plan;
}


const toCsv = (rows: (string | number)[][]) => Papa.unparse(rows, { newline: "\r\n", escapeFormulae: /^[\s\u0000-\u001f]*[=+\-@\t\r]/ });

export function buildExport(tasks: Task[], project: Project, members: Member[]) {
  const sync = project.jira;
  const statusOut = (s: TaskStatus) => Object.entries(sync?.statusMap ?? {}).find(([, v]) => v === s)?.[0] ?? JIRA_STATUS_OUT[s];
  const personOut = (id: string | null) => {
    if (!id) return "";
    return Object.entries(sync?.memberMap ?? {}).find(([, v]) => v === id)?.[0] ?? members.find((m) => m.id === id)?.name ?? "";
  };
  const cols = (t: Task) => [t.title, t.description, statusOut(t.status), personOut(t.assigneeId), t.points ?? "", officeLabel(t.id)];
  const head = ["Summary", "Description", "Status", "Assignee", "Story Points", "Labels"];

  const fresh = tasks.filter((t) => !t.jira);
  const known = tasks.filter((t) => t.jira);
  return {
    create: fresh.length ? toCsv([["Issue Type", ...head], ...fresh.map((t) => ["Task", ...cols(t)])]) : null,
    update: known.length ? toCsv([["Issue Key", ...head], ...known.map((t) => [t.jira!.key, ...cols(t)])]) : null,
    createCount: fresh.length,
    updateCount: known.length,
  };
}
