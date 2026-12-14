import { addDays, parseISO, startOfDay } from "date-fns";

export const WORK_START = "07:30";
export const WORK_END = "17:00";

export const isWeekend = (d: Date) => d.getDay() === 5 || d.getDay() === 6;

export function nextWorkday(d: Date) {
  const x = new Date(d);
  while (isWeekend(x)) x.setDate(x.getDate() + 1);
  return x;
}

export const SPRINT_BASE_DAYS = 10;

export function workdaysBetween(startISO: string, endISO: string) {
  const end = startOfDay(parseISO(endISO)).getTime();
  let n = 0;
  for (let d = startOfDay(parseISO(startISO)); d.getTime() <= end; d = addDays(d, 1)) if (!isWeekend(d)) n++;
  return n;
}

export const WORK_TIMEZONE = "Asia/Riyadh";

export function workspaceToday(now = new Date(), timeZone = WORK_TIMEZONE): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function sprintWorkdays(startISO: string, endISO: string): string[] {
  const day = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
  const out: string[] = [];
  for (let t = day(startISO); t <= day(endISO); t += 86_400_000) {
    const d = new Date(t);
    if (d.getUTCDay() !== 5 && d.getUTCDay() !== 6) out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

export function workdaysLeft(startISO: string, endISO: string, now = new Date(), timeZone = WORK_TIMEZONE): { total: number; left: number } {
  const days = sprintWorkdays(startISO, endISO), today = workspaceToday(now, timeZone);
  return { total: days.length, left: days.filter((d) => d >= today).length };
}
