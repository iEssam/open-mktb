"use client";

import { isComposingKey } from "@/lib/keyboard";

import { useSprintFormatter } from "@/lib/useSprintFormatter";
import { DndContext, DragOverlay, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent, type DragOverEvent } from "@dnd-kit/core";
import { AnimatePresence, motion } from "motion/react";
import { ArrowUpRight, CalendarDays, Check, ClipboardList, FileUp, GripVertical, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Button, cx, Empty } from "@/components/ui";
import { parseTaskPaste, type TaskDraft } from "@/lib/domain/bulkTasks";
import { taskTitleFits } from "@/lib/domain/tasks";
import { planMove, rankAtEnd, RANK_STEP, sortByRank } from "@/lib/domain/rank";
import { useStore } from "@/lib/store";
import { useUI } from "@/lib/ui";
import type { Project, Task } from "@/lib/types";
import { useRequestTaskDelete } from "@/components/task/menus";
import { useShallow } from "zustand/react/shallow";
import { FilterChip, Kbd } from "./prepParts";
import { useTextLimit } from "@/components/ui/useTextLimit";
import { exceedsTextLimit, ImportLimitError, INPUT_LIMITS } from "@/lib/inputLimits";
import { SURFACE } from "@/components/ui/surface";

export function PrepWrite({ project, onImport }: { project: Project; onImport: () => void }) {
  const t = useTranslations("prepWrite");
  const { sprintLabel } = useSprintFormatter();
  const { tasks, sprints, setRanks } = useStore(useShallow((s) => ({ tasks: s.tasks, sprints: s.sprints, setRanks: s.setRanks })));
  const planning = sprints.find((s) => s.projectId === project.id && s.status === "planning");
  const backlog = useMemo(() => sortByRank(tasks.filter((t) => t.projectId === project.id && t.sprintId === null && t.status !== "done")), [tasks, project.id]);
  const [onlyBare, setOnlyBare] = useState(false);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const bare = backlog.filter((t) => !t.description.trim()).length;
  const rows = onlyBare ? backlog.filter((t) => !t.description.trim()) : backlog;

  useEffect(() => {
    if (!fresh.size) return;
    const last = [...fresh].pop();
    requestAnimationFrame(() => document.querySelector(`[data-rank-row="${last}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
    const t = setTimeout(() => setFresh(new Set()), 2400);
    return () => clearTimeout(t);
  }, [fresh]);

  const move = (id: string, toIndex: number) => {
    const ranks = planMove(backlog, id, toIndex);
    if (Object.keys(ranks).length) setRanks(project.id, ranks);
  };

  return (
    <div className="space-y-4">
      <Composer project={project} backlog={backlog} onAdded={(ids) => { setOnlyBare(false); setFresh(new Set(ids)); }} />

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="display text-18">{t("backlog")}</span>
          <span className="text-13 text-muted">
            {t("backlogCount", {n: backlog.length})}
          </span>
          <FilterChip on={onlyBare} onClick={() => setOnlyBare((v) => !v)} count={bare}>{t("noDescription")}</FilterChip>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {planning && (
            <Link href={`/projects/${project.id}/planning`} className="inline-flex h-8 items-center gap-1.5 rounded-10 px-3 text-13 font-medium text-blue hover:bg-blue/10">
              <CalendarDays size={14} aria-hidden="true" /> {t("planSprint", {sprint: sprintLabel(planning)})}
            </Link>
          )}
          <Button variant="ghost" className="!h-8" onClick={onImport}>
            <FileUp size={15} /> {t("importJira")}
          </Button>
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="rounded-20 border-[0.5px] border-dashed border-line-strong py-10">
          <Empty icon={ClipboardList} title={t(onlyBare ? "allDescribed" : "emptyBacklog")} text={onlyBare ? undefined : t("emptyHelp")} />
        </div>
      ) : (
        <RankedList rows={rows} canDrag={!onlyBare} fresh={fresh} onMove={move} />
      )}
      {rows.length > 1 && (
        <p className="text-12 text-faint">
          {onlyBare ? t("filteredHelp") : t.rich("rankHelp", {up: () => <Kbd>↑</Kbd>, down: () => <Kbd>↓</Kbd>})}
        </p>
      )}
    </div>
  );
}


type PastedDraft = TaskDraft & { editTitle: boolean; editDescription: boolean };

function Composer({ project, backlog, onAdded }: { project: Project; backlog: Task[]; onAdded: (ids: string[]) => void }) {
  const t = useTranslations("prepWrite");
  const limitText = useTranslations("inputLimits");
  const limits = useTextLimit();
  const { addTask, updateTask, setRanks } = useStore(useShallow((s) => ({ addTask: s.addTask, updateTask: s.updateTask, setRanks: s.setRanks })));
  const say = useUI((u) => u.say);
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [paste, setPaste] = useState<PastedDraft[] | null>(null);
  const [skip, setSkip] = useState<Set<number>>(new Set());
  const titleRef = useRef<HTMLInputElement>(null);
  const descRef = useRef<HTMLTextAreaElement>(null);
  useAutoHeight(descRef, desc, 220);

  const create = (drafts: TaskDraft[]) => {
    if (drafts.some(({ title, description }) => limits.reject("taskTitle", title) || limits.reject("taskDescription", description))) return false;
    const allRanked = backlog.length > 0 && backlog.every((t) => typeof t.rank === "number");
    let next = rankAtEnd(backlog);
    const ranks: Record<string, number> = {};
    const ids = drafts.map((d) => {
      const id = addTask(project.id, d.title, null);
      if (d.description) updateTask(id, { description: d.description });
      if (allRanked) { ranks[id] = next; next += RANK_STEP; }
      return id;
    });
    if (Object.keys(ranks).length) setRanks(project.id, ranks);
    say(t("added", {n: ids.length}));
    onAdded(ids);
    return true;
  };

  const saveOne = () => {
    const t = title.replace(/\s+/g, " ").trim();
    if (!t) return titleRef.current?.focus();
    if (!create([{ title: t, description: desc.trim() }])) return;
    setTitle("");
    setDesc("");
    titleRef.current?.focus();
  };

  const chosen = paste?.filter((_, i) => !skip.has(i)) ?? [];
  const hasInvalidDraft = chosen.some((draft) => !draft.title.trim() || !taskTitleFits(draft.title) || exceedsTextLimit("taskDescription", draft.description));
  const editDraft = (index: number, field: keyof TaskDraft, value: string) =>
    setPaste((drafts) => drafts?.map((draft, i) => i === index ? { ...draft, [field]: value } : draft) ?? null);

  return (
    <div className={cx(SURFACE.card, "p-3 transition focus-within:border-blue/60")}>
      {paste ? (
        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1">
            <span className="text-13 font-medium">{t("pasteCount", {chosen: chosen.length, total: paste.length})}</span>
            <span className="text-12 text-faint">{t("pasteHelp")}</span>
          </div>
          <ol className="max-h-80 space-y-1 overflow-y-auto">
            {paste.map((d, i) => {
              const off = skip.has(i);
              return (
                <li key={i} className={cx("flex items-start gap-2.5 rounded-12 px-2.5 py-2 transition", off ? "opacity-40" : "bg-surface-2/60")}>
                  <span className="num mt-0.5 w-5 shrink-0 text-center text-11 text-faint">{i + 1}</span>
                  <span className="min-w-0 flex-1">
                    {!off && d.editTitle ? (
                      <input dir="auto" {...limits.bind("taskTitle")} aria-label={t("newTitle")} required value={d.title} className="w-full rounded-lg bg-surface p-1 text-14"
                        onChange={(e) => editDraft(i, "title", e.target.value)} />
                    ) : <span className={cx("block truncate text-14 font-medium", off && "line-through")}>{d.title}</span>}
                    {!off && !taskTitleFits(d.title) && <span className="block text-12 text-red">{limitText("tooLong", { field: limitText("fields.taskTitle"), max: INPUT_LIMITS.taskTitle })}</span>}
                    {!off && d.editDescription ? (
                      <>
                        <textarea dir="auto" {...limits.bind("taskDescription")} aria-label={t("newDescription")} rows={2} value={d.description} className="w-full rounded-lg bg-surface p-1 text-13"
                          onChange={(e) => editDraft(i, "description", e.target.value)} />
                        {exceedsTextLimit("taskDescription", d.description) && <span className="block text-12 text-red">{limitText("tooLong", { field: limitText("fields.taskDescription"), max: INPUT_LIMITS.taskDescription })}</span>}
                      </>
                    ) : d.description ? <span className="line-clamp-2 whitespace-pre-line text-12 leading-5 text-muted">{d.description}</span> : <span className="text-11 text-faint">{t("noDescription")}</span>}
                  </span>
                  <button type="button" onClick={() => setSkip((s) => { const n = new Set(s); n.has(i) ? n.delete(i) : n.add(i); return n; })} aria-label={t(off ? "restore" : "exclude")}
                    className="grid size-6 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-3 hover:text-text">
                    {off ? <Check size={13} /> : <X size={13} />}
                  </button>
                </li>
              );
            })}
          </ol>
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => { setPaste(null); setSkip(new Set()); titleRef.current?.focus(); }}>{t("cancel")}</Button>
            <Button variant="solid" disabled={!chosen.length || hasInvalidDraft} onClick={() => {
              if (create(chosen.map((draft) => ({ title: draft.title.trim(), description: draft.description.trim() })))) {
                setPaste(null);
                setSkip(new Set());
                titleRef.current?.focus();
              }
            }}>
              {t("addCount", {n: chosen.length})}
            </Button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex items-center gap-2">
            <input
              ref={titleRef}
              dir="auto"
              value={title}
              {...limits.bind("taskTitle")}
              onChange={(e) => setTitle(e.target.value)}
              onPaste={(e) => {
                const text = e.clipboardData.getData("text/plain");
                if (!/\r|\n/.test(text.trim())) return limits.bind("taskTitle").onPaste(e);
                e.preventDefault();
                try {
                  const drafts = parseTaskPaste(text);
                  if (drafts.length) {
                    setPaste(drafts.map((draft) => ({
                      ...draft,
                      editTitle: !taskTitleFits(draft.title),
                      editDescription: exceedsTextLimit("taskDescription", draft.description),
                    })));
                    setSkip(new Set());
                  }
                } catch (error) {
                  if (!(error instanceof ImportLimitError)) throw error;
                  say(error.limit === "bulkTasks"
                    ? limitText("bulkCount", { max: INPUT_LIMITS.bulkTasks })
                    : limitText("bulkSize", { max: INPUT_LIMITS.bulkBytes / 1_048_576 }));
                }
              }}
              onKeyDown={(e) => {
                if (isComposingKey(e.nativeEvent)) return;
                if (e.key !== "Enter") return;
                e.preventDefault();
                if (e.metaKey || e.ctrlKey) saveOne();
                else if (title.trim()) descRef.current?.focus();
              }}
              aria-label={t("newTitle")}
              placeholder={t("newTitlePlaceholder")}
              className="h-10 min-w-0 flex-1 bg-transparent px-2 text-15 font-medium !outline-none placeholder:font-normal placeholder:text-faint"
            />
            <Button variant="solid" className="!h-10 shrink-0" disabled={!title.trim()} onClick={saveOne}>{t("add")}</Button>
          </div>
          <textarea
            {...limits.bind("taskDescription")}
            dir="auto"
            ref={descRef}
            rows={1}
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            onKeyDown={(e) => {
              if (isComposingKey(e.nativeEvent)) return;
              if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); saveOne(); }
              else if (e.key === "Backspace" && !desc && e.currentTarget.selectionStart === 0) { e.preventDefault(); titleRef.current?.focus(); }
            }}
            aria-label={t("newDescription")}
            placeholder={t("newDescriptionPlaceholder")}
            className="block min-h-9 w-full resize-none bg-transparent px-2 py-1.5 text-14 leading-6 text-muted !outline-none placeholder:text-faint focus:text-text"
          />
          <div className="mt-1 hidden flex-wrap gap-x-3 gap-y-1 border-t-[0.5px] border-line px-2 pt-2 text-11 text-faint sm:flex">
            <span>{t.rich("enterHelp", {key: () => <Kbd>Enter</Kbd>})}</span>
            <span>{t.rich("newlineHelp", {shift: () => <Kbd>Shift</Kbd>, enter: () => <Kbd>Enter</Kbd>})}</span>
            <span>{t("pasteFormat")}</span>
          </div>
        </>
      )}
    </div>
  );
}


function RankedList({ rows, canDrag, fresh, onMove }: { rows: Task[]; canDrag: boolean; fresh: Set<string>; onMove: (id: string, toIndex: number) => void }) {
  const t = useTranslations("prepWrite");
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const index = new Map(rows.map((t, i) => [t.id, i]));
  const from = dragId ? index.get(dragId) ?? -1 : -1;
  const to = overId ? index.get(overId) ?? -1 : -1;
  const dragged = rows.find((t) => t.id === dragId);

  const end = (e: DragEndEvent) => {
    const id = String(e.active.id);
    const over = e.over ? index.get(String(e.over.id)) : undefined;
    setDragId(null);
    setOverId(null);
    if (over !== undefined && id !== String(e.over?.id)) onMove(id, over);
  };

  return (
    <DndContext sensors={sensors} onDragStart={(e) => { setDragId(String(e.active.id)); setOpenId(null); }} onDragOver={(e: DragOverEvent) => setOverId(e.over ? String(e.over.id) : null)} onDragEnd={end} onDragCancel={() => { setDragId(null); setOverId(null); }}>
      <ol className={cx(SURFACE.card, "overflow-hidden")} aria-label={t("rankedList")}>
        {rows.map((t, i) => (
          <RankRow
            key={t.id}
            task={t}
            n={i + 1}
            canDrag={canDrag}
            dragging={t.id === dragId}
            marker={dragId && t.id === overId && t.id !== dragId ? (to > from ? "after" : "before") : null}
            fresh={fresh.has(t.id)}
            open={openId === t.id}
            onOpen={() => setOpenId(openId === t.id ? null : t.id)}
            onStep={(d) => onMove(t.id, i + d)}
            last={i === rows.length - 1}
          />
        ))}
      </ol>
      <DragOverlay dropAnimation={{ duration: 160 }}>
        {dragged ? (
          <div className="flex w-max max-w-[min(480px,80vw)] items-center gap-3 rounded-14 border-[0.5px] border-line-strong bg-surface px-3 py-2.5 shadow-dragged">
            <GripVertical size={16} className="text-muted" />
            <span className="truncate text-14 font-medium">{dragged.title}</span>
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

function RankRow({ task, n, canDrag, dragging, marker, fresh, open, onOpen, onStep, last }: {
  task: Task; n: number; canDrag: boolean; dragging: boolean; marker: "before" | "after" | null; fresh: boolean; open: boolean; onOpen: () => void; onStep: (d: -1 | 1) => void; last: boolean;
}) {
  const t = useTranslations("prepWrite");
  const limits = useTextLimit();
  const requestTaskDelete = useRequestTaskDelete();
  const { updateTask, deleteTask } = useStore(useShallow((s) => ({ updateTask: s.updateTask, deleteTask: s.deleteTask })));
  const openTask = useUI((u) => u.openTask);
  const drag = useDraggable({ id: task.id, disabled: !canDrag });
  const drop = useDroppable({ id: task.id, disabled: !canDrag });
  const descRef = useRef<HTMLTextAreaElement>(null);
  const [desc, setDesc] = useState(task.description);
  useEffect(() => setDesc(task.description), [task.description]);
  useAutoHeight(descRef, open ? desc : "", 320);
  useEffect(() => { if (open) descRef.current?.focus(); }, [open]);
  const firstLine = task.description.trim().split("\n")[0];

  return (
    <li
      ref={drop.setNodeRef}
      data-rank-row={task.id}
      className={cx(
        "relative border-b-[0.5px] border-line transition-colors last:border-b-0",
        dragging ? "opacity-40" : fresh ? "bg-green/10" : open ? "bg-surface-2/40" : "hover:bg-surface-2/40",
      )}
    >
      {marker && <span className={cx("pointer-events-none absolute inset-x-3 z-raised h-0.5 rounded-full bg-blue", marker === "before" ? "-top-px" : "-bottom-px")} />}
      <div className="flex items-start gap-1.5 px-2 py-2 sm:gap-2 sm:px-3">
        <button
          ref={drag.setNodeRef}
          {...drag.listeners}
          {...drag.attributes}
          type="button"
          disabled={!canDrag}
          aria-label={t("rankTask", {title: task.title})}
          aria-roledescription={t("rankHandle")}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp" && n > 1) { e.preventDefault(); onStep(-1); requestAnimationFrame(() => focusHandle(task.id)); }
            else if (e.key === "ArrowDown" && !last) { e.preventDefault(); onStep(1); requestAnimationFrame(() => focusHandle(task.id)); }
          }}
          data-rank-handle={task.id}
          className={cx("mt-1 grid size-7 shrink-0 touch-none place-items-center rounded-8 text-faint transition", canDrag ? "cursor-grab hover:bg-surface-2 hover:text-text active:cursor-grabbing" : "opacity-30")}
        >
          <GripVertical size={16} />
        </button>
        <span className={cx("num mt-2 w-6 shrink-0 text-center text-12", n <= 3 ? "font-medium text-text" : "text-faint")}>{n}</span>
        <div className="min-w-0 flex-1">
          <input
            key={task.title}
            dir="auto"
            defaultValue={task.title}
            {...limits.bind("taskTitle")}
            aria-label={t("taskTitle")}
            onBlur={(e) => {
              const v = e.target.value.replace(/\s+/g, " ").trim();
              if (e.target.value === task.title || limits.reject("taskTitle", v, task.title)) return;
              if (v && v !== task.title) updateTask(task.id, { title: v });
              else e.target.value = task.title;
            }}
            onKeyDown={(e) => {
              if (isComposingKey(e.nativeEvent)) return;
              if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); }
              else if (e.key === "Escape") { e.currentTarget.value = task.title; e.currentTarget.blur(); }
            }}
            className="w-full truncate rounded-8 bg-transparent px-2 py-1 text-15 font-medium !outline-none transition hover:bg-surface-2 focus:bg-surface-2 focus:ring-2 focus:ring-blue/30"
          />
          {!open && (
            <button type="button" onClick={onOpen} className="block w-full truncate rounded-8 px-2 pb-0.5 text-start text-13 hover:bg-surface-2">
              {firstLine ? <span className="text-muted">{firstLine}</span> : <span className="text-yellow/90">{t("addDescription")}</span>}
            </button>
          )}
          <AnimatePresence initial={false}>
            {open && (
              <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
                <textarea
                  {...limits.bind("taskDescription")}
                  dir="auto"
                  ref={descRef}
                  value={desc}
                  onChange={(e) => setDesc(e.target.value)}
                  onBlur={() => {
                    if (desc.trim() !== task.description.trim() && !limits.reject("taskDescription", desc.trim(), task.description)) {
                      updateTask(task.id, { description: desc.trim() });
                    }
                  }}
                  onKeyDown={(e) => {
                    if (isComposingKey(e.nativeEvent)) return;
                    if (e.key === "Escape") { e.preventDefault(); onOpen(); }
                  }}
                  rows={2}
                  aria-label={t("taskDescription")}
                  placeholder={t("taskDescriptionPlaceholder")}
                  className="mt-1 block w-full resize-none rounded-10 border-[0.5px] border-line-strong bg-surface px-3 py-2 text-14 leading-6 !outline-none placeholder:text-faint focus:border-blue"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                  <span className="text-11 text-faint">{t.rich("autoSave", {key: () => <Kbd>Esc</Kbd>})}</span>
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => requestTaskDelete(task, deleteTask)} className="inline-flex h-7 items-center gap-1 rounded-8 px-2 text-12 text-muted hover:bg-red/10 hover:text-red">
                      <Trash2 size={13} /> {t("delete")}
                    </button>
                    <button type="button" onClick={onOpen} className="inline-flex h-7 items-center rounded-8 px-2.5 text-12 font-medium hover:bg-surface-2">{t("done")}</button>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        <span className="num mt-2 hidden shrink-0 text-12 text-faint sm:block" dir="ltr">{task.key}</span>
        <button type="button" onClick={() => openTask(task.id)} aria-label={t("openTask", {title: task.title})} title={t("openTaskTitle")} className="mt-1 grid size-7 shrink-0 place-items-center rounded-8 text-faint hover:bg-surface-2 hover:text-text">
          <ArrowUpRight size={15} />
        </button>
      </div>
    </li>
  );
}

const focusHandle = (id: string) => document.querySelector<HTMLButtonElement>(`[data-rank-handle="${id}"]`)?.focus();

function useAutoHeight(ref: React.RefObject<HTMLTextAreaElement | null>, value: string, max: number) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, max)}px`;
  }, [ref, value, max]);
}
