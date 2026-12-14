import { differenceInMinutes, format, isBefore, parseISO, startOfDay } from "date-fns";
import type { Meeting, Project } from "./types";
import { isWeekend, WORK_END, WORK_START } from "./workweek";

export type EditBlock = "not-creator" | "locked-project" | null;

export function meetingEditBlock(m: Meeting, meId: string, projects: Pick<Project, "id" | "locked">[]): EditBlock {
  const creator = m.createdBy ?? null;
  if (creator ? creator !== meId : !m.participantIds.includes(meId)) return "not-creator";
  if (m.projectId && projects.find((p) => p.id === m.projectId)?.locked) return "locked-project";
  return null;
}

export function meetingTextBecomesPlaintext(
  oldProjectId: Meeting["projectId"], newProjectId: Meeting["projectId"], projects: Pick<Project, "id" | "encrypted">[],
) {
  return oldProjectId !== newProjectId
    && projects.some((project) => project.id === oldProjectId && project.encrypted)
    && !projects.some((project) => project.id === newProjectId && project.encrypted);
}

export type MeetingSlotErrorCode = "invalid" | "weekend" | "order" | "hours";
export class MeetingSlotError extends Error {
  constructor(public readonly code: MeetingSlotErrorCode) { super(code); this.name = "MeetingSlotError"; }
}

export function meetingTimes(m: Pick<Meeting, "start" | "end">) {
  const start = parseISO(m.start), end = parseISO(m.end);
  return { day: format(start, "yyyy-MM-dd"), from: format(start, "HH:mm"), to: format(end, "HH:mm") };
}

export function slot(day: string, from: string, to: string): { start: string; end: string } {
  const start = new Date(`${day}T${from}`), end = new Date(`${day}T${to}`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw new MeetingSlotError("invalid");
  if (isWeekend(start)) throw new MeetingSlotError("weekend");
  if (end <= start) throw new MeetingSlotError("order");
  if (from < WORK_START || to > WORK_END) throw new MeetingSlotError("hours");
  return { start: start.toISOString(), end: end.toISOString() };
}

export function canDropOn(day: Date, now = new Date()): boolean {
  return !isWeekend(day) && !isBefore(startOfDay(day), startOfDay(now));
}

export function moveToDay(m: Meeting, day: Date): Meeting | null {
  const start = parseISO(m.start);
  if (format(start, "yyyy-MM-dd") === format(day, "yyyy-MM-dd")) return null;
  const minutes = differenceInMinutes(parseISO(m.end), start);
  const next = new Date(day);
  next.setHours(start.getHours(), start.getMinutes(), start.getSeconds(), 0);
  return { ...m, start: next.toISOString(), end: new Date(next.getTime() + minutes * 60_000).toISOString() };
}
