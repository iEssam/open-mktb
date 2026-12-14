"use client";

import { useRef, useState, type ReactNode, type RefObject } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, ChevronDown, Copy, GitBranch, Hand, UserRound } from "lucide-react";
import { useTranslations } from "next-intl";
import { Avatar, cx, PlateNumber, PointsBadge } from "@/components/ui";
import { Popover } from "@/components/ui/Pickers";
import { branchName } from "@/lib/integrations/gitlab";
import { BRAND } from "@/lib/labels";
import { roleIn } from "@/lib/roles";
import { useStore } from "@/lib/store";
import { useUI } from "@/lib/ui";
import { POINTS, type Member, type Project, type Task } from "@/lib/types";
import { useShallow } from "zustand/react/shallow";
import { EASE } from "@/lib/design/tokens";
import { MENU_ITEM, MENU_TONE } from "@/components/ui/MenuItem";

const chip =
  "inline-flex h-9 min-w-0 items-center gap-1.5 rounded-full bg-surface-2 ps-1 pe-3 text-13 font-medium transition hover:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue/40";

export function QuickActionsBar({ task, project, team, assignee, children }: { task: Task; project: Project; team: Member[]; assignee?: Member; children: ReactNode }) {
  const t = useTranslations("taskSheet");
  const [open, setOpen] = useState(false);
  const panelId = `task-details-${task.id}`;
  return (
    <section
      aria-label={t("quickActions")}
      className="relative -mx-6 -mt-6 rounded-b-24 shadow-[0_1px_0_var(--line)]"
      style={{ background: `color-mix(in oklab, ${BRAND[project.color].bg} 8%, var(--surface))` }}
    >
      <div className="flex items-center gap-2 px-4 py-2.5">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <WeightAction task={task} />
          <AssigneeAction task={task} project={project} team={team} assignee={assignee} />
          {task.status !== "done" && <BranchAction task={task} />}
        </div>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls={panelId}
          aria-label={open ? t("lessDetails") : t("moreDetails")}
          title={open ? t("lessDetails") : t("moreDetails")}
          className="flex size-9 shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-surface-2 hover:text-text"
        >
          <ChevronDown size={18} className={cx("transition-transform duration-200", open && "rotate-180")} />
        </button>
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            id={panelId}
            key="details"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: EASE.outQuint }}
            className="overflow-hidden"
          >
            <div className="space-y-4 border-t border-line px-4 pt-4 pb-5">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

function usePopover(): [RefObject<HTMLButtonElement | null>, boolean, (v: boolean | ((o: boolean) => boolean)) => void] {
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return [ref, open, setOpen];
}

function WeightAction({ task }: { task: Task }) {
  const t = useTranslations("taskSheet");
  const setPoints = useStore((s) => s.setPoints);
  const [btn, open, setOpen] = usePopover();
  const label = task.points ? t("weightValue", { n: task.points }) : t("noWeight");
  return (
    <>
      <button ref={btn} type="button" aria-haspopup="dialog" aria-expanded={open} aria-label={`${t("weight")}: ${label}`} title={t("weight")} onClick={() => setOpen((o) => !o)} className={cx(chip, open && "ring-2 ring-blue/30", !task.points && "text-muted")}>
        <PointsBadge points={task.points} size={28} />
        <span className="truncate">{label}</span>
      </button>
      <Popover anchor={btn} open={open} onClose={() => setOpen(false)} width={260} height={124} label={t("weight")}>
        <div role="group" aria-label={t("weight")}>
          <div className="px-1 pb-2 text-12 font-medium text-muted">{t("weight")}</div>
          <div className="grid grid-cols-6 justify-items-center gap-1">
            {POINTS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => {
                  setPoints(task.id, task.points === p ? null : p);
                  setOpen(false);
                }}
                className={cx("rounded-full transition hover:-translate-y-0.5", task.points && task.points !== p && "opacity-45 hover:opacity-100")}
                aria-label={t("weightValue", { n: p })}
                aria-pressed={task.points === p}
              >
                <PlateNumber value={p} size={36} active={task.points === p} />
              </button>
            ))}
          </div>
          {task.points && (
            <button type="button" onClick={() => { setPoints(task.id, null); setOpen(false); }} className="mt-2 w-full rounded-10 px-2 py-1.5 text-start text-13 text-muted hover:bg-surface-2 hover:text-text">
              {t("noWeight")}
            </button>
          )}
        </div>
      </Popover>
    </>
  );
}

function AssigneeAction({ task, project, team, assignee }: { task: Task; project: Project; team: Member[]; assignee?: Member }) {
  const t = useTranslations("taskSheet");
  const s = useStore(useShallow((st) => ({ assign: st.assign, take: st.take })));
  const say = useUI((u) => u.say);
  const [btn, open, setOpen] = usePopover();
  const devs = team.filter((m) => roleIn(project, m.id) === "developer");
  const row = MENU_ITEM.row;
  return (
    <>
      <button ref={btn} type="button" aria-haspopup="dialog" aria-expanded={open} aria-label={`${t("assignee")}: ${assignee?.name ?? t("unassigned")}`} title={t("assignee")} onClick={() => setOpen((o) => !o)} className={cx(chip, open && "ring-2 ring-blue/30", !assignee && "text-muted")}>
        {assignee ? (
          <Avatar member={assignee} size={28} />
        ) : (
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full border border-dashed border-line-strong">
            <UserRound size={14} />
          </span>
        )}
        <span className="truncate">{assignee ? assignee.name.split(" ")[0] : t("unassigned")}</span>
      </button>
      <Popover anchor={btn} open={open} onClose={() => setOpen(false)} width={240} height={320} scrollable label={t("assignee")}>
        <div className="space-y-0.5">
          {!assignee && (
            <button
              type="button"
              onClick={() => {
                s.take(task.id);
                say(t("taken"));
                setOpen(false);
              }}
              className={cx(row, "bg-text font-medium text-bg hover:opacity-90")}
            >
              <span className="flex size-6 items-center justify-center"><Hand size={15} /></span> {t("take")}
            </button>
          )}
          {devs.map((m) => (
            <button
              key={m.id}
              type="button"
              aria-pressed={m.id === task.assigneeId}
              onClick={() => {
                if (m.id !== task.assigneeId) s.assign(task.id, m.id);
                setOpen(false);
              }}
              className={cx(row, m.id === task.assigneeId ? "bg-surface-2 font-medium" : "hover:bg-surface-2")}
            >
              <Avatar member={m} size={24} />
              <span className="min-w-0 flex-1 truncate">{m.name}</span>
              {m.id === task.assigneeId && <Check size={14} className="shrink-0 text-blue" strokeWidth={2.4} />}
            </button>
          ))}
          {assignee && (
            <button
              type="button"
              onClick={() => {
                s.assign(task.id, null);
                setOpen(false);
              }}
              className={cx(row, MENU_TONE.muted)}
            >
              <span className="flex size-6 items-center justify-center"><UserRound size={14} /></span> {t("unassigned")}
            </button>
          )}
        </div>
      </Popover>
    </>
  );
}

function BranchAction({ task }: { task: Task }) {
  const t = useTranslations("codeStatus");
  const [copied, setCopied] = useState(false);
  const name = branchName(task);
  return (
    <button
      type="button"
      onClick={() => {
        navigator.clipboard?.writeText(name).catch(() => {});
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }}
      title={copied ? t("branchCopied") : t("copyBranch")}
      aria-label={`${t("copyBranch")}: ${name}`}
      className={cx(chip, "group ps-3")}
    >
      <GitBranch size={14} strokeWidth={1.8} className="shrink-0 text-muted" />
      <span dir="ltr" className="num truncate text-12">{name}</span>
      {copied ? <Check size={14} className="shrink-0 text-green" strokeWidth={2.4} /> : <Copy size={13} className="shrink-0 text-faint transition group-hover:text-text" />}
      <span role="status" className="sr-only">{copied ? t("branchCopied") : ""}</span>
    </button>
  );
}
