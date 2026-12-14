"use client";
import { workdaysLeft } from "@/lib/workweek";

import { motion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { AlertTriangle, ArrowLeft } from "lucide-react";
import { Avatar, cx, PLATE_TONE } from "@/components/ui";
import { fmt } from "@/lib/format";
import { useStore } from "@/lib/store";
import { useUI } from "@/lib/ui";
import type { Task } from "@/lib/types";
import { COLOR, SPRING } from "@/lib/design/tokens";
import { SURFACE } from "@/components/ui/surface";

export const SPRINT_CARD = `${SURFACE.card} flex min-w-0 flex-col gap-3 p-5`;
const CARD = SPRINT_CARD;

export function SprintBattery({ start, end, closed }: { start: string; end: string; closed?: boolean }) {
  const t = useTranslations("sprintGauges");
  const locale = useLocale();
  const counted = workdaysLeft(start, end);
  const days = Math.max(1, counted.total), left = closed ? 0 : counted.left;
  const ratio = left / days;
  const tone = left === 0 ? "var(--red)" : ratio <= 0.2 ? "var(--red)" : ratio <= 0.4 ? "var(--yellow)" : "var(--green)";
  const GAP = days > 20 ? 2 : 3;
  const cw = (206 - GAP * (days - 1)) / days;
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className={CARD}>
      <div>
        <div className="eyebrow text-muted">{t("battery")}</div>
        <div className="mt-1 flex items-baseline gap-1.5">
          <span className="num text-36 leading-none font-light" style={{ color: left <= 2 ? tone : undefined }}>
            {left}
          </span>
          <span className="text-13 font-medium text-muted">{t("daysRemainingLabel", { n: left })}</span>
        </div>
        <div className="mt-1 text-13 text-muted">{t("endsOn", { date: fmt(end, "EEEE d MMM", locale) })}</div>
      </div>
      <svg viewBox="0 0 240 64" className="h-auto max-h-[58px] w-full" role="img" aria-label={t("daysRemaining", { left, total: days })}>
        <rect x="14" y="6" width="222" height="52" rx="15" fill="none" stroke="currentColor" strokeOpacity="0.28" strokeWidth="3" />
        <rect x="2" y="24" width="8" height="16" rx="3" fill="currentColor" fillOpacity="0.28" />
        {Array.from({ length: days }, (_, i) => {
          const filled = i < left;
          const x = 228 - (i + 1) * cw - i * GAP;
          const current = filled && i === left - 1;
          return (
            <motion.rect
              key={i}
              x={x}
              y={15}
              width={cw}
              height={34}
              rx={Math.min(4, cw / 2)}
              fill={filled ? tone : "currentColor"}
              initial={{ opacity: 0 }}
              animate={{ opacity: filled ? (current ? [1, 0.45, 1] : 1) : 0.1 }}
              transition={current ? { duration: 1.8, repeat: Infinity, ease: "easeInOut" } : { delay: i * 0.025 }}
            />
          );
        })}
      </svg>
    </motion.div>
  );
}

const DENOMS = [13, 8, 5, 3, 2, 1];
function toPlates(n: number) {
  const out: number[] = [];
  for (const d of DENOMS) while (n >= d) (out.push(d), (n -= d));
  return out;
}

export function SprintBarbell({ done, total, left, review = 0 }: { done: number; total: number; left: number; review?: number }) {
  const t = useTranslations("sprintGauges");
  const MAX = 6;
  const solid = toPlates(done).slice(0, MAX);
  const ghost = toPlates(Math.max(0, total - done)).slice(0, MAX - solid.length);
  const W = 10;
  const GAP = 2.5;
  const cy = 32;
  const pct = total ? Math.round((done / total) * 100) : 0;

  const plate = (v: number, i: number, side: 1 | -1, isGhost: boolean) => {
    const h = 14 + v * 3.4;
    const x = side === 1 ? 146 + i * (W + GAP) : 94 - i * (W + GAP) - W;
    return isGhost ? (
      <motion.rect key={`g${side}${i}`} x={x} y={cy - h / 2} width={W} height={h} rx="3.5" fill="none" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.5" strokeDasharray="3 2.5" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.3 + i * 0.04 }} />
    ) : (
      <motion.g key={`s${side}${i}`} initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ ...SPRING.bar, delay: i * 0.05 }} style={{ transformBox: "fill-box", transformOrigin: "center" }}>
        <rect x={x} y={cy - h / 2} width={W} height={h} rx="3.5" fill={PLATE_TONE[v]} />
        <rect x={x + 2} y={cy - h / 2 + 4} width="2" height={h - 8} rx="1" fill={COLOR.white} opacity="0.35" />
      </motion.g>
    );
  };

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }} className={CARD}>
      <div>
        <div className="eyebrow text-muted">{t("liftedWeight")}</div>
        <div className="mt-1 flex items-baseline gap-1.5">
          <span className="num text-36 leading-none font-light">{done}</span>
          <span className="num text-15 text-faint">/ {total}</span>
          <span className="text-13 font-medium text-muted">{t("weightOf", { pct })}</span>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-13 text-muted">
          <span>{t("tasksRemaining", { n: left })}</span>
          {review > 0 && (
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="size-2 rounded-full" style={{ background: "var(--yellow)" }} />
              {t("reviewWeight", { n: review })}
            </span>
          )}
        </div>
      </div>
      <svg viewBox="0 0 240 64" className="h-auto max-h-[58px] w-full" role="img" aria-label={t("lifted", { done, total })}>
        <rect x="4" y={cy - 2} width="232" height="4" rx="2" fill="currentColor" fillOpacity="0.4" />
        <rect x="4" y={cy - 5} width="6" height="10" rx="2" fill="currentColor" fillOpacity="0.55" />
        <rect x="230" y={cy - 5} width="6" height="10" rx="2" fill="currentColor" fillOpacity="0.55" />
        <rect x="90" y={cy - 4} width="60" height="8" rx="2" fill="currentColor" fillOpacity="0.25" />
        {solid.map((v, i) => plate(v, i, 1, false))}
        {solid.map((v, i) => plate(v, i, -1, false))}
        {ghost.map((v, i) => plate(v, solid.length + i, 1, true))}
        {ghost.map((v, i) => plate(v, solid.length + i, -1, true))}
      </svg>
    </motion.div>
  );
}

export function BlockersCard({ tasks }: { tasks: Task[] }) {
  const t = useTranslations("sprintGauges");
  const members = useStore((s) => s.members);
  const openTask = useUI((s) => s.openTask);
  if (tasks.length === 0) return null;
  const shown = tasks.slice(0, 2);
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }} className="flex min-w-0 flex-col gap-3 rounded-20 p-5 shadow-card" style={{ background: "var(--red)", color: COLOR.white }}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="eyebrow opacity-80">{t("needsHelp")}</div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="num text-36 leading-none font-light">{tasks.length}</span>
            <span className="text-13 font-medium opacity-85">{t("blockerLabel", { n: tasks.length })}</span>
          </div>
        </div>
        <span className="relative mt-1 flex h-9 w-9 items-center justify-center rounded-full bg-black/20">
          <motion.span className="absolute inset-0 rounded-full bg-white/30" animate={{ scale: [1, 1.5], opacity: [0.5, 0] }} transition={{ duration: 1.6, repeat: Infinity }} />
          <AlertTriangle size={17} strokeWidth={2} className="relative" />
        </span>
      </div>
      <div className="space-y-1.5">
        {shown.map((t) => {
          const who = members.find((m) => m.id === t.assigneeId);
          return (
            <button key={t.id} onClick={() => openTask(t.id)} className="group flex w-full items-center gap-2 rounded-12 bg-black/20 px-2.5 py-2 text-start text-13 font-medium transition hover:bg-black/30">
              {who ? <Avatar member={who} size={20} /> : <span className="h-5 w-5 rounded-full bg-white/25" />}
              <span className="min-w-0 flex-1 truncate">{t.title}</span>
              <ArrowLeft size={14} className="shrink-0 opacity-60 transition ltr:rotate-180 group-hover:opacity-100 rtl:group-hover:-translate-x-0.5 ltr:group-hover:translate-x-0.5" />
            </button>
          );
        })}
        {tasks.length > shown.length && <div className={cx("px-1 text-12 opacity-80")}>{t("moreBlockers", { n: tasks.length - shown.length })}</div>}
      </div>
    </motion.div>
  );
}

export function MemberLift({ plates, capacity }: { plates: number[]; capacity: number }) {
  const t = useTranslations("sprintGauges");
  const sorted = [...plates].sort((a, b) => b - a);
  const load = sorted.reduce((a, b) => a + b, 0);
  const over = Math.max(0, load - capacity);
  const MAX = 6;
  const shown = sorted.slice(0, MAX);
  const hidden = sorted.length - shown.length;
  const ghost = over || load >= capacity ? [] : toPlates(capacity - load).slice(0, MAX - shown.length);
  const W = 10;
  const GAP = 2.5;
  const cy = 30;
  const sag = Math.min(11, over * 2.5);
  const dy = (x: number) => sag * Math.pow((x - 120) / 114, 2);
  const status = capacity === 0 ? "" : over ? t("overCapacity", { n: over }) : load === capacity ? t("atCapacity") : load === 0 ? t("noLoad") : t("roomFor", { n: capacity - load });
  const segs = Math.max(capacity, load, 1);

  const plate = (v: number, i: number, side: 1 | -1, isGhost: boolean) => {
    const h = 14 + v * 3.2;
    const x = side === 1 ? 146 + i * (W + GAP) : 94 - i * (W + GAP) - W;
    const cx = x + W / 2;
    const d = dy(cx);
    const rot = side * (d / 114) * 18 * Math.sign(cx - 120) * side;
    const tr = `translate(0 ${d}) rotate(${over ? rot * 0.9 : 0} ${cx} ${cy})`;
    return isGhost ? (
      <rect key={`g${side}${i}`} x={x} y={cy - h / 2} width={W} height={h} rx="3.5" fill="none" stroke="currentColor" strokeOpacity="0.3" strokeWidth="1.5" strokeDasharray="3 2.5" />
    ) : (
      <g key={`s${side}${i}`} transform={tr}>
        <rect x={x} y={cy - h / 2} width={W} height={h} rx="3.5" fill={PLATE_TONE[v]} />
        {over > 0 && <rect x={x} y={cy - h / 2} width={W} height={h} rx="3.5" fill="none" stroke="var(--red)" strokeWidth="2" />}
        <rect x={x + 2} y={cy - h / 2 + 4} width="2" height={h - 8} rx="1" fill={COLOR.white} opacity="0.35" />
      </g>
    );
  };

  return (
    <div>
      <div className="flex items-end justify-between gap-2">
        <div className="flex items-baseline gap-1.5">
          <span className={cx("num text-28 leading-none font-light", over > 0 && "font-bold text-red")}>{load}</span>
          <span className="num text-13 text-faint">/ {capacity}</span>
          <span className="text-12 text-muted">{t("weight")}</span>
        </div>
        {status && (
          <span className={cx("flex items-center gap-1 rounded-full px-2.5 py-1 text-12 font-medium", over > 0 ? "bg-red/12 text-red" : "bg-surface-2 text-muted")}>
            {over > 0 && <AlertTriangle size={12} strokeWidth={2.2} />}
            {status}
          </span>
        )}
      </div>
      <motion.svg viewBox="0 0 240 64" className="mt-1.5 h-auto max-h-[64px] w-full" role="img" aria-label={t("load", { load, capacity })} animate={over ? { x: [0, -1.2, 1.2, -0.8, 0] } : { x: 0 }} transition={over ? { duration: 0.5, repeat: Infinity, repeatDelay: 1.6 } : undefined}>
        <ellipse cx="120" cy="60" rx="80" ry="2.5" fill="currentColor" opacity="0.08" />
        <path d={`M4 ${cy + sag} Q120 ${cy - sag * 0.6 - 0.001} 236 ${cy + sag}`} fill="none" stroke={over ? "var(--red)" : "currentColor"} strokeOpacity={over ? 0.8 : 0.4} strokeWidth="4" strokeLinecap="round" />
        <rect x="92" y={cy - 4} width="56" height="8" rx="2" fill={over ? "var(--red)" : "currentColor"} fillOpacity={over ? 0.5 : 0.25} />
        {shown.map((v, i) => plate(v, i, 1, false))}
        {shown.map((v, i) => plate(v, i, -1, false))}
        {ghost.map((v, i) => plate(v, shown.length + i, 1, true))}
        {ghost.map((v, i) => plate(v, shown.length + i, -1, true))}
        {hidden > 0 && (
          <text x="120" y="10" textAnchor="middle" fontSize="11" fill="currentColor" opacity="0.5" className="num">
            +{hidden}
          </text>
        )}
      </motion.svg>
      {capacity > 0 && (
        <div className="mt-1.5 flex gap-[3px]">
          {Array.from({ length: segs }, (_, i) => {
            const filled = i < load;
            const beyond = i >= capacity;
            return <span key={i} className="h-1 flex-1 rounded-full" style={{ background: filled ? (beyond ? "var(--red)" : i >= capacity - 2 ? "var(--yellow)" : "var(--green)") : "var(--line-strong)" }} />;
          })}
        </div>
      )}
    </div>
  );
}
