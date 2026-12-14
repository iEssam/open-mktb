"use client";

import { isComposingKey } from "@/lib/keyboard";

import { useSprintFormatter } from "@/lib/useSprintFormatter";
import { AnimatePresence, motion } from "motion/react";
import { AlertCircle, ArrowUpRight, CalendarDays, ClipboardList, FileUp, Layers, Minus, Sparkles, Trash2, UserRound, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Avatar, Button, cx, Empty, PlateNumber, Segmented } from "@/components/ui";
import { PrepWrite } from "./PrepWrite";
import { Checkbox, FilterChip, MenuButton, Sep } from "./prepParts";
import { DatePicker } from "@/components/ui/Pickers";
import { PokerModal } from "@/components/planning/Poker";
import { sortByRank } from "@/lib/domain/rank";
import { useTextLimit } from "@/components/ui/useTextLimit";
import { firstName } from "@/lib/format";
import { capacityOf, sum } from "@/lib/metrics";
import { roleIn } from "@/lib/roles";
import { useStore } from "@/lib/store";
import { useUI } from "@/lib/ui";
import { POINTS, type Member, type Points, type Project, type Sprint, type Task } from "@/lib/types";
import { useShallow } from "zustand/react/shallow";
import { EASE, SPRING } from "@/lib/design/tokens";
import { SURFACE } from "@/components/ui/surface";

type Target = { id: string | null; label: string; short: string };
type Filter = "all" | "unweighted" | "unassigned";

type Mode = "write" | "manage";

export function Prep({ project, onImport }: { project: Project; onImport: () => void }) {
  const t = useTranslations("prep");
  const [mode, setMode] = useState<Mode>("write");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented label={t("mode")} value={mode} onChange={setMode} options={[{ value: "write", label: t("write") }, { value: "manage", label: t("manage") }]} />
        <p className="text-12 text-faint">{t(mode === "write" ? "writeHelp" : "manageHelp")}</p>
      </div>
      {mode === "write" ? <PrepWrite project={project} onImport={onImport} /> : <PrepManage project={project} onImport={onImport} />}
    </div>
  );
}

function PrepManage({ project, onImport }: { project: Project; onImport: () => void }) {
  const t = useTranslations("prep");
  const { sprintName, sprintLabel } = useSprintFormatter();
  const { tasks, sprints, members } = useStore(useShallow((s) => ({ tasks: s.tasks, sprints: s.sprints, members: s.members })));
  const active = sprints.find((s) => s.projectId === project.id && s.status === "active");
  const planning = sprints.find((s) => s.projectId === project.id && s.status === "planning");
  const team = members.filter((m) => project.memberIds.includes(m.id));
  const devs = team.filter((m) => roleIn(project, m.id) === "developer");

  const targets: Target[] = [
    { id: null, label: t("backlog"), short: t("backlog") },
    ...(planning ? [{ id: planning.id, label: t("upcomingLabel", {sprint: sprintLabel(planning)}), short: sprintName(planning.number) }] : []),
    ...(active ? [{ id: active.id, label: t("currentLabel", {sprint: sprintLabel(active)}), short: sprintName(active.number) }] : []),
  ];
  const [scope, setScope] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const lastClicked = useRef<number | null>(null);

  const open = tasks.filter((t) => t.projectId === project.id && t.status !== "done");
  const scoped = open.filter((t) => t.sprintId === scope);
  const inScope = scope === null ? sortByRank(scoped) : scoped.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.key.localeCompare(a.key, undefined, { numeric: true }));
  const rows = inScope.filter((t) => (filter === "unweighted" ? !t.points : filter === "unassigned" ? !t.assigneeId : true));
  const countIn = (id: string | null) => open.filter((t) => t.sprintId === id).length;

  useEffect(() => { setSelected(new Set()); lastClicked.current = null; }, [scope, filter]);

  const toggle = (i: number, shift: boolean) => {
    const id = rows[i].id;
    const from = lastClicked.current;
    setSelected((prev) => {
      const next = new Set(prev);
      if (shift && from !== null) {
        const [a, b] = [Math.min(from, i), Math.max(from, i)];
        const on = !prev.has(id);
        for (let k = a; k <= b; k++) on ? next.add(rows[k].id) : next.delete(rows[k].id);
      } else if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    lastClicked.current = i;
  };
  const allOn = rows.length > 0 && rows.every((t) => selected.has(t.id));
  const someOn = rows.some((t) => selected.has(t.id));

  return (
    <div className="space-y-4">
      <FitMeter project={project} active={active} planning={planning} devs={devs} />

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented label={t("scope")} value={scope} onChange={setScope} options={targets.map((t) => ({ value: t.id, label: t.label, count: countIn(t.id) }))} />
          <FilterChip on={filter === "unweighted"} onClick={() => setFilter(filter === "unweighted" ? "all" : "unweighted")} count={inScope.filter((t) => !t.points).length}>{t("unweighted")}</FilterChip>
          <FilterChip on={filter === "unassigned"} onClick={() => setFilter(filter === "unassigned" ? "all" : "unassigned")} count={inScope.filter((t) => !t.assigneeId).length}>{t("unassigned")}</FilterChip>
        </div>
        <Button variant="ghost" className="!h-8" onClick={onImport}>
          <FileUp size={15} /> {t("importJira")}
        </Button>
      </div>

      {rows.length === 0 ? (
        <div className="rounded-20 border-[0.5px] border-dashed border-line-strong py-10">
          <Empty icon={ClipboardList} title={t(filter === "all" ? "empty" : "noMatches")} text={t(filter === "all" ? "emptyHelp" : "noMatchesHelp")} />
        </div>
      ) : (
        <div className={cx(SURFACE.card, "overflow-hidden")} role="table" aria-label={t("table")}>
          <div role="row" className="hidden items-center gap-2 border-b-[0.5px] border-line px-3 py-2 text-11 font-medium text-faint sm:grid sm:grid-cols-[28px_64px_minmax(0,1fr)_56px_140px_128px_112px_32px]">
            <span role="columnheader">
              <Checkbox checked={allOn} mixed={!allOn && someOn} onChange={() => setSelected(allOn ? new Set() : new Set(rows.map((t) => t.id)))} label={t("selectAll")} />
            </span>
            <span role="columnheader">{t("key")}</span>
            <span role="columnheader">{t("task")}</span>
            <span role="columnheader">{t("weight")}</span>
            <span role="columnheader">{t("assignee")}</span>
            <span role="columnheader">{t("dueDate")}</span>
            <span role="columnheader">{t("destination")}</span>
            <span />
          </div>
          <div data-prep-rows>
            {rows.map((t, i) => (
              <PrepRow key={t.id} task={t} index={i} devs={devs} targets={targets} selected={selected.has(t.id)} onToggle={(shift) => toggle(i, shift)} />
            ))}
          </div>
        </div>
      )}
      <p className="hidden text-12 text-faint sm:block">{t("keyboardHelp")}</p>

      <BulkBar project={project} ids={[...selected]} devs={devs} targets={targets} onDone={() => setSelected(new Set())} />
      <PokerModal />
    </div>
  );
}


function FitMeter({ project, active, planning, devs }: { project: Project; active?: Sprint; planning?: Sprint; devs: Member[] }) {
  const t = useTranslations("prep");
  const { sprintLabel } = useSprintFormatter();
  const tasks = useStore((s) => s.tasks);
  const sprint = planning ?? active;
  const backlog = tasks.filter((t) => t.projectId === project.id && !t.sprintId && t.status !== "done");
  if (!sprint) {
    return (
      <div className={cx(SURFACE.card, "flex flex-wrap items-center gap-x-6 gap-y-2 p-4")}>
        <div className="display text-18">{t("backlogSummary", {n: backlog.length, points: sum(backlog)})}</div>
        <span className="text-13 text-muted">{t("noSprintHelp")}</span>
      </div>
    );
  }
  const planned = tasks.filter((t) => t.sprintId === sprint.id && t.status !== "done");
  const carry = planning && active ? tasks.filter((t) => t.sprintId === active.id && t.status !== "done") : [];
  const load = sum(planned) + sum(carry);
  const capacity = devs.reduce((a, m) => a + capacityOf(sprint, m), 0);
  const over = load > capacity;
  const pct = capacity ? Math.min(100, (load / capacity) * 100) : load ? 100 : 0;
  const carryPct = capacity ? Math.min(pct, (sum(carry) / capacity) * 100) : 0;
  const unweighted = planned.filter((t) => !t.points).length;
  const left = capacity - load;

  return (
    <div className={cx(SURFACE.card, "p-4")}>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div>
          <div className="eyebrow text-muted">{t(planning ? "upcomingSprint" : "currentSprint")}</div>
          <div className="display text-20 leading-tight">{sprintLabel(sprint)}</div>
        </div>
        <div className="num flex items-baseline gap-1.5">
          <span className={cx("text-32 leading-none font-light", over && "font-bold text-red")}>{load}</span>
          <span className="text-15 text-faint">/ {capacity}</span>
          <span className="text-12 text-muted">{t("points")}</span>
        </div>
      </div>
      <div className="relative mt-3 h-2 overflow-hidden rounded-full bg-surface-3" aria-hidden>
        <motion.span className="absolute inset-y-0 start-0 rounded-full" style={{ background: over ? "var(--red)" : "var(--blue)" }} initial={false} animate={{ width: `${pct}%` }} transition={{ duration: 0.6, ease: EASE.outQuint }} />
        {carryPct > 0 && <motion.span className="absolute inset-y-0 start-0 rounded-full bg-text/25" initial={false} animate={{ width: `${carryPct}%` }} transition={{ duration: 0.6 }} />}
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-12">
        <span className={cx("font-medium", over ? "text-red" : left === 0 ? "text-green" : "text-muted")}>
          {capacity === 0 ? t("noCapacity") : over ? t("overCapacity", {n: load - capacity}) : left === 0 ? t("atCapacity") : t("remainingCapacity", {n: left})}
        </span>
        {carry.length > 0 && active && <span className="text-faint">{t("carry", {n: sum(carry), sprint: sprintLabel(active)})}</span>}
        {unweighted > 0 && (
          <span className="inline-flex items-center gap-1 text-yellow">
            <AlertCircle size={13} /> {t("unweightedCount", {n: unweighted})}
          </span>
        )}
        {planning && (
          <Link href={`/projects/${project.id}/planning`} className="ms-auto inline-flex items-center gap-1 font-medium text-blue hover:underline">
            <CalendarDays size={13} aria-hidden="true" /> {t("planSprint", {sprint: sprintLabel(planning)})}
          </Link>
        )}
      </div>
    </div>
  );
}


function PrepRow({ task, index, devs, targets, selected, onToggle }: { task: Task; index: number; devs: Member[]; targets: Target[]; selected: boolean; onToggle: (shift: boolean) => void }) {
  const limits = useTextLimit();
  const t = useTranslations("prep");
  const { members, updateTask, setPoints, assign, moveToSprint, openPoker } = useStore(useShallow((s) => ({ members: s.members, updateTask: s.updateTask, setPoints: s.setPoints, assign: s.assign, moveToSprint: s.moveToSprint, openPoker: s.openPoker })));
  const openTask = useUI((u) => u.openTask);
  const who = members.find((m) => m.id === task.assigneeId);
  const dest = targets.find((t) => t.id === task.sprintId);

  const focusRow = (i: number) => {
    const el = document.querySelector<HTMLInputElement>(`[data-prep-title="${i}"]`);
    if (el) { el.focus(); el.select(); }
  };

  return (
    <div
      role="row"
      aria-selected={selected}
      className={cx(
        "group flex flex-wrap items-center gap-x-2 gap-y-1.5 border-b-[0.5px] border-line px-3 py-2 transition-colors last:border-b-0 sm:grid sm:grid-cols-[28px_64px_minmax(0,1fr)_56px_140px_128px_112px_32px]",
        selected ? "bg-blue/[0.07]" : "hover:bg-surface-2/50",
      )}
    >
      <span role="cell"><Checkbox checked={selected} onChange={(shift) => onToggle(shift)} label={t("selectTask", {title: task.title})} /></span>
      <span role="cell" className="num hidden text-12 text-faint sm:block" dir="ltr">{task.key}</span>
      <span role="cell" className="min-w-0 flex-1 basis-[calc(100%-2.5rem)] sm:basis-auto">
        <input
          key={task.title}
          dir="auto"
          data-prep-title={index}
          defaultValue={task.title}
          {...limits.bind("taskTitle")}
          aria-label={t("taskTitle")}
          onBlur={(e) => {
            const v = e.target.value.trim();
            if (e.target.value === task.title || limits.reject("taskTitle", v, task.title)) return;
            if (v && v !== task.title) updateTask(task.id, { title: v });
            else e.target.value = task.title;
          }}
          onKeyDown={(e) => {
            if (isComposingKey(e.nativeEvent)) return;
            const el = e.currentTarget;
            if (e.key === "Enter") { e.preventDefault(); el.blur(); focusRow(index + 1); }
            else if (e.key === "Escape") { el.value = task.title; el.blur(); }
            else if (e.key === "ArrowDown") { e.preventDefault(); focusRow(index + 1); }
            else if (e.key === "ArrowUp") { e.preventDefault(); focusRow(index - 1); }
          }}
          className="w-full truncate rounded-8 bg-transparent px-2 py-1 text-14 !outline-none transition hover:bg-surface-2 focus:bg-surface-2 focus:ring-2 focus:ring-blue/30"
        />
      </span>
      <div className="flex flex-1 basis-full items-center gap-1.5 ps-8 sm:contents">
        <span role="cell">
          <MenuButton
            label={t("weight")}
            width={232}
            trigger={task.points ? <PlateNumber value={task.points} size={26} active /> : <span className="grid size-[26px] place-items-center rounded-full border border-dashed border-line-strong text-faint"><Minus size={12} /></span>}
            triggerClass="rounded-full p-0.5 hover:bg-surface-2"
            custom={(close) => (
              <div className="space-y-2 p-1">
                <div className="flex flex-wrap justify-center gap-1.5">
                  {POINTS.map((p) => (
                    <button key={p} type="button" aria-label={t("weightValue", {n:p})} aria-pressed={task.points === p} onClick={() => { setPoints(task.id, task.points === p ? null : p); close(); }} className={cx("rounded-full transition hover:-translate-y-0.5", task.points && task.points !== p && "opacity-45 hover:opacity-100")}>
                      <PlateNumber value={p} size={32} active={task.points === p} />
                    </button>
                  ))}
                </div>
                <div className="flex justify-between border-t-[0.5px] border-line pt-1.5">
                  <button type="button" onClick={() => { openPoker(task.id); close(); }} className="inline-flex items-center gap-1 rounded-8 px-2 py-1 text-12 font-medium text-blue hover:bg-blue/10">
                    <Sparkles size={12} /> {t("estimateTeam")}
                  </button>
                  {task.points && <button type="button" onClick={() => { setPoints(task.id, null); close(); }} className="rounded-8 px-2 py-1 text-12 text-muted hover:bg-surface-2">{t("unweighted")}</button>}
                </div>
              </div>
            )}
          />
        </span>
        <span role="cell" className="min-w-0">
          <MenuButton
            label={t("assignee")}
            width={220}
            scrollable
            trigger={who ? <><Avatar member={who} size={22} /> <span className="truncate">{firstName(who.name)}</span></> : <><UserRound size={14} className="text-faint" /> <span className="text-faint">{t("unassigned")}</span></>}
            triggerClass="h-8 max-w-full rounded-legacy-9 px-2 text-13 hover:bg-surface-2"
            options={[
              ...devs.map((m) => ({ key: m.id, label: m.name, icon: <Avatar member={m} size={22} />, on: m.id === task.assigneeId, run: () => assign(task.id, m.id) })),
              ...(task.assigneeId ? [{ key: "none", label: t("unassigned"), on: false, run: () => assign(task.id, null) }] : []),
            ]}
          />
        </span>
        <span role="cell">
          <DatePicker pill clearable aria-label={t("dueDate")} placeholder={t("noDate")} value={task.dueDate ?? ""} onChange={(v) => updateTask(task.id, { dueDate: v || null })} />
        </span>
        <span role="cell" className="hidden sm:block">
          <MenuButton
            label={t("destination")}
            width={200}
            trigger={<span className="truncate">{dest?.short ?? "—"}</span>}
            triggerClass="h-8 rounded-legacy-9 px-2 text-13 text-muted hover:bg-surface-2 hover:text-text"
            options={targets.map((t) => ({ key: t.id ?? "backlog", label: t.label, on: t.id === task.sprintId, run: () => moveToSprint(task.id, t.id) }))}
          />
        </span>
        <span role="cell" className="ms-auto sm:ms-0">
          <button type="button" onClick={() => openTask(task.id)} aria-label={t("openTask", {title: task.title})} title={t("openTaskTitle")} className="grid size-8 place-items-center rounded-legacy-9 text-faint opacity-60 transition hover:bg-surface-2 hover:text-text group-hover:opacity-100">
            <ArrowUpRight size={16} />
          </button>
        </span>
      </div>
    </div>
  );
}


function BulkBar({ project, ids, devs, targets, onDone }: { project: Project; ids: string[]; devs: Member[]; targets: Target[]; onDone: () => void }) {
  const t = useTranslations("prep");
  const { tasks, moveToSprint, assign, setPoints, updateTask, deleteTask } = useStore(useShallow((s) => ({ tasks: s.tasks, moveToSprint: s.moveToSprint, assign: s.assign, setPoints: s.setPoints, updateTask: s.updateTask, deleteTask: s.deleteTask })));
  const { say, ask } = useUI(useShallow((u) => ({ say: u.say, ask: u.ask })));
  const n = ids.length;
  const each = (fn: (id: string) => void, msg: string, keep = true) => {
    ids.forEach(fn);
    say(msg);
    if (!keep) onDone();
  };
  const points = sum(tasks.filter((t) => ids.includes(t.id)));

  return (
    <AnimatePresence>
      {n > 0 && (
        <motion.div
          initial={{ y: 24, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 24, opacity: 0 }}
          transition={SPRING.dock}
          className="sticky bottom-4 z-sticky mx-auto flex w-fit max-w-full flex-wrap items-center justify-center gap-1 rounded-18 border-[0.5px] border-line-strong bg-surface p-1.5 shadow-floating"
          role="toolbar"
          aria-label={t("bulkActions")}
        >
          <span className="px-2.5 text-13 font-medium">
            {t("selectedCount", {n})}{points ? <span className="text-faint"> · {t("pointsCount", {n: points})}</span> : null}
          </span>
          <Sep />
          <MenuButton
            label={t("moveTo")}
            width={200}
            trigger={<><Layers size={14} /> {t("moveTo")}</>}
            triggerClass="h-8 rounded-10 px-2.5 text-13 font-medium hover:bg-surface-2"
            options={targets.map((target) => ({ key: target.id ?? "backlog", label: target.label, on: false, run: () => each((id) => moveToSprint(id, target.id), t("moved", {n, target: target.short}), false) }))}
          />
          <MenuButton
            label={t("assign")}
            width={220}
            scrollable
            trigger={<><UserRound size={14} /> {t("assign")}</>}
            triggerClass="h-8 rounded-10 px-2.5 text-13 font-medium hover:bg-surface-2"
            options={[
              ...devs.map((m) => ({ key: m.id, label: m.name, icon: <Avatar member={m} size={22} />, on: false, run: () => each((id) => assign(id, m.id), t("assigned", {name: firstName(m.name)})) })),
              { key: "none", label: t("unassigned"), on: false, run: () => each((id) => assign(id, null), t("assignmentRemoved")) },
            ]}
          />
          <MenuButton
            label={t("weight")}
            width={232}
            trigger={t("weight")}
            triggerClass="h-8 rounded-10 px-2.5 text-13 font-medium hover:bg-surface-2"
            custom={(close) => (
              <div className="flex flex-wrap justify-center gap-1.5 p-1">
                {POINTS.map((p: Points) => (
                  <button key={p} type="button" aria-label={t("weightValue", {n: p})} onClick={() => { each((id) => setPoints(id, p), t("weightSet", {n: p})); close(); }} className="rounded-full transition hover:-translate-y-0.5">
                    <PlateNumber value={p} size={32} />
                  </button>
                ))}
              </div>
            )}
          />
          <DatePicker pill aria-label={t("selectedDueDate")} placeholder={t("dueDate")} value="" onChange={(v) => v && each((id) => updateTask(id, { dueDate: v }), t("dateSet"))} />
          <Sep />
          <button
            type="button"
            onClick={() =>
              ask({
                title: t("deleteQuestion", {n}),
                body: t("deleteWarning"),
                confirmLabel: t("deleteConfirm", {n}),
                danger: true,
                onConfirm: () => {
                  const gone = ids.filter((id) => deleteTask(id)).length;
                  say(gone === n ? t("deleted", {n}) : t("deleteDenied"));
                  onDone();
                },
              })
            }
            className="inline-flex h-8 items-center gap-1.5 rounded-10 px-2.5 text-13 font-medium text-red hover:bg-red/10"
          >
            <Trash2 size={14} /> {t("delete")}
          </button>
          <button type="button" onClick={onDone} aria-label={t("clearSelection")} className="grid size-8 place-items-center rounded-10 text-muted hover:bg-surface-2 hover:text-text">
            <X size={15} />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
