import { isUuid } from "../domain/ids";
import type { Workspace } from "../workspaces";

export function resolvePlacesWorkspace(requested: string | null, selected: Workspace | null, memberships: readonly Workspace[]):
  { workspace: Workspace } | { error: "invalid-workspace" | "forbidden" } {
  if (requested !== null && !isUuid(requested)) return { error: "invalid-workspace" };
  const workspace = requested === null ? selected : memberships.find((w) => w.id === requested);
  return workspace ? { workspace } : { error: "forbidden" };
}
