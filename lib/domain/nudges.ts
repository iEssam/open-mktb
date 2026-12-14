import type { Nudge } from "../types";

export const NUDGE_COOLDOWN_MS = 4 * 60 * 60 * 1000;

export function canSendNudge(nudges: Nudge[], fromId: string | null, taskId: string, toId: string, nowMs = Date.now()) {
  const last = nudges.filter((n) => n.taskId === taskId && n.fromId === fromId && n.toId === toId).sort((a, b) => b.at.localeCompare(a.at))[0];
  return !last || nowMs - new Date(last.at).getTime() > NUDGE_COOLDOWN_MS;
}
