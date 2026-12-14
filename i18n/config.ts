export const locales = ["ar", "en"] as const;
export type AppLocale = (typeof locales)[number];
export const defaultLocale: AppLocale = "ar";
export const localeCookie = "mktb-locale";
const directions: Record<AppLocale, "rtl" | "ltr"> = { ar: "rtl", en: "ltr" };

export function englishEnabled(): boolean {
  return process.env.NEXT_PUBLIC_ENABLE_EN !== "0";
}

export function isLocale(value: unknown): value is AppLocale {
  return typeof value === "string" && (locales as readonly string[]).includes(value);
}

export function isEnabledLocale(value: unknown, previewEnabled: boolean): value is AppLocale {
  return isLocale(value) && (previewEnabled || value === defaultLocale);
}

export function dirOf(locale: AppLocale): "rtl" | "ltr" {
  return directions[locale];
}

export function matchAcceptLanguage<T extends string>(header: string | null, supported: readonly T[]): T | undefined {
  if (!header) return undefined;
  const candidates = header.split(",").map((part, index) => {
    const [tag, ...params] = part.trim().split(";");
    const qParam = params.map(p => p.trim()).find(p => /^q\s*=/i.test(p));
    const q = qParam ? Number(qParam.slice(qParam.indexOf("=") + 1)) : 1;
    return { tag: tag.toLowerCase(), q, index };
  }).filter(c => Number.isFinite(c.q) && c.q > 0 && c.q <= 1);
  candidates.sort((a, b) => b.q - a.q || a.index - b.index);
  for (const candidate of candidates) {
    let tag = candidate.tag;
    while (tag) {
      const match = supported.find(locale => locale.toLowerCase() === tag);
      if (match) return match;
      const lastDash = tag.lastIndexOf("-");
      tag = lastDash < 0 ? "" : tag.slice(0, lastDash);
    }
  }
  return undefined;
}

export function fromAcceptLanguage(header: string | null): AppLocale | undefined {
  return matchAcceptLanguage(header, locales);
}

export function resolveLocale(cookie: unknown, profile: unknown, acceptLanguage: string | null, englishEnabled: boolean): AppLocale {
  if (!englishEnabled) return defaultLocale;
  if (isLocale(cookie)) return cookie;
  if (isLocale(profile)) return profile;
  return fromAcceptLanguage(acceptLanguage) ?? defaultLocale;
}
