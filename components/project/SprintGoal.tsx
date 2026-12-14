"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { cx } from "@/components/ui";
import { goalLines } from "@/lib/sprintGoal";

export function SprintGoal({ goal, lines = 3, expandable = false, empty, className }: { goal: string; lines?: number; expandable?: boolean; empty?: string; className?: string }) {
  const t = useTranslations("projectOverview");
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const all = goalLines(goal);
  const text = all.join("\n");
  useLayoutEffect(() => {
    const element = box.current;
    if (!element || open) return;
    const measure = () => setOverflows(element.scrollHeight > element.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [text, lines, open]);
  if (!all.length) return empty ? <p className={cx("text-14 text-faint", className)}>{empty}</p> : null;
  const folded = !open && overflows;
  return (
    <div className={className}>
      <div
        ref={box}
        id={id}
        className={cx(open ? "overflow-y-auto" : "overflow-hidden", folded && "[mask-image:linear-gradient(to_top,transparent,black_1.5lh)]")}
        style={{ maxHeight: open ? "min(16rem, 40dvh)" : `${lines * 1.5}rem` }}
        tabIndex={open ? 0 : undefined}
        title={folded && !expandable ? text : undefined}
      >
        {all.map((line, i) => (
          <p key={i} dir="auto" className="text-start leading-6 wrap-anywhere">{line}</p>
        ))}
      </div>
      {expandable && (folded || open) && (
        <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className="mt-1.5 text-13 font-medium text-muted transition hover:text-text">
          {open ? t("goalLess") : t("goalMore")}
        </button>
      )}
    </div>
  );
}
