import { format, formatDistanceToNowStrict, parseISO } from "date-fns";
import type { AppLocale } from "../i18n/config";
import { dateLocales } from "./dateLocale";

export const fmt = (iso: string, pattern: string, locale: AppLocale = "ar") => format(parseISO(iso), pattern, { locale: dateLocales[locale] });

export const ago = (iso: string, locale: AppLocale = "ar") => formatDistanceToNowStrict(parseISO(iso), { locale: dateLocales[locale], addSuffix: true });

export const timeOf = (iso: string, locale: AppLocale = "ar") => fmt(iso, "h:mm a", locale);

export const firstName = (name: string) => name.split(" ")[0];

export function initials(name: string, locale: AppLocale = "ar") {
  const parts = name.split(" ");
  if (locale !== "ar") return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toLocaleUpperCase(locale);
  const last = (parts[1] ?? "").replace(/^ال/, "");
  return (parts[0]?.[0] ?? "") + "\u200c" + (last[0] ?? "");
}
