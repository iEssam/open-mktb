"use client";

import { CalendarDays, Pencil, Target } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button, Card, cx, SectionTitle } from "@/components/ui";
import { Burndown } from "../Burndown";
import { BlockersCard, SPRINT_CARD, SprintBarbell, SprintBattery } from "../SprintGauges";
import { SprintGoal } from "../SprintGoal";
import { BRAND } from "@/lib/labels";
import { sprintStats } from "@/lib/metrics";
import { useStore } from "@/lib/store";
import { canManageProject } from "@/lib/store/helpers";
import { AutoTextarea } from "@/components/ui/AutoTextarea";
import { useTextLimit } from "@/components/ui/useTextLimit";
import { SprintNameField } from "@/components/planning/SprintNameField";
import { Project, Sprint } from "@/lib/types";

export function Overview({ project, sprint }: { project: Project; sprint?: Sprint }) {
  const t = useTranslations("projectOverview");
  const limits = useTextLimit();
  const tasks = useStore((s) => s.tasks);
  const setSprintGoal = useStore((s) => s.setSprintGoal);
  const canManage = useStore((s) => canManageProject(s, project.id));
  const [editGoal, setEditGoal] = useState(false);
  if (!sprint)
    return (
      <Card className="flex flex-col items-center gap-3 py-12 text-center">
        <div className="display text-22">{t("noSprint")}</div>
        <p className="max-w-sm text-14 text-muted">{t("noSprintHint")}</p>
        <Link href={`/projects/${project.id}/planning`}>
          <Button variant="solid">
            <CalendarDays size={15} strokeWidth={1.8} aria-hidden="true" /> {t("openPlanning")}
          </Button>
        </Link>
      </Card>
    );
  const st = sprintStats(sprint, tasks);
  const color = project.color === "ivory" || project.color === "ink" ? "var(--blue)" : BRAND[project.color].bg;

  const hasScope = sprint.scopeChanges.length > 0;
  const hasBlockers = st.blocked.length > 0;

  return (
    <div className="space-y-4">
      {canManage && <SprintNameField sprint={sprint} editable />}
      <section aria-label={t("goal")} className={SPRINT_CARD}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="eyebrow flex items-center gap-1.5 text-muted"><Target size={13} aria-hidden /> {t("goal")}</h2>
          {canManage && !editGoal && (
            <button type="button" onClick={() => setEditGoal(true)} className="inline-flex h-8 items-center gap-1.5 rounded-10 px-2.5 text-13 font-medium text-muted transition hover:bg-surface-2 hover:text-text">
              <Pencil size={13} aria-hidden /> {t("editGoal")}
            </button>
          )}
        </div>
        {canManage && editGoal ? (
          <AutoTextarea
            {...limits.bind("sprintGoal")}
            autoFocus
            dir="auto"
            defaultValue={sprint.goal}
            minRows={3}
            aria-label={t("goal")}
            onBlur={(e) => {
              if (limits.reject("sprintGoal", e.target.value, sprint.goal)) return;
              if (e.target.value !== sprint.goal) setSprintGoal(sprint.id, e.target.value);
              setEditGoal(false);
            }}
            style={{ maxHeight: "min(12rem, 35dvh)", overflowY: "auto" }}
            className="w-full rounded-12 bg-surface-2 p-3 text-start text-15 leading-6 outline-none"
          />
        ) : (
          <SprintGoal goal={sprint.goal} lines={4} expandable empty={t("goalPlaceholder")} className="text-15" />
        )}
      </section>

      <div className={cx("grid gap-4 sm:grid-cols-2", hasBlockers && "lg:grid-cols-3")}>
        <SprintBattery start={sprint.start} end={sprint.end} closed={sprint.status === "done"} />
        <SprintBarbell done={st.done} total={st.total} left={st.remaining.length} review={st.review} />
        <BlockersCard tasks={st.blocked} />
      </div>

      <div className={cx("grid grid-cols-1 gap-4", hasScope && "lg:grid-cols-[1fr_320px]")}>
        <Card className="min-w-0">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
              <h2 className="display text-21">{t("progress")}</h2>
              <span className="rounded-full bg-surface-2 px-2.5 py-1 text-12 font-medium text-muted">{t("progressDay", { today: st.today, days: st.days })}</span>
              {st.review > 0 && <span className="rounded-full bg-surface-2 px-2.5 py-1 text-12 font-medium text-muted">{t("progressReviewWeight", { weight: st.review })}</span>}
            </div>
            <div className="mb-3 flex items-center gap-4 text-12 font-medium text-muted">
              <span className="flex items-center gap-1.5">
                <span className="h-0.5 w-4 rounded" style={{ background: color }} /> {t("actualRemaining")}
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-0 w-4 border-t-2 border-dashed border-faint" /> {t("target")}
              </span>
            </div>
          </div>
          <Burndown sprint={sprint} tasks={tasks} color={color} height={150} />
          <p className="mt-1 text-12 text-muted">{t("progressWeightHint")}</p>
        </Card>

        {hasScope && (
          <Card className="min-w-0">
            <SectionTitle title={t("scopeChange")} />
            <div className="space-y-2">
              {sprint.scopeChanges.map((c, i) => {
                const t = tasks.find((x) => x.id === c.taskId);
                return (
                  <div key={i} className="flex items-center justify-between gap-2 text-13">
                    <span className="truncate">{t?.title}</span>
                    <span className="num shrink-0 font-bold" style={{ color: c.delta > 0 ? "var(--red)" : "var(--green)" }}>
                      {c.delta > 0 ? "+" : ""}
                      {c.delta}
                    </span>
                  </div>
                );
              })}
              <div className="border-t border-line pt-2 text-12 text-muted">
                {t("scopeWeight", { original: sprint.committedPoints, current: st.total })}
              </div>
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
