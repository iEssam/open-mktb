"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { usePathname } from "next/navigation";
import { Logo, Skeleton } from "@/components/ui";
import { firstName } from "@/lib/format";
import { greetingKey, TZ_COOKIE } from "@/lib/greeting";
import { kashida } from "@/lib/typography";

/**
 * Stands in for the app while the workspace data loads. It mirrors the Shell's frame and, on /home,
 * the greeting, using only what the server already knows (the signed-in member and the hour in their
 * time zone), so the first meaningful paint no longer waits for the data reads.
 */
export function ShellPreview({ name, hour }: { name: string; hour: number }) {
  const t = useTranslations("home");
  const sync = useTranslations("sync");
  const locale = useLocale();
  const path = usePathname();
  const [shownHour, setShownHour] = useState(hour);

  useEffect(() => {
    try {
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      document.cookie = `${TZ_COOKIE}=${encodeURIComponent(zone)}; path=/; max-age=31536000; samesite=lax`;
    } catch { /* cookies blocked: the server falls back to a default zone */ }
    setShownHour(new Date().getHours());
  }, []);

  const title = t("greetingName", { greeting: t(greetingKey(shownHour)), name: firstName(name) });
  const home = path === "/home";

  return (
    <div className="min-h-dvh" aria-busy="true">
      <aside aria-hidden className="fixed inset-y-0 start-0 z-nav hidden w-[15rem] flex-col border-e-[0.5px] border-line-strong bg-bg px-3.5 pt-7 pb-4 lg:flex">
        <div className="mb-9 px-2.5"><Logo size={25} /></div>
        <div className="space-y-2">
          {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-9 w-full" />)}
        </div>
      </aside>
      <div className="lg:ps-[15rem]">
        <div aria-hidden className="mx-auto flex h-14 max-w-[84rem] items-center px-4 sm:px-6 lg:px-10 2xl:px-14">
          <div className="lg:hidden"><Logo size={21} /></div>
        </div>
        <main className="mx-auto max-w-[84rem] px-4 pt-1 pb-28 sm:px-6 lg:px-10 lg:pb-16 2xl:px-14">
          <span role="status" className="sr-only">{sync("loadingWorkspace")}</span>
          {home ? (
            <div className="pt-6 pb-8 sm:pt-10">
              <div className="h-[1.3125rem]" />
              <h1 suppressHydrationWarning className="display mt-1 text-36 sm:text-50" style={{ lineHeight: 1.3 }}>
                {locale === "ar" ? kashida(title) : title}
              </h1>
              <Skeleton className="mt-3 h-5 w-64 max-w-full" />
            </div>
          ) : (
            <div className="space-y-4 pt-6">
              <Skeleton className="h-3 w-24 rounded-full" />
              <Skeleton className="h-9 w-2/3 max-w-md rounded-12" />
            </div>
          )}
          <div aria-hidden className="grid gap-3 pt-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: home ? 3 : 6 }, (_, i) => <Skeleton key={i} className="h-28 rounded-20" />)}
          </div>
        </main>
      </div>
    </div>
  );
}

