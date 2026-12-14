import { HandHelping, Headphones, Moon, Users, type LucideIcon } from "lucide-react";
import type { BrandColor, MeetingKind, TaskStatus, WorkStatus } from "./types";
import { COLOR } from "./design/tokens";

export const STATUS_ORDER: TaskStatus[] = ["todo", "doing", "blocked", "review", "done"];

export const STATUS_COLOR: Record<TaskStatus, string> = {
  todo: "var(--faint)",
  doing: "var(--blue)",
  blocked: "var(--red)",
  review: "var(--yellow)",
  done: "var(--green)",
};

export const WORK_STATUS: Record<WorkStatus, { icon: LucideIcon; color: string }> = {
  focus: { icon: Headphones, color: "var(--blue)" },
  available: { icon: HandHelping, color: "var(--green)" },
  meeting: { icon: Users, color: "var(--yellow)" },
  away: { icon: Moon, color: "var(--faint)" },
};

export const MEETING_KIND: Record<MeetingKind, { color: BrandColor }> = {
  planning: { color: "blue" },
  review: { color: "green" },
  standup: { color: "yellow" },
  other: { color: "ivory" },
};

export const BRAND: Record<BrandColor, { bg: string; fg: string; soft: string }> = {
  blue: { bg: "var(--blue)", fg: COLOR.white, soft: "color-mix(in oklab, var(--blue) 16%, transparent)" },
  red: { bg: "var(--red)", fg: COLOR.white, soft: "color-mix(in oklab, var(--red) 16%, transparent)" },
  yellow: { bg: "var(--yellow-fill)", fg: COLOR.onLight, soft: "color-mix(in oklab, var(--yellow) 22%, transparent)" },
  green: { bg: "var(--green)", fg: COLOR.white, soft: "color-mix(in oklab, var(--green) 16%, transparent)" },
  ivory: { bg: "var(--ivory)", fg: COLOR.onLight, soft: "color-mix(in oklab, var(--text) 8%, transparent)" },
  // Deliberately not var(--ink) (#151513): the ink cover has always been the lighter #1d1d1a.
  ink: { bg: COLOR.brandInk, fg: COLOR.onDark, soft: "color-mix(in oklab, var(--text) 10%, transparent)" },
};

export const BRAND_COLORS: BrandColor[] = ["blue", "red", "yellow", "green", "ivory", "ink"];
