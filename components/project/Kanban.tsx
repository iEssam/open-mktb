"use client";

import { DndContext, DragOverlay, pointerWithin, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent, type DragMoveEvent, type DragOverEvent } from "@dnd-kit/core";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { MessageCircle, Plus, Trash2 } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { boardPlacement, sortByRank } from "@/lib/domain/rank";
import { useTextLimit } from "@/components/ui/useTextLimit";
import { Avatar, cx, inputCls, PointsBadge, WeightTotal } from "@/components/ui";
import { DueLabel } from "@/components/task/TaskRow";
import { useRequestTaskDelete, useTaskMenu } from "@/components/task/menus";
import { CodeMark } from "@/components/task/CodeBlock";
import { STATUS_COLOR, STATUS_ORDER } from "@/lib/labels";
import { isSupervisorOf } from "@/lib/roles";
import { useMe, useStore } from "@/lib/store";
import { useUI } from "@/lib/ui";
import type { Task, TaskStatus } from "@/lib/types";
import { EASE } from "@/lib/design/tokens";

function keepScroll(run: () => void) {
  const x = window.scrollX, y = window.scrollY;
  run();
  requestAnimationFrame(() => { window.scrollTo({ left: x, top: y }); requestAnimationFrame(() => window.scrollTo({ left: x, top: y })); });
}

const CARD = "card:";
type Marker = { status: TaskStatus; id: string | null; after: boolean };

export function Kanban({ tasks, projectId, sprintId, onTaskCreated }: { tasks: Task[]; projectId: string; sprintId: string | null; onTaskCreated?: () => void }) {
  const t = useTranslations("kanban");
  const requestTaskDelete = useRequestTaskDelete();
  const setStatus = useStore((s) => s.setStatus);
  const moveOnBoard = useStore((s) => s.moveOnBoard);
  const deleteTask = useStore((s) => s.deleteTask);
  const me = useMe()!;
  const project = useStore((s) => s.projects.find((p) => p.id === projectId));
  const canDelete = !!project && isSupervisorOf(project, me.id);
  const say = useUI((s) => s.say);
  const [dragging, setDragging] = useState<Task | null>(null);
  const [overTrash, setOverTrash] = useState(false);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const columns = Object.fromEntries(STATUS_ORDER.map((st) => [st, sortByRank(tasks.filter((t) => t.status === st))])) as Record<TaskStatus, Task[]>;
  const [marker, setMarker] = useState<Marker | null>(null);

  const locate = (e: DragOverEvent | DragMoveEvent | DragEndEvent): Marker | null => {
    const over = e.over?.id as string | undefined;
    if (!over || over === TRASH) return null;
    if (over.startsWith(CARD)) {
      const id = over.slice(CARD.length), target = tasks.find((t) => t.id === id);
      if (!target) return null;
      const box = e.over!.rect, start = e.activatorEvent as PointerEvent | MouseEvent | null;
      const y = start && "clientY" in start ? start.clientY + e.delta.y : null;
      const me = e.active.rect.current.translated;
      const at = y ?? (me ? me.top + me.height / 2 : box.top);
      return { status: target.status, id, after: at > box.top + box.height / 2 };
    }
    return (STATUS_ORDER as readonly string[]).includes(over) ? { status: over as TaskStatus, id: null, after: true } : null;
  };

  const track = (e: DragOverEvent | DragMoveEvent) => {
    const next = locate(e);
    setMarker((m) => (m?.status === next?.status && m?.id === next?.id && m?.after === next?.after ? m : next));
  };
  const reset = () => { setDragging(null); setOverTrash(false); setMarker(null); };
  const onEnd = (e: DragEndEvent) => {
    const where = e.over ? marker ?? locate(e) : null;
    reset();
    const task = tasks.find((t) => t.id === e.active.id);
    if (e.over?.id === TRASH) { if (task && canDelete) window.setTimeout(() => requestTaskDelete(task, deleteTask), 60); return; }
    if (!where || !task) return;
    const prev = task.status;
    const ranks = boardPlacement(columns[where.status], task.id, where.id ? { id: where.id, after: where.after } : null);
    if (prev === where.status && !Object.keys(ranks).length) return;
    keepScroll(() => moveOnBoard(task.id, where.status, ranks));
    if (where.status === "done" && prev !== "done") say(t("completed"), { label: t("undo"), run: () => keepScroll(() => setStatus(task.id, prev)) });
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      autoScroll={{ threshold: { x: 0.08, y: 0.08 }, acceleration: 6, layoutShiftCompensation: false }}
      accessibility={{ restoreFocus: false }}
      onDragStart={(e) => setDragging(tasks.find((t) => t.id === e.active.id) ?? null)}
      onDragOver={(e) => { setOverTrash(e.over?.id === TRASH); track(e); }}
      onDragMove={track}
      onDragEnd={onEnd}
      onDragCancel={reset}
    >
      <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-4 sm:mx-0 sm:px-0">
        {STATUS_ORDER.map((st) => (
          <Column key={st} status={st} tasks={columns[st]} marker={marker?.status === st ? marker : null} dragging={!!dragging} projectId={projectId} sprintId={sprintId} onTaskCreated={onTaskCreated} />
        ))}
      </div>
      <AnimatePresence>{dragging && canDelete && <TrashZone />}</AnimatePresence>
      <DragOverlay dropAnimation={{ duration: 200 }} style={{ opacity: overTrash ? 0 : 1, transition: "opacity 120ms" }}>{dragging && <KanbanCard task={dragging} overlay />}</DragOverlay>
    </DndContext>
  );
}

const TRASH = "trash";

function TrashZone() {
  const t = useTranslations("kanban");
  const { setNodeRef, isOver } = useDroppable({ id: TRASH });
  return (
    <motion.div
      initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 24 }} transition={{ duration: 0.16 }}
      className="pointer-events-none fixed inset-x-0 bottom-0 z-float flex justify-center px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
    >
      <div ref={setNodeRef} role="region" aria-label={t("deleteArea")}
        className={cx("pointer-events-auto flex h-16 items-center gap-3 rounded-20 border-[0.5px] px-7 text-15 font-medium shadow-floating backdrop-blur-xl transition-all duration-150",
          isOver ? "scale-105 border-red bg-red text-white" : "border-line-strong bg-surface/90 text-muted")}>
        <Trash2 size={20} strokeWidth={1.8} className={cx("transition", isOver && "scale-110")} />
        {isOver ? t("dropToDelete") : t("dragToDelete")}
      </div>
    </motion.div>
  );
}

function Column({ status, tasks, marker, dragging, projectId, sprintId, onTaskCreated }: { status: TaskStatus; tasks: Task[]; marker: Marker | null; dragging: boolean; projectId: string; sprintId: string | null; onTaskCreated?: () => void }) {
  const limits = useTextLimit();
  const t = useTranslations("kanban");
  const statusLabel = useTranslations("labels.taskStatus");
  const { setNodeRef, isOver } = useDroppable({ id: status });
  const addTask = useStore((s) => s.addTask);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const points = tasks.reduce((a, t) => a + (t.points ?? 0), 0);

  return (
    <div
      ref={setNodeRef}
      className={cx("flex w-[272px] shrink-0 snap-start flex-col rounded-24 p-2.5 transition-colors lg:w-auto lg:flex-1", isOver ? "bg-surface-3" : "bg-surface-2/60")}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 px-2 pt-1 pb-3">
        <div className="flex items-center gap-2 text-14 font-medium whitespace-nowrap">
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: STATUS_COLOR[status] }} />
          {statusLabel(status)}
          <span className="num text-12 font-medium text-faint">{tasks.length}</span>
        </div>
        <WeightTotal points={points} />
      </div>
      <AutoHeight>
      <div className="flex min-h-40 flex-col gap-2">
        {status === "todo" &&
          (adding ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!title.trim()) return;
                addTask(projectId, title.trim(), sprintId, { atTop: true });
                onTaskCreated?.();
                setTitle("");
                setAdding(false);
              }}
            >
              <input autoFocus dir="auto" {...limits.bind("taskTitle")} value={title} onChange={(e) => setTitle(e.target.value)} onBlur={() => !title && setAdding(false)} placeholder={t("taskTitle")} className={cx(inputCls, "text-start")} />
            </form>
          ) : (
            <button onClick={() => setAdding(true)} className="flex items-center gap-1.5 rounded-14 px-3 py-2 text-13 font-medium text-muted hover:bg-surface hover:text-text">
              <Plus size={15} /> {t("task")}
            </button>
          ))}
        {tasks.map((t, i) => (
          <Draggable key={t.id} task={t}
            marker={marker?.id === t.id ? (marker.after ? "after" : "before") : marker && marker.id === null && i === tasks.length - 1 ? "after" : null} />
        ))}
        {tasks.length === 0 && (
          <div className={cx("grid min-h-28 place-items-center rounded-16 border border-dashed px-3 text-center text-12 transition-colors",
            marker ? "border-blue/60 bg-blue/5 text-blue" : dragging ? "border-line-strong text-faint" : "border-transparent text-faint")}>
            {dragging ? t("dropHere") : status === "done" ? t("dragCompleted") : ""}
          </div>
        )}
      </div>
      </AutoHeight>
    </div>
  );
}

function DropLine({ at }: { at: "before" | "after" }) {
  return <div aria-hidden className={cx("pointer-events-none absolute inset-x-1 h-[3px] rounded-full bg-blue", at === "before" ? "-top-[5.5px]" : "-bottom-[5.5px]")} />;
}

function AutoHeight({ children, className }: { children: ReactNode; className?: string }) {
  const inner = useRef<HTMLDivElement>(null);
  const reduce = !!useReducedMotion();
  const [height, setHeight] = useState<number | "auto">("auto");
  const [animating, setAnimating] = useState(false);
  useLayoutEffect(() => {
    const el = inner.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => setHeight(entry.contentRect.height));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <motion.div
      className={cx(className, animating && "overflow-hidden")}
      initial={false}
      animate={{ height }}
      transition={reduce ? { duration: 0 } : { duration: 0.22, ease: EASE.legacyRise08 }}
      onAnimationStart={() => setAnimating(true)}
      onAnimationComplete={() => setAnimating(false)}
    >
      <div ref={inner}>{children}</div>
    </motion.div>
  );
}

function Draggable({ task, marker }: { task: Task; marker: "before" | "after" | null }) {
  const { setNodeRef, listeners, attributes, isDragging } = useDraggable({ id: task.id });
  const { setNodeRef: setDropRef } = useDroppable({ id: CARD + task.id });
  return (
    <div ref={setDropRef} className="relative">
      {marker && <DropLine at={marker} />}
      <div ref={setNodeRef} {...listeners} {...attributes} className={cx("touch-none outline-none", isDragging && "opacity-30")}>
        <KanbanCard task={task} />
      </div>
    </div>
  );
}

export function KanbanCard({ task, overlay }: { task: Task; overlay?: boolean }) {
  const t = useTranslations("kanban");
  const openTask = useUI((s) => s.openTask);
  const me = useMe()!;
  const assignee = useStore((s) => s.members.find((m) => m.id === task.assigneeId));
  const subDone = task.subtasks.filter((s) => s.done).length;
  const commentCount = useStore((s) => s.comments.filter((c) => c.taskId === task.id).length);
  const taskMenu = useTaskMenu();
  const mine = task.assigneeId === me.id;
  return (
    <motion.div
      layout={!overlay}
      onClick={() => openTask(task.id)}
      onContextMenu={overlay ? undefined : taskMenu(task)}
      className={cx(
        "relative mt-[22px] cursor-grab rounded-18 border-[0.5px] bg-surface px-3.5 pt-3.5 pb-3 active:cursor-grabbing",
        overlay ? "rotate-[-2deg] border-line-strong shadow-dragged" : "border-line hover:border-line-strong",
        mine && "ring-1 ring-blue/40",
      )}
    >
      <KeyTab label={task.key} />
      {task.sprintId === null && <div className="mb-2 text-start text-11 font-medium text-muted">{t("backlog")}</div>}
      <div className="flex items-start gap-2.5">
        <PointsBadge points={task.points} size={34} className="shrink-0" />
        <div className="min-w-0 flex-1 pt-1">
          <div dir="auto" className="line-clamp-2 text-start text-15 leading-6 font-medium wrap-anywhere">{task.title}</div>
        </div>
      </div>
      <div className="mt-3.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 text-12 text-faint">
          {commentCount > 0 && (
            <span className="num flex items-center gap-1">
              <MessageCircle size={13} strokeWidth={1.7} /> {commentCount}
            </span>
          )}
          <CodeMark task={task} />
          <DueLabel date={task.dueDate} done={task.status === "done"} />
        </div>
        {assignee ? <Avatar member={assignee} size={24} /> : <span className="h-6 w-6 rounded-full border border-dashed border-line-strong" title={t("unassigned")} />}
      </div>
      {task.subtasks.length > 0 && (
        <div className="mt-3 flex gap-1" role="progressbar" aria-label={t("subtasks")} aria-valuemin={0} aria-valuemax={task.subtasks.length} aria-valuenow={subDone}>
          {task.subtasks.map((s) => (
            <span key={s.id} className={cx("h-[5px] flex-1 rounded-full transition-colors", s.done ? "bg-green" : "bg-surface-3")} />
          ))}
        </div>
      )}
    </motion.div>
  );
}

function KeyTab({ label }: { label: string }) {
  const flare = "absolute bottom-0 h-[10px] w-[10px]";
  return (
    <span className="num absolute start-4 bottom-full flex h-[22px] items-center rounded-t-10 bg-blue px-3 text-11 font-semibold tracking-wide text-white">
      <span aria-hidden className={cx(flare, "-left-[10px]")} style={{ background: "radial-gradient(circle at 0 0, transparent 10px, var(--blue) 10.5px)" }} />
      <span aria-hidden className={cx(flare, "-right-[10px]")} style={{ background: "radial-gradient(circle at 100% 0, transparent 10px, var(--blue) 10.5px)" }} />
      <bdi dir="ltr">{label}</bdi>
    </span>
  );
}
