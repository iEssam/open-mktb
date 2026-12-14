import { DEMO_MODE } from "../mode";

export const THEMES = ["light", "dark", "alula", "khuzama"] as const;
export type Theme = (typeof THEMES)[number];

export function isTheme(value: unknown): value is Theme {
  return THEMES.some((theme) => theme === value);
}

const demoTheme = process.env.NEXT_PUBLIC_DEMO_THEME;
export const DEFAULT_THEME: Theme = DEMO_MODE && isTheme(demoTheme) ? demoTheme : "dark";
