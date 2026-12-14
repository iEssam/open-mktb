export type GreetingKey = "greetingLate" | "greetingMorning" | "greetingAfternoon" | "greetingEvening";

export const greetingKey = (hour: number): GreetingKey =>
  hour < 5 ? "greetingLate" : hour < 12 ? "greetingMorning" : hour < 17 ? "greetingAfternoon" : "greetingEvening";

/** The browser writes its time zone here so the server can render the right greeting before any script runs. */
export const TZ_COOKIE = "mktb-tz";
const FALLBACK_TZ = "Asia/Riyadh";

export function hourIn(timeZone: string | undefined, now = new Date()): number {
  for (const zone of [timeZone, FALLBACK_TZ]) {
    try {
      const h = new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: zone }).formatToParts(now).find((p) => p.type === "hour")?.value;
      if (h !== undefined) return Number(h) % 24;
    } catch { /* unknown zone: try the fallback */ }
  }
  return now.getUTCHours();
}
