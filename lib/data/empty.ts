import type { Data } from "../store/types";

export function emptyState(): Data {
  return { members: [], projects: [], sprints: [], tasks: [], comments: [], activity: [], nudges: [], meetings: [], lastSeen: {} };
}
