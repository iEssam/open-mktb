import { projectName } from "../projectName";
import type { BrandColor, Meeting, Member, Project, Sprint, Task, TaskStatus } from "../types";
import { fold, highlightRanges, type Folded } from "./normalize";
import { boost, recents, type HistoryItem } from "./history";
import { matchTokens, tokenize } from "./score";

export type SearchKind = "task" | "project" | "page" | "person" | "sprint" | "meeting";
export type GroupId = "recent" | "mine" | "tasks" | "projects" | "pages" | "people" | "sprints" | "meetings";

/** Typing one of these first narrows the search to one kind of thing. */
export const FILTERS = {
  "@": ["person"],
  "#": ["project"],
  "/": ["page"],
  ">": ["meeting", "sprint"],
} as const satisfies Record<string, readonly SearchKind[]>;
export type FilterKey = keyof typeof FILTERS;

export function parseQuery(raw: string): { filter: FilterKey | null; text: string } {
  const first = raw.trimStart()[0];
  if (first && first in FILTERS) return { filter: first as FilterKey, text: raw.trimStart().slice(1) };
  return { filter: null, text: raw };
}

export interface SearchField {
  text: string;
  weight: number;
}

export interface SearchEntry {
  id: string;
  kind: SearchKind;
  title: string;
  subtitle: string;
  /** The task key, shown as a chip (POR-12). */
  key?: string;
  href?: string;
  taskId?: string;
  projectId?: string;
  memberId?: string;
  meetingId?: string;
  status?: TaskStatus;
  color?: BrandColor;
  /** An open task assigned to the person searching. */
  mine?: boolean;
  fields: SearchField[];
  /** The main field folded once, so typing does not fold it again for every key press. */
  folded: { title: Folded; fields: Folded[] };
}

export interface SearchPage {
  id: string;
  title: string;
  href: string;
  keywords: string[];
}

export interface SearchSource {
  meId: string;
  projects: readonly Project[];
  tasks: readonly Task[];
  pages: readonly SearchPage[];
  unavailableName: string;
  members?: readonly Member[];
  sprints?: readonly Sprint[];
  meetings?: readonly Meeting[];
  /** "Sprint 03 · Name" in the person's language. */
  sprintLabel?: (sprint: Sprint) => string;
  /** "Tue 12 Dec, 10:00" in the person's language. */
  meetingWhen?: (meeting: Meeting) => string;
}

const make = (entry: Omit<SearchEntry, "folded">): SearchEntry => ({
  ...entry,
  folded: { title: fold(entry.title), fields: entry.fields.map((field) => fold(field.text)) },
});

/**
 * Everything that can be found, built from data already in memory. Only projects this person belongs to are searched;
 * buried, locked (not yet decrypted) and unnamed-because-undecryptable projects are left out together with their tasks,
 * so the palette never reveals more than the app shows.
 */
export function buildEntries(source: SearchSource): SearchEntry[] {
  const visible = new Map<string, Project>();
  for (const project of source.projects) {
    if (!project.memberIds.includes(source.meId) || project.status === "buried" || project.locked || project.nameUnavailable) continue;
    visible.set(project.id, project);
  }
  const entries: SearchEntry[] = [];
  for (const page of source.pages) {
    entries.push(make({
      id: `page:${page.id}`, kind: "page", title: page.title, subtitle: "", href: page.href,
      fields: [{ text: page.title, weight: 1 }, ...page.keywords.map((text) => ({ text, weight: 0.8 }))],
    }));
  }
  for (const project of visible.values()) {
    const name = projectName(project, source.unavailableName);
    entries.push(make({
      id: `project:${project.id}`, kind: "project", title: name, subtitle: project.goal, projectId: project.id,
      href: `/projects/${project.id}`, color: project.color,
      fields: [{ text: name, weight: 1 }, { text: project.goal.slice(0, 80), weight: 0.3 }],
    }));
  }
  for (const task of source.tasks) {
    const project = visible.get(task.projectId);
    if (!project) continue;
    const name = projectName(project, source.unavailableName);
    entries.push(make({
      id: `task:${task.id}`, kind: "task", title: task.title, subtitle: name, key: task.key, taskId: task.id, projectId: task.projectId,
      status: task.status, color: project.color, mine: task.assigneeId === source.meId && task.status !== "done",
      fields: [
        { text: task.key, weight: 1.2 },
        { text: task.title, weight: 1 },
        ...task.subtasks.map((subtask) => ({ text: subtask.title, weight: 0.55 })),
        { text: name, weight: 0.35 },
      ],
    }));
  }
  const known = new Map((source.members ?? []).map((member) => [member.id, member]));
  if (known.size) {
    const neighbours = new Set<string>([source.meId]);
    for (const project of visible.values()) for (const id of project.memberIds) neighbours.add(id);
    for (const id of neighbours) {
      const member = known.get(id);
      if (!member) continue;
      entries.push(make({
        id: `person:${id}`, kind: "person", title: member.name, subtitle: member.title, memberId: id, href: `/profile/${id}`,
        fields: [{ text: member.name, weight: 1 }, { text: member.title, weight: 0.4 }],
      }));
    }
  }
  for (const sprint of source.sprints ?? []) {
    const project = visible.get(sprint.projectId);
    if (!project) continue;
    const name = projectName(project, source.unavailableName);
    const label = source.sprintLabel ? source.sprintLabel(sprint) : String(sprint.number);
    entries.push(make({
      id: `sprint:${sprint.id}`, kind: "sprint", title: label, subtitle: name, projectId: sprint.projectId, color: project.color,
      href: sprint.status === "planning" ? `/projects/${sprint.projectId}/planning` : `/projects/${sprint.projectId}`,
      fields: [{ text: label, weight: 1 }, { text: name, weight: 0.5 }, { text: sprint.goal.slice(0, 80), weight: 0.3 }],
    }));
  }
  for (const meeting of source.meetings ?? []) {
    if (meeting.cancelled) continue;
    const project = meeting.projectId ? visible.get(meeting.projectId) : null;
    if (meeting.projectId && !project) continue;
    if (!project && !meeting.participantIds.includes(source.meId) && meeting.createdBy !== source.meId) continue;
    entries.push(make({
      id: `meeting:${meeting.id}`, kind: "meeting", title: meeting.title, subtitle: source.meetingWhen ? source.meetingWhen(meeting) : meeting.start,
      meetingId: meeting.id, projectId: meeting.projectId ?? undefined, href: `/calendar?meeting=${encodeURIComponent(meeting.id)}`,
      fields: [{ text: meeting.title, weight: 1 }, ...(meeting.room ? [{ text: meeting.room, weight: 0.3 }] : [])],
    }));
  }
  return entries;
}

export interface SearchResult {
  entry: SearchEntry;
  score: number;
  /** Ranges of `entry.title` to highlight. */
  ranges: [number, number][];
}

export interface SearchGroup {
  id: GroupId;
  results: SearchResult[];
}

export const GROUP_LIMIT: Record<GroupId, number> = { recent: 5, mine: 5, tasks: 8, projects: 5, pages: 4, people: 4, sprints: 3, meetings: 4 };
/** Room for more of one kind once the search is narrowed to it. */
export const FILTERED_LIMIT = 12;

const GROUP_OF: Record<SearchKind, GroupId> = { task: "tasks", project: "projects", page: "pages", person: "people", sprint: "sprints", meeting: "meetings" };

const STATUS_RANK: Record<TaskStatus, number> = { doing: 0, blocked: 1, review: 2, todo: 3, done: 4 };

function scoreEntry(entry: SearchEntry, tokens: string[], habit: number): SearchResult | null {
  let best = -Infinity;
  entry.folded.fields.forEach((folded, i) => {
    const match = matchTokens(tokens, folded);
    if (match) best = Math.max(best, match.score * entry.fields[i].weight);
  });
  if (best === -Infinity) return null;
  const title = matchTokens(tokens, entry.folded.title);
  let score = best * habit;
  if (entry.kind === "task") {
    if (entry.status === "done") score *= 0.9;
    else if (entry.mine) score *= 1.05;
  }
  return { entry, score, ranges: title ? highlightRanges(entry.folded.title, title.indices) : [] };
}

const byScore = (a: SearchResult, b: SearchResult) => b.score - a.score;

/** What shows before anything is typed: what you opened lately, then your open tasks, your projects and the pages. */
export function suggestions(entries: readonly SearchEntry[], history: readonly HistoryItem[] = []): SearchGroup[] {
  const wrap = (entry: SearchEntry): SearchResult => ({ entry, score: 0, ranges: [] });
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const recent = recents(history, (id) => byId.has(id), GROUP_LIMIT.recent).map((id) => byId.get(id)!);
  const shown = new Set(recent.map((entry) => entry.id));
  const take = (kind: SearchKind, limit: number) => entries.filter((e) => e.kind === kind && !shown.has(e.id)).slice(0, limit).map(wrap);
  const mine = entries
    .filter((e) => e.kind === "task" && e.mine && !shown.has(e.id))
    .sort((a, b) => STATUS_RANK[a.status!] - STATUS_RANK[b.status!])
    .slice(0, GROUP_LIMIT.mine)
    .map(wrap);
  return [
    { id: "recent" as const, results: recent.map(wrap) },
    { id: "mine" as const, results: mine },
    { id: "projects" as const, results: take("project", GROUP_LIMIT.projects) },
    { id: "pages" as const, results: take("page", entries.length) },
  ].filter((group) => group.results.length);
}

/**
 * Matches the query against everything, grouped by kind. The group holding the best match comes first. A leading `@`,
 * `#`, `/` or `>` narrows the search to people, projects, pages, or meetings and sprints; with nothing after it the whole
 * kind is listed, the ones you open most first.
 */
export function search(entries: readonly SearchEntry[], query: string, history: readonly HistoryItem[] = [], now = Date.now()): SearchGroup[] {
  const { filter, text } = parseQuery(query);
  const tokens = tokenize(text);
  if (!tokens.length && !filter) return suggestions(entries, history);
  const kinds: readonly SearchKind[] = filter ? FILTERS[filter] : ["task", "project", "page", "person", "sprint", "meeting"];
  const seen = new Map(history.map((item) => [item.id, item]));
  const by = new Map<SearchKind, SearchResult[]>(kinds.map((kind) => [kind, []]));
  for (const entry of entries) {
    const bucket = by.get(entry.kind);
    if (!bucket) continue;
    const habit = boost(seen.get(entry.id), now);
    if (!tokens.length) bucket.push({ entry, score: habit, ranges: [] });
    else {
      const result = scoreEntry(entry, tokens, habit);
      if (result) bucket.push(result);
    }
  }
  const groups = kinds
    .map((kind) => ({ id: GROUP_OF[kind], results: by.get(kind)!.sort(byScore).slice(0, filter ? FILTERED_LIMIT : GROUP_LIMIT[GROUP_OF[kind]]) }))
    .filter((group) => group.results.length);
  return filter && !tokens.length ? groups : groups.sort((a, b) => b.results[0].score - a.results[0].score);
}

export const flatten = (groups: readonly SearchGroup[]): SearchResult[] => groups.flatMap((group) => group.results);
