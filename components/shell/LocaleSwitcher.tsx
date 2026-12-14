"use client";

import { Check, Languages } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState, useTransition } from "react";
import { BrandBars } from "@/components/ui/BrandBars";
import { setLocale } from "@/i18n/actions";
import { englishEnabled, locales } from "@/i18n/config";

export const pickedKey = "mktb-locale-picked";

const nativeName = (value: string) => new Intl.DisplayNames([value], { type: "language" }).of(value) ?? value;

const switchingAttr = "data-locale-switching";
const arrivedAttr = "data-locale-arrived";

function useLocaleChange() {
  const locale = useLocale();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState(false);
  const [target, setTarget] = useState<string | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (!root.hasAttribute(switchingAttr)) return;
    root.removeAttribute(switchingAttr);
    root.setAttribute(arrivedAttr, "");
    setTarget(null);
    const done = setTimeout(() => root.removeAttribute(arrivedAttr), 400);
    return () => clearTimeout(done);
  }, [locale]);

  useEffect(() => {
    if (!pending) document.documentElement.removeAttribute(switchingAttr);
  }, [pending]);

  const change = (value: string) => {
    if (value === locale || pending) return;
    setError(false);
    setTarget(value);
    try { sessionStorage.setItem(pickedKey, value); } catch {   }
    document.documentElement.setAttribute(switchingAttr, "");
    startTransition(async () => {
      try {
        await setLocale(value);
      } catch {
        document.documentElement.removeAttribute(switchingAttr);
        setTarget(null);
        setError(true);
      }
    });
  };
  return { locale, change, pending, error, target: pending ? target : null };
}

export function LocaleSwitcher() {
  const t = useTranslations("common");
  const { locale, change, pending, error } = useLocaleChange();
  if (!englishEnabled()) return null;
  const other = locales.find((l) => l !== locale) ?? locale;
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        lang={other}
        disabled={pending}
        onClick={() => change(other)}
        aria-label={`${t("language")}: ${nativeName(other)}`}
        aria-busy={pending}
        className="inline-flex h-9 items-center gap-1.5 rounded-10 px-2.5 text-13 font-medium text-muted transition hover:bg-surface-2 hover:text-text disabled:cursor-progress"
      >
        {pending ? <BrandBars loading height={14} width={2} gap={2} /> : <Languages size={15} strokeWidth={1.75} aria-hidden />}
        {nativeName(other)}
      </button>
      {error && <span role="alert" className="text-xs text-red">{t("languageSaveError")}</span>}
    </span>
  );
}

export function LanguageList() {
  const t = useTranslations("common");
  const { locale, change, pending, error, target } = useLocaleChange();
  if (!englishEnabled()) return null;
  const chosen = target ?? locale;
  const inCurrent = new Intl.DisplayNames([locale], { type: "language" });
  return (
    <div className="flex flex-col gap-1">
      <div role="radiogroup" aria-label={t("language")} aria-busy={pending} className="flex flex-col gap-1">
        {locales.map((value) => {
          const on = value === chosen;
          const loading = value === target;
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={pending}
              onClick={() => change(value)}
              className={`flex min-h-14 w-full items-center gap-3 rounded-12 px-3 py-2 text-start transition-colors duration-200 disabled:cursor-progress ${on ? "bg-surface-2" : "hover:bg-surface-2/60"} ${pending && !on ? "opacity-60" : ""}`}
            >
              <span className="min-w-0 flex-1">
                <span lang={value} className="block text-15 font-medium">{nativeName(value)}</span>
                {inCurrent.of(value) !== nativeName(value) && <span className="block text-12 text-muted">{inCurrent.of(value)}</span>}
              </span>
              <span className={`grid size-5 shrink-0 place-items-center rounded-full transition-colors duration-200 ${loading ? "bg-surface-3" : on ? "bg-text text-bg" : "border border-line-strong"}`}>
                {loading ? <BrandBars loading height={12} width={2} gap={1} /> : on && <Check size={12} strokeWidth={3} aria-hidden />}
              </span>
            </button>
          );
        })}
      </div>
      {error && <span role="alert" className="px-3 text-xs text-red">{t("languageSaveError")}</span>}
    </div>
  );
}
