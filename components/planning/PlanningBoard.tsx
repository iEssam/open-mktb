"use client";

import { useSprintFormatter } from "@/lib/useSprintFormatter";
import { dropIndex, planInsert, planMove, rankAtEnd, sortByRank } from "@/lib/domain/rank";
import { DEMO_MODE } from "@/lib/mode";
import { supabaseBrowser } from "@/lib/supabase/client";
import { POINTS, type Points } from "@/lib/types";
import { DndContext, DragOverlay, pointerWithin, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent, type DragMoveEvent, type DragOverEvent } from "@dnd-kit/core";
import { AnimatePresence, motion } from "motion/react";
import { format, parseISO } from "date-fns";
import { ArrowLeft, ArrowRight, Hand, Minus, Plus, RotateCcw, Rocket, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { projectName } from "@/lib/projectName";
import { Avatar, Button, Card, cx, inputCls, Pill, PointsBadge, Segmented } from "@/components/ui";
import { PokerModal } from "./Poker";
import { SprintNameField } from "./SprintNameField";
import { AutoTextarea } from "@/components/ui/AutoTextarea";
import { useTextLimit } from "@/components/ui/useTextLimit";
import { DateRangePicker } from "@/components/ui/Pickers";
import { useTaskMenu } from "@/components/task/menus";
import { CodeMark } from "@/components/task/CodeBlock";
import { firstName, fmt } from "@/lib/format";
import { BRAND } from "@/lib/labels";
import { capacityOf, hasDeclared, sum } from "@/lib/metrics";
import { useMe, useStore } from "@/lib/store";
import { useUI } from "@/lib/ui";
import { canManageProject } from "@/lib/store/helpers";
import { flushPendingSaves } from "@/lib/store/persistence";
import { roleIn } from "@/lib/roles";
import { isWeekend, workdaysBetween } from "@/lib/workweek";
import type { Member, Project, Sprint, Task } from "@/lib/types";
import { useShallow } from "zustand/react/shallow";
import { holdPageRef } from "@/lib/holdPageBehind";
import { COLOR } from "@/lib/design/tokens";
import { Overlay } from "@/components/ui/Overlay";

export function PlanningBoard({ project, sprint }: { project: Project; sprint: Sprint }) {
  const limits = useTextLimit();
  const common = useTranslations("common");
  const t = useTranslations("planningBoard");
  const tc = useTranslations("confirm");
  const locale = useLocale();
  const { sprintLabel } = useSprintFormatter();
  const router = useRouter();
  const me = useMe()!;
  const { tasks, members, sprints, placeTask, closePoker, poker, setPoints, assign, take, addTask, openPoker, startSprint, setSprintGoal, setSprintDates, setSprintCapacity } = useStore(useShallow((s) => ({ tasks: s.tasks, members: s.members, sprints: s.sprints, placeTask: s.placeTask, closePoker: s.closePoker, poker: s.poker, setPoints: s.setPoints, assign: s.assign, take: s.take, addTask: s.addTask, openPoker: s.openPoker, startSprint: s.startSprint, setSprintGoal: s.setSprintGoal, setSprintDates: s.setSprintDates, setSprintCapacity: s.setSprintCapacity })));
  const say = useUI((s) => s.say);
  const [dragging, setDragging] = useState<Task | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [starting, setStarting] = useState(false);
  const beginSprint = async () => {
    if (starting) return;
    setStarting(true);
    try {
      await flushPendingSaves(15000, true);
      const current = useStore.getState().sprints.find((sp) => sp.id === sprint.id);
      if (!current || !startSprint(sprint.id, current.goal)) {
        say(t("startFailed"));
        return;
      }
      await flushPendingSaves(15000, true);
      say(t("started", { sprint: sprintLabel(sprint) }));
      router.push(`/projects/${project.id}`);
    } catch {
      say(t("startFailed"));
    } finally {
      setConfirm(false);
      setStarting(false);
    }
  };
  const [newTitle, setNewTitle] = useState("");
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const backlog = sortByRank(tasks.filter((t) => t.projectId === project.id && !t.sprintId));
  const planned = sortByRank(tasks.filter((t) => t.sprintId === sprint.id));
  const devs = members.filter((m) => roleIn(project, m.id) === "developer");
  const capacity = devs.reduce((a, m) => a + capacityOf(sprint, m), 0);
  const canManage = useStore((s) => canManageProject(s, project.id));
  const days = workdaysBetween(sprint.start, sprint.end);
  const active = sprints.find((s) => s.projectId === project.id && s.status === "active");
  const carry = active ? tasks.filter((t) => t.sprintId === active.id && t.status !== "done") : [];
  const plannedPoints = sum(planned);
  const carryPoints = sum(carry);
  const totalPoints = plannedPoints + carryPoints;
  const over = totalPoints > capacity;
  const unestimated = planned.filter((t) => !t.points).length;
  const b = BRAND[project.color];

  const [marker, setMarker] = useState<{ id: string; after: boolean } | null>(null);
  const { mode, setMode } = useEstimateMode(project.id);
  const activeSessions = useActiveSessions(project.id, mode === "direct");
  const keepScroll = (run: () => void) => {
    const y = window.scrollY;
    run();
    requestAnimationFrame(() => { if (Math.abs(window.scrollY - y) > 1) window.scrollTo({ top: y }); });
  };
  const columnOf = (id: string) => (id === "sprint" ? "sprint" : id === "backlog" ? "backlog" : null);
  const onOver = (e: DragOverEvent | DragMoveEvent) => {
    const over = e.over?.id as string | undefined;
    if (!over || !canManage) return setMarker(null);
    if (over.startsWith("card:")) {
      const box = e.over!.rect, start = e.activatorEvent as PointerEvent | MouseEvent | null, me = e.active.rect.current.translated;
      const y = start && "clientY" in start ? start.clientY + e.delta.y : me ? me.top + me.height / 2 : box.top;
      const after = y > box.top + box.height / 2, id = over.slice(5);
      setMarker((m) => (m?.id === id && m.after === after ? m : { id, after }));
    } else if (columnOf(over)) setMarker({ id: over, after: true });
    else setMarker(null);
  };
  const onEnd = (e: DragEndEvent) => {
    setDragging(null);
    const where = marker;
    setMarker(null);
    const task = tasks.find((t) => t.id === e.active.id);
    const over = e.over?.id as string | undefined;
    if (!task || !over) return;
    if (over.startsWith("member:")) {
      const mid = over.slice(7);
      keepScroll(() => { if (!task.sprintId) placeTask(task.id, sprint.id, canManage ? { [task.id]: rankAtEnd(planned) } : {}); assign(task.id, mid); });
      say(t("assigned", { name: firstName(members.find((m) => m.id === mid)!.name) }));
      return;
    }
    const overTask = over.startsWith("card:") ? tasks.find((t) => t.id === over.slice(5)) : undefined;
    const column = overTask ? (overTask.sprintId === sprint.id ? "sprint" : "backlog") : columnOf(over);
    if (!column) return;
    const target = column === "sprint" ? sprint.id : null;
    const list = column === "sprint" ? planned : backlog;
    const index = overTask ? dropIndex(list, overTask.id, where?.id === overTask.id ? where.after : false, task.id) : list.filter((t) => t.id !== task.id).length;
    const ranks = !canManage ? {} : task.sprintId === target ? planMove(list, task.id, index) : planInsert(list, task.id, index);
    keepScroll(() => placeTask(task.id, target, ranks));
  };
  const moveTo = (task: Task, target: string | null) =>
    keepScroll(() => placeTask(task.id, target, canManage ? { [task.id]: rankAtEnd(target ? planned : backlog) } : {}));
  const estimate = (task: Task, points?: Points) => {
    if (mode === "poker" || activeSessions.has(task.id)) return openPoker(task.id);
    if (points) { setPoints(task.id, points); say(t("weightSet", { title: task.title, points })); }
  };
  const switchMode = (next: "poker" | "direct") => {
    if (next === mode) return;
    if (next === "direct" && poker) {
      return useUI.getState().ask({ title: tc("switchDirectTitle"), body: t("switchConfirm"), confirmLabel: tc("switchDirect"), onConfirm: () => { closePoker(null); setMode(next); } });
    }
    setMode(next);
  };

  return (
    <DndContext sensors={sensors} collisionDetection={pointerWithin} onDragStart={(e) => setDragging(tasks.find((t) => t.id === e.active.id) ?? null)} onDragOver={onOver} onDragMove={onOver} onDragEnd={onEnd} onDragCancel={() => { setDragging(null); setMarker(null); }}>
      <div className="pt-6">
        <Link href={`/projects/${project.id}`} className="eyebrow inline-flex items-center gap-1 text-muted hover:text-text">
          <ArrowRight size={14} className="ltr:rotate-180" /> {projectName(project, common("lockedProject"))}
        </Link>
        <div className="mt-1 flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0 max-w-full">
            <h1 className="text-34 display sm:text-44 wrap-anywhere">{t("title", { sprint: sprintLabel(sprint) })}</h1>
            <SprintNameField sprint={sprint} editable={canManage} className="mt-1" />
            <SprintDates sprint={sprint} days={days} editable={canManage} clashesWith={active && sprint.start <= active.end ? active : undefined} onChange={(a, b) => setSprintDates(sprint.id, a, b)} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <EstimateToggle mode={mode} onChange={switchMode} />
            {canManage && (
              <Button variant="solid" onClick={() => setConfirm(true)} disabled={starting || planned.length === 0}>
                <Rocket size={16} /> {t("startSprint")}
              </Button>
            )}
          </div>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-[1fr_360px]">
          <Card>
            <div className="eyebrow text-muted">{t("goal")}</div>
            <AutoTextarea
              {...limits.bind("sprintGoal")}
              dir="auto"
              style={{ maxHeight: "min(12rem, 35dvh)", overflowY: "auto" }}
              key={sprint.id}
              readOnly={!canManage}
              defaultValue={sprint.goal}
              onBlur={(e) => {
                if (canManage && e.target.value !== sprint.goal && !limits.reject("sprintGoal", e.target.value, sprint.goal)) setSprintGoal(sprint.id, e.target.value);
              }}
              placeholder={t("goalPlaceholder")}
              aria-label={t("goal")}
              className="mt-1 w-full bg-transparent display text-20 leading-8 outline-none placeholder:text-faint"
            />
          </Card>
          <motion.div layout className="rounded-24 p-5" style={{ background: over ? "var(--red)" : b.bg, color: over ? COLOR.white : b.fg }}>
            <div className="eyebrow">{t("teamCapacity")}</div>
            <div className="mt-1 flex items-end gap-2">
              <span className="num text-40 leading-none font-light">{totalPoints}</span>
              <span className="pb-1 text-15 font-medium opacity-80">{t("ofCapacity", { n: capacity })}</span>
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-black/15">
              <motion.div className="h-full rounded-full bg-current" animate={{ width: `${Math.min(100, (totalPoints / Math.max(capacity, 1)) * 100)}%` }} />
            </div>
            <div className="mt-2 text-12 font-medium opacity-80">
              {over ? t("overCapacity") : carryPoints ? t("carryWeight", { weight: carryPoints, sprint: active ? sprintLabel(active) : "" }) : t("capacityAvailable")}
            </div>
          </motion.div>
        </div>

        <Card className="mt-4">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
            <div>
              <div className="text-15 font-medium">{t("teamPeriodCapacity")}</div>
              <div className="mt-0.5 text-12 text-muted">
                {t("capacityInstructions", { start: fmt(sprint.start, "d MMMM", locale), end: fmt(sprint.end, "d MMMM", locale), days })}
              </div>
            </div>
            <div className="text-12 text-muted">{t("dragAssign")}</div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {devs.map((m) => (
              <MemberTile
                key={m.id}
                member={m}
                sprint={sprint}
                isMe={m.id === me.id}
                canEdit={m.id === me.id || canManage}
                load={sum(planned.filter((t) => t.assigneeId === m.id)) + sum(carry.filter((t) => t.assigneeId === m.id))}
                onSet={(v) => setSprintCapacity(sprint.id, m.id, v)}
              />
            ))}
          </div>
        </Card>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Column id="backlog" title={t("backlog")} subtitle={t("columnSummary", { n: backlog.length, weight: sum(backlog), unestimated: 0 })} endMarker={marker?.id === "backlog"}>
            {backlog.map((t) => (
              <PlanCard key={t.id} task={t} marker={marker?.id === t.id ? (marker.after ? "after" : "before") : null} mode={mode} session={activeSessions.has(t.id)} action={<MoveBtn dir="in" onClick={() => moveTo(t, sprint.id)} />} onEstimate={(p) => estimate(t, p)} />
            ))}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newTitle.trim()) return;
                addTask(project.id, newTitle.trim(), null);
                setNewTitle("");
              }}
              className="flex items-center gap-2"
            >
              <input dir="auto" {...limits.bind("taskTitle")} value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder={t("suggestTask")} className={cx(inputCls, "min-w-0 text-start")} />
              <Button type="submit" variant="soft" className="!px-3" aria-label={t("add")}>
                <Plus size={18} />
              </Button>
            </form>
          </Column>

          <Column id="sprint" endMarker={marker?.id === "sprint"} title={sprintLabel(sprint)} subtitle={t("columnSummary", { n: planned.length, weight: plannedPoints, unestimated })} highlight={b.bg}>
            {carry.length > 0 && (
              <div className="rounded-14 border border-dashed border-line-strong px-4 py-3 text-13 text-muted">
                {t("carryTasks", { n: carry.length, sprint: active ? sprintLabel(active) : "", weight: carryPoints })}
              </div>
            )}
            {planned.map((task) => (
              <PlanCard
                key={task.id}
                task={task}
                marker={marker?.id === task.id ? (marker.after ? "after" : "before") : null}
                mode={mode}
                session={activeSessions.has(task.id)}
                action={<MoveBtn dir="out" onClick={() => moveTo(task, null)} />}
                onEstimate={(p) => estimate(task, p)}
                onTake={
                  !task.assigneeId && roleIn(project, me.id) === "developer"
                    ? () => {
                        take(task.id);
                        say(t("taken"));
                      }
                    : undefined
                }
              />
            ))}
            {planned.length === 0 && <div className="rounded-14 border border-dashed border-line-strong px-4 py-10 text-center text-14 text-muted">{t("dragFromBacklog")}</div>}
          </Column>
        </div>
      </div>

      <DragOverlay dropAnimation={{ duration: 180 }}>{dragging && <PlanCard task={dragging} overlay />}</DragOverlay>
      <PokerModal />

      <AnimatePresence>
        {confirm && canManage && (
          <Overlay ref={holdPageRef} className="flex items-center justify-center p-4" onClick={() => !starting && setConfirm(false)}>
            <motion.div
              initial={{ scale: 0.95, y: 10 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.97, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-32 p-7"
              style={{ background: b.bg, color: b.fg }}
            >
              <div className="eyebrow">{t("ready")}</div>
              <div className="mt-1 text-28 display">{t("startQuestion", { sprint: sprintLabel(sprint) })}</div>
              <div className="mt-4 space-y-1.5 text-15 font-medium opacity-90">
                <div>• {t("newTasks", { n: planned.length, weight: plannedPoints })}</div>
                {carry.length > 0 && <div>• {t("carriedTasks", { n: carry.length, weight: carryPoints })}</div>}
                {active && <div>• {t("closePrevious", { sprint: sprintLabel(active) })}</div>}
                {unestimated > 0 && <div>• {t("unestimatedTasks", { n: unestimated })}</div>}
              </div>
              <div className="mt-6 flex gap-2">
                <button
                  className="rounded-full bg-black/85 px-5 py-2.5 text-15 font-medium text-white transition hover:scale-[1.03]"
                  disabled={starting}
                  aria-busy={starting}
                  onClick={beginSprint}
                >
                  {t("startNow")}
                </button>
                <button className="rounded-10 px-5 py-2.5 text-15 font-medium opacity-80 hover:bg-black/10" disabled={starting} onClick={() => setConfirm(false)}>
                  {t("wait")}
                </button>
              </div>
            </motion.div>
          </Overlay>
        )}
      </AnimatePresence>
    </DndContext>
  );
}

function Column({ id, title, subtitle, children, highlight, endMarker }: { id: string; title: string; subtitle: string; children: React.ReactNode; highlight?: string; endMarker?: boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <div ref={setNodeRef} className={cx("min-w-0 rounded-28 border p-4 transition-colors", isOver ? "border-blue bg-surface-3" : "border-line bg-surface-2/50")}>
      <div className="mb-3 flex items-center justify-between px-1">
        <div className="flex items-center gap-2">
          {highlight && <span className="h-3 w-3 rounded-full" style={{ background: highlight }} />}
          <span className="display text-18">{title}</span>
        </div>
        <span className="num text-12 text-muted">{subtitle}</span>
      </div>
      <div className="space-y-2">{children}</div>
      {endMarker && <div className="mt-2 h-0.5 rounded-full bg-blue" aria-hidden />}
    </div>
  );
}

const MODE_KEY = (projectId: string) => `planning-estimate:${projectId}`;
function useEstimateMode(projectId: string) {
  const [mode, set] = useState<"poker" | "direct">("poker");
  useEffect(() => {
    try { if (localStorage.getItem(MODE_KEY(projectId)) === "direct") set("direct"); } catch {   }
  }, [projectId]);
  const setMode = useCallback((m: "poker" | "direct") => {
    set(m);
    try { localStorage.setItem(MODE_KEY(projectId), m); } catch {   }
  }, [projectId]);
  return { mode, setMode };
}

function useActiveSessions(projectId: string, enabled: boolean) {
  const [ids, setIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!enabled || DEMO_MODE) { setIds(new Set()); return; }
    let live = true;
    const load = async () => {
      const { data } = await (supabaseBrowser() as unknown as { from: (t: string) => { select: (c: string) => { eq: (k: string, v: string) => { in: (k: string, v: string[]) => Promise<{ data: { task_id: string }[] | null }> } } } }).from("poker_sessions").select("task_id").eq("project_id", projectId).in("status", ["voting", "revealed"]);
      if (live) setIds(new Set((data ?? []).map((r) => r.task_id)));
    };
    void load();
    const t = setInterval(() => void load(), 15000);
    return () => { live = false; clearInterval(t); };
  }, [projectId, enabled]);
  return ids;
}

function EstimateToggle({ mode, onChange }: { mode: "poker" | "direct"; onChange: (m: "poker" | "direct") => void }) {
  const t = useTranslations("planningBoard");
  const poker = useTranslations("poker");
  return (
    <Segmented kind="radio" variant="method" label={t("estimateMethod")} value={mode} onChange={onChange}
      options={[{ value: "poker", label: poker("title") }, { value: "direct", label: t("directEstimate") }]} />
  );
}

function SprintDates({ sprint, days, editable, clashesWith, onChange }: { sprint: Sprint; days: number; editable: boolean; clashesWith?: Sprint; onChange: (start: string, end: string) => void }) {
  const { sprintLabel } = useSprintFormatter();
  const t = useTranslations("planningBoard");
  const locale = useLocale();
  const start = format(parseISO(sprint.start), "yyyy-MM-dd");
  const end = format(parseISO(sprint.end), "yyyy-MM-dd");
  if (!editable)
    return (
      <div className="mt-1 flex flex-wrap items-center gap-2 text-15 text-muted">
        {fmt(sprint.start, "d MMMM", locale)} – {fmt(sprint.end, "d MMMM", locale)} · {t("workdays", { n: days })} <Pill color="yellow">{t("draft")}</Pill>
      </div>
    );
  return (
    <div className="mt-2 space-y-1.5">
      <div className="flex flex-wrap items-center gap-2 text-13 text-muted">
        <span className="w-72 min-w-0 max-w-full">
          <DateRangePicker aria-label={t("sprintDates")} start={start} end={end} disabled={isWeekend} onChange={onChange} />
        </span>
        <Pill color="yellow">
          {t("workdays", { n: days })}
        </Pill>
        <Pill color="yellow">{t("draft")}</Pill>
      </div>
      {clashesWith && <div className="text-12 font-medium" style={{ color: "color-mix(in oklab, var(--yellow) 65%, var(--text))" }}>{t("overlap", { sprint: sprintLabel(clashesWith), date: fmt(clashesWith.end, "d MMMM", locale) })}</div>}
    </div>
  );
}

function MemberTile({ member, sprint, isMe, canEdit, load, onSet }: { member: Member; sprint: Sprint; isMe: boolean; canEdit: boolean; load: number; onSet: (v: number | null) => void }) {
  const t = useTranslations("planningBoard");
  const { setNodeRef, isOver } = useDroppable({ id: `member:${member.id}` });
  const capacity = capacityOf(sprint, member);
  const declared = hasDeclared(sprint, member.id);
  const over = load > capacity;
  const pct = Math.min(100, (load / Math.max(capacity, 1)) * 100);
  const step = "flex h-8 w-8 items-center justify-center rounded-full bg-surface text-muted shadow-card transition enabled:hover:text-text enabled:active:scale-90 disabled:opacity-40";
  return (
    <motion.div ref={setNodeRef} animate={{ scale: isOver ? 1.03 : 1 }} className={cx("rounded-20 border-2 p-3 transition-colors", isOver ? "border-blue bg-blue/10" : "border-transparent bg-surface-2")}>
      <div className="flex items-center gap-2.5">
        <Avatar member={member} size={34} status />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-13 font-medium">
            {firstName(member.name)}
            {isMe && <span className="ms-1 text-11 font-normal text-faint">{t("you")}</span>}
          </span>
          <span className="block text-11 text-muted">{declared ? t("capacityDeclared") : t("capacityDefault", { n: capacity })}</span>
        </span>
        {declared && canEdit && (
          <button onClick={() => onSet(null)} className="rounded-full p-1.5 text-faint transition hover:bg-surface hover:text-text" title={t("resetCapacity")} aria-label={t("resetCapacity")}>
            <RotateCcw size={13} strokeWidth={2} />
          </button>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1" role="group" aria-label={t("personCapacity", { name: firstName(member.name) })}>
          <button className={step} disabled={!canEdit || capacity <= 0} onClick={() => onSet(capacity - 1)} aria-label={t("decrease")}>
            <Minus size={15} strokeWidth={2.2} />
          </button>
          <span className="num w-10 text-center text-26 leading-none font-light">{capacity}</span>
          <button className={step} disabled={!canEdit || capacity >= 60} onClick={() => onSet(capacity + 1)} aria-label={t("increase")}>
            <Plus size={15} strokeWidth={2.2} />
          </button>
        </div>
        <div className="text-end">
          <div className="num text-12 font-medium" style={{ color: over ? "var(--red)" : "var(--muted)" }}>
            {t("assignedCapacity", { load, capacity })}
          </div>
          <div className="text-11 text-faint">{over ? t("capacityOver", { n: load - capacity }) : capacity - load === 0 ? t("atCapacity") : t("capacityRoom", { n: capacity - load })}</div>
        </div>
      </div>
      <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-black/10">
        <motion.div className="h-full rounded-full" animate={{ width: `${pct}%` }} style={{ background: over ? "var(--red)" : pct >= 85 ? "var(--yellow)" : "var(--green)" }} />
      </div>
    </motion.div>
  );
}

function MoveBtn({ dir, onClick }: { dir: "in" | "out"; onClick: () => void }) {
  const t = useTranslations("planningBoard");
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      onPointerDown={(e) => e.stopPropagation()}
      className="flex h-8 w-8 items-center justify-center rounded-full text-muted transition hover:bg-surface-3 hover:text-text"
      aria-label={dir === "in" ? t("addToSprint") : t("returnBacklog")}
      title={dir === "in" ? t("addToSprint") : t("returnBacklog")}
    >
      {dir === "in" ? <ArrowLeft size={17} className="ltr:rotate-180" /> : <ArrowRight size={17} className="ltr:rotate-180" />}
    </button>
  );
}

function PlanCard({ task, action, onEstimate, onTake, overlay, marker, mode = "poker", session }: { task: Task; action?: React.ReactNode; onEstimate?: (points?: Points) => void; onTake?: () => void; overlay?: boolean; marker?: "before" | "after" | null; mode?: "poker" | "direct"; session?: boolean }) {
  const t = useTranslations("planningBoard");
  const { setNodeRef, listeners, attributes, isDragging } = useDraggable({ id: task.id, disabled: overlay });
  const drop = useDroppable({ id: `card:${task.id}`, disabled: overlay });
  const [picking, setPicking] = useState(false);
  const assignee = useStore((s) => s.members.find((m) => m.id === task.assigneeId));
  const openTask = useUI((s) => s.openTask);
  const taskMenu = useTaskMenu();
  const stop = (e: React.PointerEvent) => e.stopPropagation();
  return (
    <div ref={overlay ? undefined : drop.setNodeRef} className="relative">
    {marker && <span className={cx("pointer-events-none absolute inset-x-3 z-raised h-0.5 rounded-full bg-blue", marker === "before" ? "-top-1.5" : "-bottom-1.5")} aria-hidden />}
    <div
      ref={overlay ? undefined : setNodeRef}
      {...(overlay ? {} : listeners)}
      {...(overlay ? {} : attributes)}
      onClick={() => !overlay && openTask(task.id)}
      onContextMenu={overlay ? undefined : taskMenu(task)}
      className={cx(
        "flex touch-none cursor-grab items-center gap-3 max-[380px]:flex-wrap rounded-18 border border-line bg-surface p-3 outline-none active:cursor-grabbing",
        picking && "flex-wrap",
        isDragging && "opacity-30",
        overlay && "rotate-[-2deg] shadow-dragged",
      )}
    >
      <div className="min-w-0 flex-1 max-[380px]:basis-full">
        <div className="truncate text-14 font-medium">{task.title}</div>
        {task.description.trim() && <div className="mt-0.5 truncate text-12 text-muted" title={task.description}>{task.description.trim().split("\n")[0]}</div>}
        <div className="num mt-0.5 flex items-center gap-1.5 text-11 text-faint">
          {task.key} <CodeMark task={task} />
        </div>
      </div>
      {onTake ? (
        <button onPointerDown={stop} onClick={(e) => (e.stopPropagation(), onTake())} className="flex items-center gap-1 rounded-full bg-blue/15 px-2.5 py-1 text-12 font-medium text-blue hover:bg-blue hover:text-white">
          <Hand size={13} /> {t("take")}
        </button>
      ) : assignee ? (
        <Avatar member={assignee} size={26} />
      ) : (
        <span className="h-[26px] w-[26px] rounded-full border border-dashed border-line-strong" title={t("unassigned")} />
      )}
      {mode === "direct" && !session && picking && (
        <span className="order-last flex w-full flex-wrap items-center justify-center gap-1" onPointerDown={stop} onClick={(e) => e.stopPropagation()} role="group" aria-label={t("chooseWeight")}>
          {POINTS.map((p) => (
            <button key={p} onClick={() => { setPicking(false); onEstimate?.(p); }} aria-label={t("weightValue", { n: p })} aria-pressed={task.points === p} className={cx("num grid h-7 min-w-7 place-items-center rounded-full px-1.5 text-12 font-medium", task.points === p ? "bg-text text-bg" : "bg-surface-2 hover:bg-surface-3")}>{p}</button>
          ))}
        </span>
      )}
      <button
        onPointerDown={stop}
        onClick={(e) => {
          e.stopPropagation();
          if (mode === "direct" && !session) setPicking((v) => !v);
          else onEstimate?.();
        }}
        className="group relative"
        title={mode === "direct" ? (session ? t("openPokerSession") : t("directWeight")) : t("estimatePoker")}
      >
        {task.points ? (
          <PointsBadge points={task.points} />
        ) : (
          <span className="flex items-center gap-1 rounded-lg bg-yellow/20 px-2 py-1 text-12 font-medium" style={{ color: "color-mix(in oklab, var(--yellow) 70%, var(--text))" }}>
            <Sparkles size={12} /> {t("estimate")}
          </span>
        )}
      </button>
      {action}
    </div>
    </div>
  );
}
