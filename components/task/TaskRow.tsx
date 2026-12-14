"use client";

import { AnimatePresence, motion } from "motion/react";
import { Undo2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { projectName } from "@/lib/projectName";
import { Avatar, cx, PointsBadge, ProjectMark, StatusDot, StatusPill } from "@/components/ui";
import { STATUS_ORDER } from "@/lib/labels";
import { daysUntil } from "@/lib/metrics";
import { fmt } from "@/lib/format";
import { useStore } from "@/lib/store";
import { useUI } from "@/lib/ui";
import type { Task, TaskStatus } from "@/lib/types";
import { useTaskMenu } from "./menus";
import { CodeMark } from "./CodeBlock";
import { COLOR, EASE } from "@/lib/design/tokens";
import { MENU_ITEM } from "@/components/ui/MenuItem";
import { SURFACE } from "@/components/ui/surface";

export const UNDO_MS = 3000;

export function DueLabel({ date, done }: { date: string | null; done?: boolean }) {
  const t = useTranslations("task");
  const locale = useLocale();
  if (!date || done) return null;
  const d = daysUntil(date);
  const text = d < 0 ? t("overdue", { n: -d }) : d === 0 ? t("today") : d === 1 ? t("tomorrow") : fmt(date, "EEEE d MMMM", locale);
  const color = d < 0 ? "var(--red)" : d === 0 ? "color-mix(in oklab, var(--yellow) 70%, var(--text))" : "var(--muted)";
  return (
    <span className="text-12 font-medium whitespace-nowrap" style={{ color }}>
      {text}
    </span>
  );
}

export function StatusMenu({ status, onChange, compact }: { status: TaskStatus; onChange: (s: TaskStatus) => void; compact?: boolean }) {
  const t = useTranslations("labels.taskStatus");
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [open]);
  return (
    <span ref={ref} className="relative" onClick={(e) => e.stopPropagation()}>
      <StatusPill status={status} compact={compact} onClick={() => setOpen((o) => !o)} className={compact ? "max-sm:p-2" : undefined} />
      <AnimatePresence>
        {open && (
          <motion.span
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: EASE.outQuint }}
            className={cx(SURFACE.menu, "absolute end-0 top-full z-sticky mt-1 block w-44")}
          >
            {STATUS_ORDER.map((st) => (
              <button
                key={st}
                onClick={() => {
                  onChange(st);
                  setOpen(false);
                }}
                className={cx(MENU_ITEM.status, st === status && "bg-surface-2")}
              >
                <StatusDot status={st} size={9} /> {t(st)}
              </button>
            ))}
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
}

function useDeferredComplete(task: Task) {
  const setStatus = useStore((s) => s.setStatus);
  const [pending, setPending] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRef = useRef(false);

  const commit = useCallback(() => {
    if (!pendingRef.current) return;
    pendingRef.current = false;
    timer.current && clearTimeout(timer.current);
    setStatus(task.id, "done");
  }, [setStatus, task.id]);

  const start = () => {
    pendingRef.current = true;
    setPending(true);
    timer.current = setTimeout(commit, UNDO_MS);
  };
  const cancel = () => {
    pendingRef.current = false;
    timer.current && clearTimeout(timer.current);
    setPending(false);
  };

  useEffect(() => () => commit(), [commit]);
  return { pending, start, cancel };
}

export function CompleteCircle({ done, blocked, pending, onClick }: { done: boolean; blocked?: boolean; pending: boolean; onClick: () => void }) {
  const t = useTranslations("task");
  const filled = done || pending;
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className="relative flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full transition hover:scale-105"
      style={{ boxShadow: filled ? "none" : `inset 0 0 0 1.5px ${blocked ? "var(--red)" : "var(--line-strong)"}`, background: filled ? "var(--green)" : "transparent" }}
      aria-label={pending ? t("undo") : done ? t("reopen") : t("complete")}
    >
      {filled && (
        <motion.svg initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={COLOR.white} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
          <motion.path d="M5 12.5l4.5 4.5L19 7.5" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.3 }} />
        </motion.svg>
      )}
      {pending && (
        <svg className="pointer-events-none absolute -inset-[5px] -rotate-90" viewBox="0 0 32 32">
          <motion.circle
            cx="16"
            cy="16"
            r="14.5"
            fill="none"
            stroke="var(--green)"
            strokeWidth="1.5"
            strokeLinecap="round"
            initial={{ pathLength: 1 }}
            animate={{ pathLength: 0 }}
            transition={{ duration: UNDO_MS / 1000, ease: "linear" }}
          />
        </svg>
      )}
    </button>
  );
}

export function TaskRow({ task, showProject = true, showAssignee = false, calm = false }: { task: Task; showProject?: boolean; showAssignee?: boolean; calm?: boolean }) {
  const common = useTranslations("common");
  const t = useTranslations("task");
  const openTask = useUI((s) => s.openTask);
  const setStatus = useStore((s) => s.setStatus);
  const project = useStore((s) => s.projects.find((p) => p.id === task.projectId));
  const assignee = useStore((s) => s.members.find((m) => m.id === task.assigneeId));
  const done = task.status === "done";
  const { pending, start, cancel } = useDeferredComplete(task);
  const taskMenu = useTaskMenu();
  const struck = done || pending;

  return (
    <motion.div
      layout
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, height: 0, transition: { duration: 0.25 } }}
      onClick={() => openTask(task.id)}
      onContextMenu={taskMenu(task)}
      className="group relative flex cursor-pointer items-center gap-3.5 rounded-14 px-3 py-3 transition-colors hover:bg-surface-2/70 sm:px-4"
    >
      <CompleteCircle done={done} blocked={task.status === "blocked"} pending={pending} onClick={() => (pending ? cancel() : done ? setStatus(task.id, "doing") : start())} />
      <div className="min-w-0 flex-1">
        <div className="relative inline-block max-w-full">
          <span className={cx("block truncate text-15 font-medium transition-colors duration-300", struck && "text-muted")}>{task.title}</span>
          <motion.span
            className="absolute inset-x-0 top-1/2 h-px bg-faint rtl:origin-right ltr:origin-left"
            initial={false}
            animate={{ scaleX: struck ? 1 : 0 }}
            transition={{ duration: struck ? 0.35 : 0.2, ease: EASE.outQuint }}
          />
        </div>
        <div className="mt-0.5 flex min-w-0 items-center gap-2 text-12 whitespace-nowrap text-muted">
          {showProject && project && (
            <span className="flex min-w-0 items-center gap-1.5 truncate">
              <ProjectMark project={project} size={14} /> {projectName(project, common("lockedProject"))}
            </span>
          )}
          {!calm && <span className="num text-faint max-sm:hidden">{task.key}</span>}
          <CodeMark task={task} />
          <DueLabel date={task.dueDate} done={struck} />
        </div>
      </div>
      <AnimatePresence mode="wait" initial={false}>
        {pending ? (
          <motion.button
            key="undo"
            initial={{ opacity: 0, x: -6 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -6 }}
            onClick={(e) => {
              e.stopPropagation();
              cancel();
            }}
            className="flex items-center gap-1.5 rounded-legacy-9 px-2.5 py-1 text-13 font-medium text-blue hover:bg-blue/10"
          >
            <Undo2 size={14} strokeWidth={2} className="ltr:scale-x-[-1]" /> {t("undo")}
          </motion.button>
        ) : (
          <motion.div key="meta" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex items-center gap-2.5">
            {showAssignee && (assignee ? <Avatar member={assignee} size={24} /> : <span className="text-12 text-faint">{t("unassigned")}</span>)}
            {!calm && <PointsBadge points={task.points} className="max-sm:!hidden" />}
            {(!calm || task.status !== "todo") && <StatusMenu status={task.status} compact onChange={(st) => setStatus(task.id, st)} />}
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
