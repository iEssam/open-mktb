import { defaultLocale, dirOf, isLocale, type AppLocale } from "../../i18n/config";

const kinds = ["assignment", "nudge", "reply", "comment", "deadline", "test"] as const;
type PushKind = (typeof kinds)[number];

export async function pushPayload(kind: string, id: string, taskId: string | undefined, value: unknown) {
  const locale: AppLocale = isLocale(value) ? value : defaultLocale;
  const catalog = (await import(`../../messages/${locale}.json`)).default.push;
  const body = (kinds as readonly string[]).includes(kind) ? catalog[kind as PushKind] : catalog.update;
  return {
    title: catalog.title, body, lang: locale, dir: dirOf(locale), tag: `mktb-${id}`,
    url: taskId ? `/api/push/open?task=${encodeURIComponent(taskId)}` : "/home",
  };
}
