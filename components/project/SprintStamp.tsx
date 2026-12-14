"use client";

import { motion, useReducedMotion } from "motion/react";
import { useTranslations } from "next-intl";
import { SPRING } from "@/lib/design/tokens";

export function SprintStamp({ done, total, tasksDone, carried, to = "next" }: { done: number; total: number; tasksDone: number; carried: number; to?: "next" | "shelf" }) {
  const t = useTranslations("projectSprints");
  const reduce = !!useReducedMotion();
  const ink = total > 0 && done >= total && carried === 0 ? "var(--green)" : "var(--blue)";
  const left = carried ? t(to === "shelf" ? "returned" : "carried", { n: carried }) : t("noneCarried");
  const summary = `${t("completed", { n: tasksDone, weight: done })} ${left}`;
  return (
    <div role="group" aria-label={summary} className="flex items-center gap-4">
      <motion.div
        aria-hidden="true"
        className="relative grid size-[72px] shrink-0 place-items-center"
        style={{ color: ink }}
        initial={reduce ? false : { scale: 1.4, opacity: 0, rotate: -16 }}
        animate={{ scale: 1, opacity: 1, rotate: -7 }}
        transition={SPRING.stamp}
      >
        <span className="absolute inset-0 rounded-full border-[3px] border-current opacity-90" />
        <span className="absolute inset-[5px] rounded-full border border-current opacity-60" />
        <span dir="ltr" className="num display flex flex-col items-center leading-none">
          <span className="text-20">{done}</span>
          <span className="my-1 h-[2px] w-8 rounded-full bg-current" />
          <span className="text-15 opacity-80">{total}</span>
        </span>
      </motion.div>
      <ul className="min-w-0 flex-1 space-y-1.5 text-13 leading-6">
        <li className="flex items-center gap-2">
          <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full" style={{ background: "var(--green)" }} />
          <span>{t("stampTasks", { n: tasksDone })}</span>
        </li>
        <li className="flex items-center gap-2 text-muted">
          <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-current opacity-60" />
          <span>{left}</span>
        </li>
      </ul>
    </div>
  );
}
