"use client";

import { Plus, X } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { Button, cx, Segmented } from "@/components/ui";
import { TimePicker } from "@/components/ui/Pickers";
import { Select } from "@/components/ui/Select";
import { DEFAULT_SCHEDULE, MAX_BREAKS, overrideEnd, scheduleError, type WorkSchedule } from "@/lib/presence";
import { usePresence, usePresenceActions } from "@/lib/usePresence";
import { WORK_STATUS } from "@/lib/labels";
import { useMe, useStore } from "@/lib/store";
import type { WorkStatus } from "@/lib/types";

const DURATIONS = ["none", "30m", "1h", "2h", "4h", "workday"] as const;
const WEEK = [0, 1, 2, 3, 4, 5, 6];
const labelCls = "text-12 text-muted";
const plus15 = (hhmm: string) => {
  const m = Math.min(+hhmm.slice(0, 2) * 60 + +hhmm.slice(3, 5) + 15, 23 * 60 + 45);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

export function StatusSettings() {
  const t = useTranslations("presence");
  const status = useTranslations("labels.workStatus");
  const format = useFormatter();
  const me = useMe()!;
  const presence = usePresence(me);
  const { setOverride, clearOverride } = usePresenceActions();
  const [duration, setDuration] = useState<(typeof DURATIONS)[number]>("none");
  const base = me.schedule ?? DEFAULT_SCHEDULE;
  const reason = presence.source === "manual"
    ? (presence.manualUntil ? t("manualUntil", { time: format.dateTime(presence.manualUntil, { dateStyle: "medium", timeStyle: "short" }) }) : t("manual"))
    : presence.source === "meeting" ? t(presence.confirmed ? "inMeetingConfirmed" : "inMeetingInvited")
    : presence.source === "schedule" ? t("outsideHours") : t("automatic");

  return (
    <div className="flex flex-col gap-5 p-3">
      <div className="flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-full" style={{ background: `color-mix(in oklab, ${WORK_STATUS[presence.status].color} 18%, transparent)` }}>
          <span className="size-2.5 rounded-full" style={{ background: WORK_STATUS[presence.status].color }} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-15 font-medium">{status(presence.status)}</span>
          <span className="block truncate text-13 text-muted">{reason}</span>
        </span>
        {presence.source === "manual" && <Button variant="ghost" onClick={clearOverride}>{t("resume")}</Button>}
      </div>

      <div className="flex flex-col gap-2.5">
        <Segmented kind="radio" variant="status" label={t("manualStatus")} value={presence.source === "manual" ? presence.status : null}
          onChange={(k) => { if (k) setOverride(k, overrideEnd(duration, Date.now(), base)); }}
          options={(Object.keys(WORK_STATUS) as WorkStatus[]).map((k) => ({ value: k, label: <><span className="size-2 shrink-0 rounded-full" style={{ background: WORK_STATUS[k].color }} />{status(k)}</> }))} />
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <p className="min-w-0 flex-1 text-12 leading-5 text-faint">{t("manualStatusHelp")}</p>
          <div className="flex items-center gap-2">
            <span className={labelCls}>{t("duration")}</span>
            <div className="w-44">
              <Select aria-label={t("duration")} value={duration} onChange={(v) => setDuration(v as typeof duration)} options={DURATIONS.map((d) => ({ value: d, label: t(`duration_${d}`) }))} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function zoneLabel(zone: string) {
  try {
    const offset = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "shortOffset" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value;
    return offset ? `${zone.replace(/_/g, " ")} · ${offset}` : zone;
  } catch { return zone; }
}

export function WorkingHoursSettings() {
  const t = useTranslations("presence");
  const tSettings = useTranslations("settings");
  const locale = useLocale();
  const me = useMe()!;
  const updateMember = useStore((s) => s.updateMember);
  const base = me.schedule ?? DEFAULT_SCHEDULE;
  const [draft, setDraft] = useState<WorkSchedule>(base);
  const [saved, setSaved] = useState(false);
  const error = scheduleError(draft);
  const dirty = JSON.stringify(draft) !== JSON.stringify(base);
  const zones = useMemo(() => {
    let all: string[] = [];
    try { all = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone") ?? []; } catch {   }
    const list = all.includes(draft.timeZone) ? all : [draft.timeZone, ...all];
    return list.map((z) => ({ value: z, label: zoneLabel(z) }));
  }, [draft.timeZone]);
  const dayName = (d: number) => new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2023, 0, 1 + d)));
  const edit = (patch: Partial<WorkSchedule>) => { setSaved(false); setDraft((s) => ({ ...s, ...patch })); };
  const setBreak = (i: number, patch: Partial<{ start: string; end: string }>) => edit({ breaks: draft.breaks.map((x, j) => (j === i ? { ...x, ...patch } : x)) });

  return (
    <form className="flex flex-col gap-5 p-3" onSubmit={(e) => { e.preventDefault(); if (error) return; updateMember(me.id, { schedule: draft }); setSaved(true); }}>
      <p className="text-13 leading-6 text-muted">{t("workingHoursHelp")}</p>

      <div className="flex flex-col gap-2">
        <span className={labelCls}>{t("workingDays")}</span>
        <div role="group" aria-label={t("workingDays")} className="grid grid-cols-7 gap-1 rounded-12 bg-surface-2/70 p-1">
          {WEEK.map((d) => {
            const on = draft.days.includes(d);
            return (
              <button key={d} type="button" aria-pressed={on} onClick={() => edit({ days: on ? draft.days.filter((x) => x !== d) : [...draft.days, d].sort() })}
                className={cx("h-9 min-w-0 truncate rounded-legacy-9 px-1 text-13 transition", on ? "bg-surface font-medium text-text shadow-card" : "text-faint hover:text-text")}>
                {dayName(d)}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_1.6fr]">
        <div className="flex flex-col gap-1.5"><span className={labelCls}>{t("from")}</span><TimePicker aria-label={t("from")} value={draft.start} onChange={(v) => edit({ start: v })} /></div>
        <div className="flex flex-col gap-1.5"><span className={labelCls}>{t("to")}</span><TimePicker aria-label={t("to")} value={draft.end} min={plus15(draft.start)} onChange={(v) => edit({ end: v })} /></div>
        <div className="flex min-w-0 flex-col gap-1.5"><span className={labelCls}>{t("timeZone")}</span><Select searchable searchPlaceholder={tSettings("searchTimeZone")} aria-label={t("timeZone")} value={draft.timeZone} onChange={(v) => edit({ timeZone: v })} options={zones} /></div>
      </div>

      <div className="flex flex-col gap-2">
        <span className={labelCls}>{t("breaks")}</span>
        {draft.breaks.map((b, i) => (
          <div key={i} className="flex items-center gap-2">
            <div className="min-w-0 flex-1"><TimePicker aria-label={t("from")} value={b.start} min={draft.start} max={draft.end} onChange={(v) => setBreak(i, { start: v })} /></div>
            <span className="text-faint">–</span>
            <div className="min-w-0 flex-1"><TimePicker aria-label={t("to")} value={b.end} min={plus15(b.start)} max={draft.end} onChange={(v) => setBreak(i, { end: v })} /></div>
            <button type="button" aria-label={t("removeBreak")} onClick={() => edit({ breaks: draft.breaks.filter((_, j) => j !== i) })} className="grid size-10 shrink-0 place-items-center rounded-10 text-muted hover:bg-surface-2 hover:text-text"><X size={15} /></button>
          </div>
        ))}
        {draft.breaks.length < MAX_BREAKS && (
          <button type="button" onClick={() => edit({ breaks: [...draft.breaks, { start: "12:00", end: "13:00" }] })} className="inline-flex h-9 w-fit items-center gap-1.5 rounded-10 px-2 text-13 text-muted hover:bg-surface-2 hover:text-text"><Plus size={15} /> {t("addBreak")}</button>
        )}
      </div>

      {error && <p role="alert" className="text-12 text-red">{t(`error_${error}`)}</p>}
      <div className="flex flex-wrap items-center gap-2 border-t-[0.5px] border-line pt-4">
        <Button type="submit" variant="solid" disabled={!!error || !dirty}>{t("save")}</Button>
        {dirty && <Button type="button" variant="ghost" onClick={() => setDraft(base)}>{t("discard")}</Button>}
        {!dirty && me.schedule && <Button type="button" variant="ghost" onClick={() => { updateMember(me.id, { schedule: null }); setDraft(DEFAULT_SCHEDULE); setSaved(true); }}>{t("useDefault")}</Button>}
        {saved && !dirty && <span role="status" className="text-12 text-muted">{t("saved")}</span>}
      </div>
    </form>
  );
}
