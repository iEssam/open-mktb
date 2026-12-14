"use client";

import { useFormatter, useTranslations } from "next-intl";
import type { Presence } from "@/lib/presence";

export function PresenceNote({ presence, onResume }: { presence: Presence; onResume: () => void }) {
  const t = useTranslations("presence");
  const format = useFormatter();
  if (presence.source === "manual") {
    const until = presence.manualUntil;
    return (
      <div className="flex items-center justify-between gap-2 px-3 pt-1.5 text-12 text-muted">
        <span className="min-w-0 truncate">{until ? t("manualUntil", { time: format.dateTime(until, { timeStyle: "short" }) }) : t("manual")}</span>
        <button type="button" onClick={onResume} className="shrink-0 font-medium text-text underline-offset-2 hover:underline">{t("resume")}</button>
      </div>
    );
  }
  const text = presence.source === "meeting" ? t(presence.confirmed ? "inMeetingConfirmed" : "inMeetingInvited") : presence.source === "schedule" ? t("outsideHours") : t("automatic");
  return <div className="px-3 pt-1.5 text-12 text-muted">{text}</div>;
}
