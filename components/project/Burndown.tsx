"use client";

import { motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { dirOf } from "@/i18n/config";
import { burndown } from "@/lib/metrics";
import type { Sprint, Task } from "@/lib/types";
import { EASE } from "@/lib/design/tokens";

export function Burndown({ sprint, tasks, color = "var(--blue)", height = 220 }: { sprint: Sprint; tasks: Task[]; color?: string; height?: number }) {
  const t = useTranslations("projectOverview");
  const rtl = dirOf(useLocale()) === "rtl";
  const { ideal, actual, peak, days } = burndown(sprint, tasks);
  const wrap = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(640);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(100, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = height;
  const pad = { t: 14, r: 12, b: 26, l: 34 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const max = Math.max(peak, 1);
  const x = (d: number) => rtl ? W - pad.r - (iw * d) / Math.max(days - 1, 1) : pad.l + (iw * d) / Math.max(days - 1, 1);
  const y = (v: number) => pad.t + ih - (ih * v) / max;
  const idealPath = ideal.map((v, d) => `${d ? "L" : "M"}${x(d)},${y(v)}`).join(" ");
  const pts = actual.map((v, d) => (v === null ? null : ([x(d), y(v)] as const))).filter(Boolean) as (readonly [number, number])[];
  const actualPath = pts.map(([px, py], i) => `${i ? "L" : "M"}${px},${py}`).join(" ");
  const area = pts.length ? `${actualPath} L${pts[pts.length - 1][0]},${pad.t + ih} L${pts[0][0]},${pad.t + ih} Z` : "";
  const ticks = [...new Set([0, Math.round(max / 2), max])];
  const step = Math.max(1, Math.ceil((days - 1) / Math.max(1, Math.floor(iw / 30))));
  const labelled = (d: number) => d === days - 1 || (d % step === 0 && days - 1 - d >= Math.ceil(step / 2));

  return (
    <div ref={wrap} className="w-full">
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block max-w-full" role="img" aria-label={t("burndownChart")}>
        <defs>
          <linearGradient id="bd-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.28" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="var(--line)" />
            <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--faint)" className="num">
              {t}
            </text>
          </g>
        ))}
        {Array.from({ length: days }).map((_, d) =>
          labelled(d) ? (
            <text key={d} x={x(d)} y={H - 8} textAnchor="middle" fontSize="11" fill="var(--faint)" className="num">
              {d + 1}
            </text>
          ) : null,
        )}
        <path d={idealPath} fill="none" stroke="var(--faint)" strokeWidth="2" strokeDasharray="5 6" />
        {area && <motion.path d={area} fill="url(#bd-fill)" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.4 }} />}
        {actualPath && (
          <motion.path
            d={actualPath}
            fill="none"
            stroke={color}
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 1.1, ease: EASE.outQuint }}
          />
        )}
        {pts.length > 0 && <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r="5.5" fill={color} stroke="var(--surface)" strokeWidth="3" />}
      </svg>
    </div>
  );
}
