import type { Project } from "./types";

export function projectName(project: Pick<Project, "name" | "nameUnavailable">, unavailable: string): string {
  return project.nameUnavailable ? unavailable : project.name;
}
