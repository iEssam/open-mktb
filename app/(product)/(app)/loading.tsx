"use client";
import { useTranslations } from "next-intl";
export default function Loading() {
  const t = useTranslations("routeStates");
  return (
    <div role="progressbar" aria-label={t("loading")} className="motion-safe:animate-pulse space-y-4 pt-6">
      <div className="h-3 w-24 rounded-full bg-surface-2" />
      <div className="h-9 w-2/3 max-w-md rounded-12 bg-surface-2" />
      <div className="grid gap-3 pt-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="h-28 rounded-20 bg-surface-2" />
        ))}
      </div>
    </div>
  );
}
