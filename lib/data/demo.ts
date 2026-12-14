import type { Data } from "../store/types";
import { emptyState } from "./empty";
import { uid } from "../domain/ids";

export function initialData(locale: string = "ar"): Data {
  return emptyState();
}

function translate<T extends { id: string }>(items: T[], before: T[], after: T[], fields: (keyof T)[]): T[] {
  const from = new Map(before.map((item) => [item.id, item]));
  const to = new Map(after.map((item) => [item.id, item]));
  return items.map((item) => {
    const old = from.get(item.id), next = to.get(item.id);
    if (!old || !next) return item;
    const copy = { ...item };
    for (const field of fields) if (item[field] === old[field]) copy[field] = next[field];
    return copy;
  });
}

export function localizeDemo(data: Data, locale: string): Data {
  if (!demoNeedsLocalizing(data, locale)) return data;
  // Older snapshots lack a locale. Only replace exact matches from the other seed.
  const from = initialData(locale === "en" ? "ar" : "en");
  const to = initialData(locale);
  const originals = new Map(from.tasks.map((task) => [task.id, task]));
  const targets = new Map(to.tasks.map((task) => [task.id, task]));
  return {
    ...data,
    demoLocale: to.demoLocale,
    members: translate(data.members, from.members, to.members, ["name", "title", "bio"]),
    projects: translate(data.projects, from.projects, to.projects, ["name", "goal"]),
    sprints: translate(data.sprints, from.sprints, to.sprints, ["goal"]),
    comments: translate(data.comments, from.comments, to.comments, ["body"]),
    nudges: translate(data.nudges, from.nudges, to.nudges, ["message"]),
    meetings: translate(data.meetings, from.meetings, to.meetings, ["title", "room", "description"]),
    tasks: translate(data.tasks, from.tasks, to.tasks, ["title", "description"]).map((task) => {
      const old = originals.get(task.id), next = targets.get(task.id);
      if (!old || !next) return task;
      const jira = task.jira;
      return {
        ...task,
        subtasks: translate(task.subtasks, old.subtasks, next.subtasks, ["title"]),
        links: task.links.map((link) => {
          const previous = old.links.find((l) => l.url === link.url && (!link.id || l.id === link.id));
          const target = next.links.find((l) => l.id === previous?.id);
          return previous && target && previous.label === link.label ? { ...link, id: target.id, label: target.label } : link;
        }),
        mrs: task.mrs?.map((mr) => {
          const previous = old.mrs?.find((m) => m.iid === mr.iid);
          const target = next.mrs?.find((m) => m.iid === mr.iid);
          return previous && target && previous.title === mr.title ? { ...mr, title: target.title } : mr;
        }),
        jira: jira && old.jira && next.jira ? { ...jira, base: {
          ...jira.base,
          title: jira.base.title === old.jira.base.title ? next.jira.base.title : jira.base.title,
          description: jira.base.description === old.jira.base.description ? next.jira.base.description : jira.base.description,
        } } : jira,
      };
    }).map(withLinkIds),
  };
}

// Links saved before links had ids get one, so later edits can address them.
function withLinkIds<T extends { links: { id?: string }[] }>(task: T): T {
  return task.links.some((link) => !link.id) ? { ...task, links: task.links.map((link) => link.id ? link : { ...link, id: uid() }) } : task;
}

export function demoNeedsLocalizing(data: Data, locale: string): boolean {
  return data.demoLocale !== locale;
}
