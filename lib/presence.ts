import type { Meeting, WorkStatus } from "./types";
import { WORK_END, WORK_START, WORK_TIMEZONE } from "./workweek";


export type WorkSchedule = {
  timeZone: string;
  days: number[];
  start: string;
  end: string;
  breaks: { start: string; end: string }[];
};

export type StatusOverride = { status: WorkStatus;   until: string | null };

export type MeetingResponse = "accepted" | "tentative" | "declined";

export type PresenceMeeting = Pick<Meeting, "id" | "start" | "end" | "participantIds"> & { cancelled?: boolean; responses?: Record<string, MeetingResponse> };

export type PresenceSource = "manual" | "meeting" | "schedule" | "default";

export type Presence = {
  status: WorkStatus;
  source: PresenceSource;
  confirmed: boolean;
  meetingId: string | null;
  manualUntil: number | null;
  nextChange: number | null;
};

export const DEFAULT_SCHEDULE: WorkSchedule = { timeZone: WORK_TIMEZONE, days: [0, 1, 2, 3, 4], start: WORK_START, end: WORK_END, breaks: [] };

export const MAX_BREAKS = 4;
const STATUSES: readonly WorkStatus[] = ["focus", "available", "meeting", "away"];
const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
const minutesOf = (hhmm: string) => +hhmm.slice(0, 2) * 60 + +hhmm.slice(3, 5);

export function isValidTimeZone(zone: unknown): zone is string {
  if (typeof zone !== "string" || !zone) return false;
  try { new Intl.DateTimeFormat("en-US", { timeZone: zone }); return true; } catch { return false; }
}

export type ScheduleError = "timezone" | "days" | "time" | "order" | "break" | "breakOrder" | "tooManyBreaks";

export function scheduleError(s: WorkSchedule): ScheduleError | null {
  if (!isValidTimeZone(s.timeZone)) return "timezone";
  if (!Array.isArray(s.days) || !s.days.length || s.days.some((d) => !Number.isInteger(d) || d < 0 || d > 6) || new Set(s.days).size !== s.days.length) return "days";
  if (!HHMM.test(s.start) || !HHMM.test(s.end) || (s.breaks ?? []).some((b) => !HHMM.test(b.start) || !HHMM.test(b.end))) return "time";
  const from = minutesOf(s.start), to = minutesOf(s.end);
  if (to <= from) return "order";
  const breaks = [...(s.breaks ?? [])].sort((a, b) => minutesOf(a.start) - minutesOf(b.start));
  if (breaks.length > MAX_BREAKS) return "tooManyBreaks";
  let last = from;
  for (const b of breaks) {
    const bs = minutesOf(b.start), be = minutesOf(b.end);
    if (be <= bs || bs < from || be > to) return "break";
    if (bs < last) return "breakOrder";
    last = be;
  }
  return null;
}

export function parseSchedule(value: unknown): WorkSchedule | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const breaks = Array.isArray(v.breaks) ? v.breaks.map((b) => ({ start: String((b as { start?: unknown })?.start), end: String((b as { end?: unknown })?.end) })) : [];
  const s: WorkSchedule = { timeZone: String(v.timeZone), days: Array.isArray(v.days) ? (v.days as number[]) : [], start: String(v.start), end: String(v.end), breaks };
  if (scheduleError(s)) return null;
  return { ...s, days: [...s.days].sort((a, b) => a - b), breaks: [...breaks].sort((a, b) => minutesOf(a.start) - minutesOf(b.start)) };
}

export function parseOverride(status: unknown, until: unknown): StatusOverride | null {
  if (typeof status !== "string" || !STATUSES.includes(status as WorkStatus)) return null;
  const end = typeof until === "string" && until && !Number.isNaN(Date.parse(until)) ? new Date(until).toISOString() : null;
  return { status: status as WorkStatus, until: end };
}


const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(timeZone: string) {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", weekday: "short" });
    formatters.set(timeZone, f);
  }
  return f;
}
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function localParts(ms: number, timeZone: string) {
  const p: Record<string, string> = {};
  for (const part of formatter(timeZone).formatToParts(ms)) p[part.type] = part.value;
  const y = +p.year, mo = +p.month, d = +p.day, h = +p.hour, mi = +p.minute, s = +p.second;
  return { date: `${p.year}-${p.month}-${p.day}`, dow: WEEKDAYS.indexOf(p.weekday), minutes: h * 60 + mi, wallMs: Date.UTC(y, mo - 1, d, h, mi, s) };
}

const offsetAt = (ms: number, timeZone: string) => localParts(ms, timeZone).wallMs - Math.floor(ms / 1000) * 1000;

const addDays = (date: string, n: number) => new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10) + n)).toISOString().slice(0, 10);

export function zonedInstant(date: string, minutes: number, timeZone: string): number {
  const guess = Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) + minutes * 60_000;
  const offsets = [...new Set([offsetAt(guess - 86_400_000, timeZone), offsetAt(guess + 86_400_000, timeZone)])];
  const exact = offsets.map((o) => guess - o).filter((t) => localParts(t, timeZone).wallMs === guess).sort((a, b) => a - b);
  if (exact.length) return exact[0];
  return guess - Math.min(...offsets);
}


export function isWorking(schedule: WorkSchedule, ms: number): boolean {
  const { dow, minutes } = localParts(ms, schedule.timeZone);
  if (!schedule.days.includes(dow)) return false;
  if (minutes < minutesOf(schedule.start) || minutes >= minutesOf(schedule.end)) return false;
  return !schedule.breaks.some((b) => minutes >= minutesOf(b.start) && minutes < minutesOf(b.end));
}

export function nextScheduleChange(schedule: WorkSchedule, ms: number): number | null {
  const today = localParts(ms, schedule.timeZone).date;
  let best: number | null = null;
  for (let i = -1; i <= 8; i++) {
    const date = addDays(today, i);
    if (!schedule.days.includes(new Date(`${date}T00:00:00Z`).getUTCDay())) continue;
    const marks = [schedule.start, schedule.end, ...schedule.breaks.flatMap((b) => [b.start, b.end])];
    for (const m of marks) {
      const t = zonedInstant(date, minutesOf(m), schedule.timeZone);
      if (t > ms && (best === null || t < best)) best = t;
    }
  }
  return best;
}


export function countsFor(meeting: PresenceMeeting, userId: string): boolean {
  if (meeting.cancelled) return false;
  if (!meeting.participantIds.includes(userId)) return false;
  return meeting.responses?.[userId] !== "declined";
}


export function resolvePresence(input: { userId: string; now: number; schedule?: WorkSchedule | null; override?: StatusOverride | null; meetings?: readonly PresenceMeeting[] }): Presence {
  const { userId, now } = input;
  const schedule = input.schedule ?? DEFAULT_SCHEDULE;
  const mine = (input.meetings ?? []).filter((m) => countsFor(m, userId));

  const marks: number[] = [];
  const override = input.override && (input.override.until === null || Date.parse(input.override.until) > now) ? input.override : null;
  if (override?.until) marks.push(Date.parse(override.until));
  for (const m of mine) {
    const s = Date.parse(m.start), e = Date.parse(m.end);
    if (Number.isNaN(s) || Number.isNaN(e) || e <= s) continue;
    if (s > now) marks.push(s);
    if (e > now) marks.push(e);
  }
  const scheduleChange = nextScheduleChange(schedule, now);
  if (scheduleChange !== null) marks.push(scheduleChange);
  const nextChange = marks.length ? Math.min(...marks) : null;

  if (override) return { status: override.status, source: "manual", confirmed: true, meetingId: null, manualUntil: override.until ? Date.parse(override.until) : null, nextChange };

  const active = mine.filter((m) => Date.parse(m.start) <= now && now < Date.parse(m.end));
  if (active.length) {
    const best = active.find((m) => m.responses?.[userId] === "accepted") ?? active[0];
    return { status: "meeting", source: "meeting", confirmed: best.responses?.[userId] === "accepted", meetingId: best.id, manualUntil: null, nextChange };
  }
  if (!isWorking(schedule, now)) return { status: "away", source: "schedule", confirmed: true, meetingId: null, manualUntil: null, nextChange };
  return { status: "available", source: "default", confirmed: true, meetingId: null, manualUntil: null, nextChange };
}

export function overrideEnd(kind: "none" | "30m" | "1h" | "2h" | "4h" | "workday", now: number, schedule: WorkSchedule = DEFAULT_SCHEDULE): string | null {
  const minutes = { "30m": 30, "1h": 60, "2h": 120, "4h": 240 } as const;
  if (kind === "none") return null;
  if (kind === "workday") {
    const today = localParts(now, schedule.timeZone).date;
    for (let i = 0; i <= 8; i++) {
      const date = addDays(today, i), t = zonedInstant(date, minutesOf(schedule.end), schedule.timeZone);
      if (schedule.days.includes(new Date(`${date}T00:00:00Z`).getUTCDay()) && t > now) return new Date(t).toISOString();
    }
    return null;
  }
  return new Date(now + minutes[kind] * 60_000).toISOString();
}
