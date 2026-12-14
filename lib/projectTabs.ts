export const PROJECT_TABS = ["overview", "tasks", "prep", "sprints", "members"] as const;
export type ProjectTab = (typeof PROJECT_TABS)[number];

export const parseTab = (value: string | null | undefined): ProjectTab => (PROJECT_TABS as readonly string[]).includes(value ?? "") ? (value as ProjectTab) : "overview";

export function tabUrl(pathname: string, search: string, hash: string, tab: ProjectTab): string {
  const params = new URLSearchParams(search);
  if (tab === "overview") params.delete("tab"); else params.set("tab", tab);
  const query = params.toString();
  return `${pathname}${query ? `?${query}` : ""}${hash}`;
}
