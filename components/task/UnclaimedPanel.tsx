"use client";
import { CurvedScrollArea } from "@/components/ui/CurvedScrollArea";

import { DndContext, DragOverlay, pointerWithin, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { AnimatePresence, motion } from "motion/react";
import { Check, GripVertical, Hand, Undo2, X } from "lucide-react";
import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { projectName } from "@/lib/projectName";
import { kashida } from "@/lib/typography";
import { cx, PLATE_TONE, ProjectMark, WeightTotal } from "@/components/ui";
import { DueLabel } from "./TaskRow";
import { capacityOf } from "@/lib/metrics";
import { useMe, useStore } from "@/lib/store";
import { useUI } from "@/lib/ui";
import { useHoldPageBehind } from "@/lib/holdPageBehind";
import type { Member, Project, Task } from "@/lib/types";
import { COLOR, SPRING } from "@/lib/design/tokens";
import { Overlay } from "@/components/ui/Overlay";

const MINE = "mine-zone";
const POOL = "pool-zone";

export function UnclaimedPanel({ tasks, projects, onClose }: { tasks: Task[]; projects: Project[]; onClose: () => void }) {
  const common = useTranslations("common");
  const text = useTranslations("unclaimed");
  const me = useMe()!;
  const take = useStore((s) => s.take);
  const assign = useStore((s) => s.assign);
  const say = useUI((s) => s.say);
  const [dragging, setDragging] = useState<Task | null>(null);
  const [taken, setTaken] = useState<Task[]>([]);
  const overlay = useHoldPageBehind<HTMLDivElement>();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const grab = (t: Task) => {
    take(t.id);
    setTaken((x) => [t, ...x]);
    say(text("takenToast", {title: t.title}));
  };

  const release = (t: Task) => {
    assign(t.id, null);
    setTaken((x) => x.filter((y) => y.id !== t.id));
    say(text("returnedToast", {title: t.title}));
  };

  const onEnd = (e: DragEndEvent) => {
    setDragging(null);
    const t = tasks.find((x) => x.id === e.active.id);
    if (t && e.over?.id === MINE) return grab(t);
    const back = taken.find((x) => x.id === e.active.id);
    if (back && e.over?.id === POOL) release(back);
  };

  const groups = projects.map((p) => ({ project: p, tasks: tasks.filter((t) => t.projectId === p.id) })).filter((g) => g.tasks.length);

  return createPortal(
    <Overlay ref={overlay} className="flex items-end justify-center overscroll-contain sm:items-center sm:p-6" onClick={onClose}>
      <motion.div
        initial={{ y: 40, scale: 0.98 }}
        animate={{ y: 0, scale: 1 }}
        exit={{ y: 30, opacity: 0 }}
        transition={SPRING.sheet}
        onClick={(e) => e.stopPropagation()}
        className="relative flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-t-28 bg-surface-overlay shadow-dialog sm:rounded-28"
      >
        <div className="flex items-start justify-between gap-4 px-6 pt-6 pb-4">
          <div>
            <div className="eyebrow text-muted">{text("eyebrow")}</div>
            <h2 aria-label={text("title")} className="display text-32">{kashida(text("title"))}</h2>
            <p className="text-legacy-0.9 text-muted">{text("help")}</p>
          </div>
          <button onClick={onClose} className="rounded-full p-1.5 text-muted hover:bg-surface-2 hover:text-text" aria-label={text("close")}>
            <X size={20} />
          </button>
        </div>

        <DndContext sensors={sensors} collisionDetection={pointerWithin} onDragStart={(e) => setDragging(tasks.find((t) => t.id === e.active.id) ?? taken.find((t) => t.id === e.active.id) ?? null)} onDragEnd={onEnd} onDragCancel={() => setDragging(null)}>
          <div className="grid min-h-0 flex-1 gap-5 overflow-y-auto px-6 pb-6 md:grid-cols-[minmax(0,1fr)_17rem] md:overflow-hidden">
            <Pool active={!!dragging && taken.some((t) => t.id === dragging.id)}>
              {groups.length === 0 && (
                <div className="flex flex-col items-center gap-2 rounded-18 border border-dashed border-line-strong py-12 text-center">
                  <Check size={26} strokeWidth={1.6} className="text-green" />
                  <div className="display text-20">{text("empty")}</div>
                  <div className="text-legacy-0.85 text-muted">{text("emptyHelp")}</div>
                </div>
              )}
              {groups.map(({ project, tasks: list }) => (
                <div key={project.id}>
                  <div className="mb-2 flex items-center gap-2 text-legacy-0.9 font-medium">
                    <ProjectMark project={project} size={22} /> {projectName(project, common("lockedProject"))}
                    <span className="num text-12 text-faint">{list.length}</span>
                  </div>
                  <div className="space-y-2">
                    <AnimatePresence initial={false}>
                      {list.map((t) => (
                        <DraggableTask key={t.id} task={t} onTake={() => grab(t)} />
                      ))}
                    </AnimatePresence>
                  </div>
                </div>
              ))}
            </Pool>

            <MineZone active={!!dragging && !taken.some((t) => t.id === dragging.id)} taken={taken} me={me} projectIds={projects.map((p) => p.id)} dragPoints={dragging && !taken.some((t) => t.id === dragging.id) ? (dragging.points ?? 0) : 0} onRelease={release} />
          </div>
          <DragOverlay dropAnimation={{ duration: 180 }}>{dragging && <TaskCard task={dragging} overlay />}</DragOverlay>
        </DndContext>
      </motion.div>
    </Overlay>,
    document.body,
  );
}

function Pool({ active, children }: { active: boolean; children: React.ReactNode }) {
  const t = useTranslations("unclaimed");
  const { setNodeRef, isOver } = useDroppable({ id: POOL });
  return (
    <CurvedScrollArea ref={setNodeRef} label={t("poolLabel")} className={cx("min-w-0 rounded-18 transition", active && "outline-2 -outline-offset-2 outline-dashed", active && (isOver ? "bg-blue/8 outline-blue" : "outline-line-strong"))} style={{ borderRadius: 18 }} viewportClassName="md:pe-1" contentClassName="space-y-5" minWidth={768}>
      {active && <div className="sticky top-0 z-raised -mb-2 text-center text-legacy-0.8 font-medium text-muted">{t(isOver ? "dropReturn" : "dragReturn")}</div>}
      {children}
    </CurvedScrollArea>
  );
}

function MineZone({ active, taken, me, dragPoints, projectIds, onRelease }: { active: boolean; taken: Task[]; me: Member; dragPoints: number; projectIds: string[]; onRelease: (t: Task) => void }) {
  const t = useTranslations("unclaimed");
  const { setNodeRef, isOver } = useDroppable({ id: MINE });
  const tasks = useStore((s) => s.tasks);
  const sprints = useStore((s) => s.sprints);
  const mine = useMemo(() => {
    const act = new Set(sprints.filter((sp) => sp.status === "active").map((sp) => sp.id));
    return tasks.filter((t) => t.assigneeId === me.id && t.status !== "done" && t.sprintId && act.has(t.sprintId) && t.points);
  }, [tasks, sprints, me.id]);
  const capacity = useMemo(() => {
    const mineProjects = new Set(projectIds);
    return sprints.filter((sp) => sp.status === "active" && mineProjects.has(sp.projectId)).reduce((a, sp) => a + capacityOf(sp, me), 0);
  }, [sprints, projectIds, me]);
  const plates = mine.map((t) => t.points as number).sort((a, b) => b - a);
  const load = plates.reduce((a, b) => a + b, 0);
  const preview = isOver ? dragPoints : 0;
  return (
    <div
      ref={setNodeRef}
      className={cx(
        "flex flex-col items-center rounded-22 border-2 border-dashed p-5 text-center transition-colors max-md:order-first md:h-full",
        isOver ? "border-green bg-green/10" : active ? "border-blue/60 bg-blue/5" : "border-line-strong bg-surface-2/50",
      )}
    >
      <div className="display py-[0.1em] text-legacy-1.6">{t("mine")}</div>
      <div className="text-legacy-0.8 text-muted">{isOver ? t("dropTake") : active ? t("dropHere") : t("dragHere", {name: me.name.split(" ")[0]})}</div>

      <LiftBar plates={plates} preview={preview} load={load} capacity={capacity} />

      {taken.length > 0 && (
        <div className="mt-4 w-full space-y-1.5 text-start">
          <AnimatePresence initial={false}>
            {taken.map((t) => (
              <TakenItem key={t.id} task={t} onRelease={() => onRelease(t)} />
            ))}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}

function LiftBar({ plates, preview, load, capacity }: { plates: number[]; preview: number; load: number; capacity: number }) {
  const t = useTranslations("unclaimed");
  const MAX = 6;
  const shown = plates.slice(0, MAX);
  const hidden = plates.length - shown.length;
  const cy = 62;
  const W = 11;
  const GAP = 2.5;
  const after = load + preview;
  const limited = capacity > 0;
  const over = limited && after > capacity;
  const full = limited && after === capacity;
  const left = limited ? capacity - after : 0;
  const status = !limited
    ? t("noLimit")
    : over
      ? t("overCapacity", {n: after - capacity})
      : full
        ? t("atCapacity")
        : after === 0
          ? t("emptyCapacity")
          : t("remainingCapacity", {n: left});
  const segs = Math.max(capacity, after, 1);
  const bar = over ? "var(--red)" : "var(--faint)";

  const plate = (v: number, i: number, side: 1 | -1, ghost = false) => {
    const h = 20 + v * 4.6;
    const x = side === 1 ? 128 + i * (W + GAP) : 112 - i * (W + GAP) - W;
    return (
      <motion.g
        key={`${side}-${i}-${ghost ? "g" : v}`}
        initial={{ scaleY: 0, opacity: 0 }}
        animate={{ scaleY: 1, opacity: ghost ? 0.45 : 1 }}
        transition={{ ...SPRING.bar, delay: ghost ? 0 : i * 0.04 }}
        style={{ transformBox: "fill-box", transformOrigin: "center" }}
      >
        <rect x={x} y={cy - h / 2} width={W} height={h} rx="3.5" fill={PLATE_TONE[v] ?? "var(--blue)"} stroke={ghost ? "var(--text)" : "none"} strokeDasharray={ghost ? "3 2.5" : undefined} />
        {!ghost && <rect x={x + 2} y={cy - h / 2 + 4} width="2" height={h - 8} rx="1" fill={COLOR.white} opacity="0.35" />}
      </motion.g>
    );
  };

  return (
    <div className="mt-5 w-full">
      <svg viewBox="0 0 240 124" className="mx-auto block w-full max-w-[220px]" aria-hidden>
        <ellipse cx="120" cy="116" rx="86" ry="3.5" fill="currentColor" opacity="0.08" />
        <motion.g animate={{ rotate: over ? [0, -1.2, 1.2, 0] : 0 }} transition={{ duration: 0.6, repeat: over ? Infinity : 0, repeatDelay: 1.4 }} style={{ transformBox: "fill-box", transformOrigin: "center" }}>
          <rect x="6" y={cy - 2.5} width="228" height="5" rx="2.5" fill={bar} opacity="0.7" />
          <rect x="6" y={cy - 5} width="6" height="10" rx="2" fill={bar} />
          <rect x="228" y={cy - 5} width="6" height="10" rx="2" fill={bar} />
          <rect x="100" y={cy - 4} width="40" height="8" rx="2" fill={bar} opacity="0.5" />
          {shown.map((v, i) => plate(v, i, 1))}
          {shown.map((v, i) => plate(v, i, -1))}
          {preview > 0 && plate(preview, shown.length, 1, true)}
          {preview > 0 && plate(preview, shown.length, -1, true)}
        </motion.g>
        {hidden > 0 && (
          <text x="120" y="22" textAnchor="middle" fontSize="11" fill="currentColor" opacity="0.5" className="num">
            +{hidden}
          </text>
        )}
      </svg>

      <div className="mt-2 flex items-baseline justify-center gap-1.5">
        <span className={cx("num text-24 leading-none font-bold transition-colors", over && "text-red")}>{after}</span>
        {limited && <span className="num text-13 text-faint">/ {capacity}</span>}
        <span className="text-12 text-muted">{t("points")}</span>
      </div>
      {limited && (
        <div className="mx-auto mt-2.5 flex max-w-[200px] gap-[3px]">
          {Array.from({ length: segs }, (_, i) => {
            const filled = i < load;
            const ghost = !filled && i < after;
            const beyond = i >= capacity;
            const bg = beyond && (filled || ghost) ? "var(--red)" : filled ? (i >= capacity - 2 ? "var(--yellow)" : "var(--green)") : ghost ? "color-mix(in oklab, var(--green) 45%, transparent)" : "var(--line-strong)";
            return <span key={i} className="h-1.5 flex-1 rounded-full transition-colors" style={{ background: bg }} />;
          })}
        </div>
      )}
      <div className={cx("mt-2 text-12 font-medium", over ? "text-red" : "text-muted")}>{status}</div>
    </div>
  );
}

function TakenItem({ task, onRelease }: { task: Task; onRelease: () => void }) {
  const t = useTranslations("unclaimed");
  const { setNodeRef, listeners, attributes, isDragging } = useDraggable({ id: task.id });
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: -8, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, x: 30, transition: { duration: 0.2 } }}
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      className={cx("flex cursor-grab touch-none items-center gap-2 rounded-legacy-11 bg-surface py-1.5 ps-3 pe-1.5 text-legacy-0.8 outline-none hairline active:cursor-grabbing", isDragging && "opacity-30")}
    >
      <Check size={13} strokeWidth={2.4} className="shrink-0 text-green" />
      <span className="min-w-0 flex-1 truncate">{task.title}</span>
      <button
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onRelease();
        }}
        className="flex shrink-0 items-center gap-1 rounded-8 px-2 py-1 text-legacy-0.72 font-medium text-muted transition hover:bg-surface-2 hover:text-text"
        aria-label={t("returnTask", {title: task.title})}
      >
        <Undo2 size={12} strokeWidth={2} className="rtl:scale-x-[-1]" /> {t("return")}
      </button>
    </motion.div>
  );
}

function DraggableTask({ task, onTake }: { task: Task; onTake: () => void }) {
  const { setNodeRef, listeners, attributes, isDragging } = useDraggable({ id: task.id });
  return (
    <motion.div layout exit={{ opacity: 0, x: -40, transition: { duration: 0.2 } }} ref={setNodeRef} {...listeners} {...attributes} className={cx("touch-none outline-none", isDragging && "opacity-30")}>
      <TaskCard task={task} onTake={onTake} />
    </motion.div>
  );
}

function TaskCard({ task, onTake, overlay }: { task: Task; onTake?: () => void; overlay?: boolean }) {
  const t = useTranslations("unclaimed");
  return (
    <div className={cx("flex cursor-grab items-center gap-3 rounded-14 border-[0.5px] border-line-strong bg-surface p-3 active:cursor-grabbing", overlay && "rotate-[-2deg] shadow-dragged")}>
      <GripVertical size={16} className="shrink-0 text-faint max-sm:hidden" />
      <div className="min-w-0 flex-1">
        <div className="truncate text-legacy-0.95 font-medium">{task.title}</div>
        <div className="flex items-center gap-2 text-12 text-faint">
          <span className="num">{task.key}</span>
          <DueLabel date={task.dueDate} />
        </div>
      </div>
      <WeightTotal points={task.points ?? 0} />
      {onTake && (
        <button
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onTake();
          }}
          className="flex shrink-0 items-center gap-1 rounded-legacy-9 bg-blue/12 px-2.5 py-1 text-legacy-0.78 font-medium text-blue transition hover:bg-blue hover:text-white"
        >
          <Hand size={13} /> {t("take")}
        </button>
      )}
    </div>
  );
}
