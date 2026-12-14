"use client";

import { AnimatePresence } from "motion/react";
import { AlertTriangle, ArrowLeft, ChevronDown, Hand, PartyPopper } from "lucide-react";
import { useId, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Card, Empty, SectionTitle, StatusDot } from "@/components/ui";
import { CurvedScrollbar } from "@/components/ui/CurvedScrollbar";
import { LoadingMore, LoadingRows } from "@/components/ui/LoadingFeedback";
import { useFullyLoaded } from "@/lib/data/loadState";
import { TaskRow } from "@/components/task/TaskRow";
import { UnclaimedPanel } from "@/components/task/UnclaimedPanel";
import { AwayRow, useWhileAway } from "./shared";
import { daysUntil } from "@/lib/metrics";
import { useMe, useStore } from "@/lib/store";
import { useUI } from "@/lib/ui";
import type { Project } from "@/lib/types";


export function useDeveloperData(developing: Project[]) {
  const me = useMe()!;
  const tasks = useStore((s) => s.tasks);
  const sprints = useStore((s) => s.sprints);
  const activeIds = useMemo(() => new Set(sprints.filter((s) => s.status === "active").map((s) => s.id)), [sprints]);
  const inScope = (t: (typeof tasks)[number]) => !!t.sprintId && activeIds.has(t.sprintId) && developing.some((p) => p.id === t.projectId);

  const mine = tasks.filter((t) => t.assigneeId === me.id && inScope(t));
  const open = mine
    .filter((t) => t.status !== "done")
    .sort((a, b) => {
      const rank = (t: typeof a) => (t.status === "blocked" ? 0 : t.dueDate && daysUntil(t.dueDate) <= 0 ? 1 : t.status === "doing" ? 2 : t.status === "review" ? 3 : 4);
      return rank(a) - rank(b) || (a.dueDate ?? "9").localeCompare(b.dueDate ?? "9");
    });
  return {
    mine,
    open,
    done: mine.filter((t) => t.status === "done"),
    blocked: open.filter((t) => t.status === "blocked"),
    today: open.filter((t) => t.dueDate && daysUntil(t.dueDate) <= 0),
    unclaimed: tasks.filter((t) => !t.assigneeId && t.status !== "done" && inScope(t)),
  };
}
export type DevData = ReturnType<typeof useDeveloperData>;

export function BlockedAlert({ tasks }: { tasks: DevData["blocked"] }) {
  const tr = useTranslations("home");
  const openTask = useUI((s) => s.openTask);
  if (tasks.length === 0) return null;
  return (
    <div className="space-y-1.5 rounded-20 p-1.5" style={{ background: "color-mix(in oklab, var(--red) 12%, var(--surface))", boxShadow: "inset 0 0 0 0.5px color-mix(in oklab, var(--red) 35%, transparent)" }}>
      {tasks.slice(0, 3).map((t) => (
        <button key={t.id} onClick={() => openTask(t.id)} className="group flex w-full items-center gap-3 rounded-14 px-3 py-2.5 text-start transition hover:bg-red/10">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-red text-white">
            <AlertTriangle size={16} strokeWidth={2} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-15 font-medium">{t.title}</span>
            <span className="block text-12 text-muted">{tr("blockedHelp")}</span>
          </span>
          <ArrowLeft size={16} className="text-faint transition ltr:rotate-180 rtl:group-hover:-translate-x-0.5 ltr:group-hover:translate-x-0.5 group-hover:text-text" />
        </button>
      ))}
    </div>
  );
}

export function NeedsYou() {
  const t = useTranslations("home");
  const full = useFullyLoaded();
  const { items } = useWhileAway();
  const list = items.filter((i) => i.action).slice(0, 3);
  if (full && list.length === 0) return null;
  return (
    <section>
      <SectionTitle eyebrow={t("waitingForYou")} title={t("needsAction")} action={!full && list.length > 0 ? <LoadingMore label={t("loadingAttention")} /> : undefined} />
      <Card className="!p-1.5">
        {list.map((it) => (
          <AwayRow key={it.id} item={it} />
        ))}
        {!full && list.length === 0 && <LoadingRows label={t("loadingAttention")} count={1} />}
      </Card>
    </section>
  );
}

const HOME_TASKS = 4;

export function MyTasks({ data, projects, fit }: { data: DevData; projects: Project[]; fit?: boolean }) {
  const t = useTranslations("home");
  const { open, done, unclaimed } = data;
  const [showDone, setShowDone] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const hidden = Math.max(0, open.length - HOME_TASKS);
  const visible = showAll ? open : open.slice(0, HOME_TASKS);
  const viewportRef = useRef<HTMLDivElement>(null);
  const viewportId = useId();
  return (
    <>
      <Card className={`relative min-w-0 !p-2.5 sm:!p-3 ${fit ? "xl:flex xl:min-h-0 xl:flex-initial xl:flex-col xl:overflow-hidden" : ""}`}>
        <div
          ref={viewportRef}
          id={viewportId}
          className={fit ? "card-scroll min-w-0 xl:min-h-0 xl:flex-1 xl:overflow-y-auto" : undefined}
          role={fit ? "region" : undefined}
          aria-label={fit ? t("myTasks") : undefined}
          tabIndex={fit ? 0 : undefined}
        >
          <div>
            <div className="px-3 pt-2">
              <SectionTitle
                eyebrow={open.length ? t("taskCount", { n: open.length }) : undefined}
                title={t("myTasks")}
                action={
                  unclaimed.length > 0 && (
                    <button
                      onClick={() => setClaiming(true)}
                      className="group mb-1 flex items-center gap-2 rounded-legacy-11 bg-surface-2 py-1.5 ps-2.5 pe-1.5 text-13 font-medium text-muted transition hover:bg-surface-3 hover:text-text"
                      title={t("unassignedTitle")}
                    >
                      <Hand size={15} strokeWidth={1.8} className="transition group-hover:-rotate-12" />
                      {t("unassigned")}
                      <span className="num flex h-5 min-w-5 items-center justify-center rounded-legacy-7 bg-blue px-1 text-legacy-0.72 text-white">{unclaimed.length}</span>
                    </button>
                  )
                }
              />
            </div>
            {open.length === 0 ? (
              <Empty icon={PartyPopper} title={t("noOpen")} text={t("noOpenText")} />
            ) : (
              <AnimatePresence initial={false}>
                {visible.map((t) => (
                  <TaskRow key={t.id} task={t} calm />
                ))}
              </AnimatePresence>
            )}
            {hidden > 0 && (
              <button
                type="button"
                onClick={() => setShowAll((v) => !v)}
                aria-expanded={showAll}
                className="mx-1 mt-1 flex w-[calc(100%-0.5rem)] items-center justify-center gap-1.5 rounded-legacy-11 bg-surface-2 py-2 text-13 font-medium text-muted transition hover:bg-surface-3 hover:text-text"
              >
                <ChevronDown size={15} className={showAll ? "rotate-180 transition" : "transition"} />
                {showAll ? t("showLess") : t("showMore", { n: hidden })}
              </button>
            )}
            {done.length > 0 && (
              <>
                <button type="button" onClick={() => setShowDone((v) => !v)} aria-expanded={showDone} className="mt-1 flex items-center gap-1.5 px-4 py-2 text-13 text-muted hover:text-text">
                  <ChevronDown size={15} className={showDone ? "rotate-180 transition" : "transition"} />
                  <StatusDot status="done" size={8} /> {t("completed", { n: done.length })}
                </button>
                {showDone && done.map((t) => <TaskRow key={t.id} task={t} calm />)}
              </>
            )}
          </div>
        </div>
        {fit && <CurvedScrollbar viewportRef={viewportRef} controls={viewportId} />}
      </Card>

      <AnimatePresence>{claiming && <UnclaimedPanel tasks={unclaimed} projects={projects} onClose={() => setClaiming(false)} />}</AnimatePresence>
    </>
  );
}
