"use client";

import { useSprintFormatter } from "@/lib/useSprintFormatter";
import { motion } from "motion/react";
import { CalendarDays, CalendarRange, Flag } from "lucide-react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Bar, Button, Card, Pill } from "@/components/ui";
import { SprintStamp } from "../SprintStamp";
import { SprintGoal } from "../SprintGoal";
import { fmt } from "@/lib/format";
import { sprintStats } from "@/lib/metrics";
import { useStore } from "@/lib/store";
import { Project } from "@/lib/types";
import { useUI } from "@/lib/ui";
import { canManage } from "@/lib/store/helpers";
import { useShallow } from "zustand/react/shallow";

export function Sprints({ project }: { project: Project }) {
  const { sprintLabel } = useSprintFormatter();
  const locale = useLocale();
  const t = useTranslations("projectSprints");
  const { sprints, tasks, endSprint } = useStore(useShallow((s) => ({ sprints: s.sprints, tasks: s.tasks, endSprint: s.endSprint })));
  const canEnd = useStore((s) => canManage(s, project.id));
  const list = sprints.filter((s) => s.projectId === project.id).sort((a, b) => b.number - a.number);
  const backlog = tasks.filter((t) => t.projectId === project.id && !t.sprintId);
  return (
    <div className="grid items-start gap-4 md:grid-cols-2">
      {list.map((sp) => {
        const st = sprintStats(sp, tasks);
        const pillColor = sp.status === "active" ? "blue" : sp.status === "planning" ? "yellow" : "green";
        let action: ReactNode = null;
        if (sp.status === "planning") {
          action = (
            <Link href={`/projects/${project.id}/planning`}>
              <Button variant="soft"><CalendarDays size={15} aria-hidden="true" /> {t("startPlanning")}</Button>
            </Link>
          );
        } else if (sp.status === "active" && canEnd) {
          action = (
            <Button
              variant="soft"
              onClick={() => useUI.getState().ask({
                title: t("endTitle", { name: sprintLabel(sp) }),
                body: `${st.remaining.length ? t("endBack", { n: st.remaining.length }) : t("endAllDone")} ${t("endNote")}`,
                confirmLabel: t("endSprint"),
                onConfirm: () => endSprint(sp.id),
              })}
            >
              <Flag size={15} /> {t("endSprint")}
            </Button>
          );
        }
        return (
          <motion.div key={sp.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
            <Card className="flex flex-col">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="display text-22 leading-tight">{sprintLabel(sp)}</h3>
                  <div className="num mt-1.5 flex items-center gap-1.5 text-13 text-muted">
                    <CalendarRange size={14} aria-hidden /> {fmt(sp.start, "d MMMM", locale)} – {fmt(sp.end, "d MMMM", locale)}
                  </div>
                </div>
                <Pill color={pillColor} solid={sp.status !== "planning"} className="shrink-0">{t(`status.${sp.status}`)}</Pill>
              </div>

              <SprintGoal goal={sp.goal} lines={2} empty={t("noGoal")} className="mt-3 text-14 text-muted" />

              <div className="mt-4">
                {sp.status === "done" ? (
                  <SprintStamp done={st.done} total={st.total} tasksDone={st.tasks.filter((task) => task.status === "done").length} carried={st.remaining.length} to={sp.closed?.to} />
                ) : sp.status === "active" ? (
                  <>
                    <Bar value={st.progress} color="var(--green)" secondary={{ value: st.reviewProgress, color: "var(--yellow)" }} />
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-13">
                      <span className="num"><b className="font-semibold text-text">{st.done}/{st.total}</b> <span className="text-muted">{t("weightUnit")} · {st.progress}%</span></span>
                      {st.review > 0 && (
                        <span className="flex items-center gap-1.5 text-muted">
                          <span aria-hidden className="size-2 rounded-full" style={{ background: "var(--yellow)" }} />
                          {t("reviewWeight", { n: st.review })}
                        </span>
                      )}
                    </div>
                  </>
                ) : (
                  <p className="text-13 text-muted">
                    {st.tasks.length > 0 && <span className="num">{t("planningSelected", { tasks: st.tasks.length, weight: st.total })}{backlog.length > 0 && " · "}</span>}
                    {backlog.length > 0 ? <span className="font-medium text-text">{t("planningShelf", { n: backlog.length })}</span> : st.tasks.length === 0 && t("planningEmpty")}
                  </p>
                )}
              </div>

              {action && <div className="mt-4 flex border-t border-line pt-3">{action}</div>}
            </Card>
          </motion.div>
        );
      })}
    </div>
  );
}
