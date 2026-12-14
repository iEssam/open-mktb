import { arSA, enUS } from "date-fns/locale";
import type { AppLocale } from "../i18n/config";

export const dateLocales = { ar: arSA, en: enUS } satisfies Record<AppLocale, typeof arSA>;
