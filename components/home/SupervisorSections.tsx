"use client";

import { useSprintFormatter } from "@/lib/useSprintFormatter";
import { motion } from "motion/react";
import { AlertTriangle, ArrowLeft, Hand, Shuffle, TimerOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useMemo } from "react";
import { usePresenceMap } from "@/lib/usePresence";
import { Avatar, Card, ProjectMark, SectionTitle } from "@/components/ui";
import { IntentLink } from "@/components/ui/IntentLink";
import { LoadingMore, LoadingRows } from "@/components/ui/LoadingFeedback";
import { useProjectMenu } from "@/components/task/menus";
import { AwayRow, useWhileAway } from "./shared";
import { WORK_STATUS } from "@/lib/labels";
import { daysUntil, sprintPace, sprintStats, sum } from "@/lib/metrics";
import { APPROVED, AWAITING } from "./shared";
import { roleIn } from "@/lib/roles";
import { useMe, useStore } from "@/lib/store";
import { useUI } from "@/lib/ui";
import type { Project } from "@/lib/types";
import { projectName } from "@/lib/projectName";
import { COLOR } from "@/lib/design/tokens";


export type AttentionItem = { key: string; kind: "blocked" | "overdue" | "unassigned" | "scope"; icon: typeof AlertTriangle; color: string; text: React.ReactNode; onClick: () => void };

const attentionTaskTitle = (title: React.ReactNode) => <bdi className="line-clamp-2 text-start font-medium">{title}</bdi>;

export function useSupervisorData(supervising: Project[]) {
  const { sprintLabel } = useSprintFormatter();
  const tr = useTranslations("home");
  const common = useTranslations("common");
  const router = useRouter();
  const sprints = useStore((s) => s.sprints);
  const tasks = useStore((s) => s.tasks);
  const openTask = useUI((s) => s.openTask);

  const rows = supervising.map((p) => {
    const sprint = sprints.find((s) => s.projectId === p.id && s.status === "active");
    return { project: p, sprint, stats: sprint ? sprintStats(sprint, tasks) : null };
  });

  const attention: AttentionItem[] = [];
  for (const r of rows) {
    if (!r.stats || !r.sprint) continue;
    for (const t of r.stats.blocked)
      attention.push({ key: t.id + "b", kind: "blocked", icon: AlertTriangle, color: "var(--red)", text: tr.rich("blockedItem", { title: t.title, project: projectName(r.project, common("lockedProject")), task: attentionTaskTitle }), onClick: () => openTask(t.id) });
    for (const t of r.stats.remaining.filter((x) => x.dueDate && daysUntil(x.dueDate) < 0 && x.status !== "blocked"))
      attention.push({ key: t.id + "o", kind: "overdue", icon: TimerOff, color: "var(--yellow)", text: tr.rich("overdueItem", { title: t.title, task: attentionTaskTitle }), onClick: () => openTask(t.id) });
    if (r.stats.unassigned.length)
      attention.push({
        key: r.project.id + "u",
        kind: "unassigned",
        icon: Hand,
        color: "var(--blue)",
        text: tr("unassignedItem", { tasks: tr("taskCount", { n: r.stats.unassigned.length }), sprint: sprintLabel(r.sprint), project: projectName(r.project, common("lockedProject")) }),
        onClick: () => router.push(`/projects/${r.project.id}?tab=tasks`),
      });
    if (r.stats.scopeDelta)
      attention.push({
        key: r.project.id + "s",
        kind: "scope",
        icon: Shuffle,
        color: "var(--muted)",
        text: tr("scopeItem", { sprint: sprintLabel(r.sprint), delta: `${r.stats.scopeDelta > 0 ? "+" : ""}${r.stats.scopeDelta}`, project: projectName(r.project, common("lockedProject")) }),
        onClick: () => router.push(`/projects/${r.project.id}`),
      });
  }
  return { rows, attention, donePoints: sum(tasks.filter((t) => t.doneAt && Date.now() - new Date(t.doneAt).getTime() < 7 * 86_400_000 && supervising.some((p) => p.id === t.projectId))) };
}
type SupData = ReturnType<typeof useSupervisorData>;

export function AttentionBoard({ alerts, actions, loading }: { alerts: AttentionItem[]; actions: ReturnType<typeof useWhileAway>["items"]; loading: boolean }) {
  const t = useTranslations("home");
  const order = { blocked: 0, overdue: 1, unassigned: 2, scope: 3 };
  const sorted = [...alerts].sort((a, b) => order[a.kind] - order[b.kind]);
  const empty = sorted.length === 0 && actions.length === 0;
  if (!loading && empty) return null;
  return (
    <section>
      {/* While more may still arrive under rows already shown, say so in the title line: a placeholder row there would vanish and pull everything below it up. */}
      <SectionTitle eyebrow={t("attentionFirst")} title={t("attentionTitle")} action={loading && !empty ? <LoadingMore label={t("loadingAttention")} /> : undefined} />
      <Card className="wrap-anywhere !p-1.5">
        {sorted.map(({ key, kind, icon: Icon, color, text, onClick }) => (
          <button key={key} onClick={onClick} className="group flex w-full items-center gap-3 rounded-14 px-2.5 py-2.5 text-start text-15 transition hover:bg-surface-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full" style={{ background: kind === "blocked" ? "var(--red)" : `color-mix(in oklab, ${color} 14%, transparent)`, color: kind === "blocked" ? COLOR.white : color }}>
              <Icon size={17} strokeWidth={1.9} />
            </span>
            <span className="min-w-0 flex-1 leading-6">{text}</span>
            <ArrowLeft size={16} className="shrink-0 text-faint opacity-0 transition ltr:rotate-180 group-hover:opacity-100" />
          </button>
        ))}
        {actions.map((it) => (
          <AwayRow key={it.id} item={it} />
        ))}
        {loading && empty && <LoadingRows label={t("loadingAttention")} count={1} />}
      </Card>
    </section>
  );
}

export function ProjectRows({ projects }: { projects: Project[] }) {
  const t = useTranslations("home");
  return (
    <section>
      <SectionTitle title={t("projects")} />
      <div className="space-y-2.5">
        {projects.map((p, i) => (
          <ProjectRow key={p.id} project={p} delay={0} />
        ))}
      </div>
    </section>
  );
}

function ProjectRow({ project, delay }: { project: Project; delay: number }) {
  const common = useTranslations("common");
  const { sprintLabel } = useSprintFormatter();
  const t = useTranslations("home");
  const sprints = useStore((s) => s.sprints);
  const tasks = useStore((s) => s.tasks);
  const projectMenu = useProjectMenu();
  const sprint = sprints.find((sp) => sp.projectId === project.id && sp.status === "active");
  const st = sprint ? sprintStats(sprint, tasks) : null;
  const verdict = st ? sprintPace(st) : null;
  const warn = !!st && (st.blocked.length > 0 || verdict?.kind === "behind");
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay }}>
      <IntentLink
        href={`/projects/${project.id}`}
        onContextMenu={projectMenu(project)}
        className="group flex items-center gap-4 rounded-20 border-[0.5px] bg-surface p-4 transition hover:-translate-y-px hover:shadow-card"
        style={{ borderColor: warn ? `color-mix(in oklab, ${verdict?.color} 45%, transparent)` : "var(--line-strong)" }}
      >
        <ProjectMark project={project} size={44} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="truncate text-16 font-medium">{projectName(project, common("lockedProject"))}</span>
            {st && st.blocked.length > 0 && <span className="rounded-full bg-red px-2 py-0.5 text-11 font-medium text-white">{t("blockerCount", { n: st.blocked.length })}</span>}
            {st && st.scopeDelta !== 0 && (
              <span className="num rounded-full bg-surface-2 px-2 py-0.5 text-11 font-medium text-muted">
                {t("scopeChange", { delta: `${st.scopeDelta > 0 ? "+" : ""}${st.scopeDelta}` })}
              </span>
            )}
          </span>
          {sprint && st ? (
            <>
              <span className="mt-0.5 block text-12 text-muted">
                {t("sprintDay", { sprint: sprintLabel(sprint), today: st.today, days: st.days })}
              </span>
              <span className="relative mt-2.5 block h-1.5 rounded-full bg-surface-3">
                <span className="absolute inset-y-0 start-0 rounded-full transition-[width]" style={{ width: `${st.progress + st.reviewProgress}%`, background: AWAITING }} />
                <span className="absolute inset-y-0 start-0 rounded-full transition-[width]" style={{ width: `${st.progress}%`, background: APPROVED }} />
                <span className="absolute -top-[3px] -bottom-[3px] w-[2px] rounded-full bg-text/70" style={{ insetInlineStart: `${st.timeProgress}%` }} />
              </span>
            </>
          ) : (
            <span className="mt-0.5 block text-12 text-muted">{t("noActiveSprint")}</span>
          )}
        </span>
        {st && verdict && (
          <span className="shrink-0 text-end">
            <span className="num block text-24 leading-none font-light" dir="ltr">
              {st.progress}%
            </span>
            <span className="mt-1 block text-12 font-medium" style={{ color: verdict.color }}>
              {t(({ "awaiting-review": "paceAwaiting", "on-track": "paceOnTrack", "slightly-behind": "paceSlightlyBehind", behind: "paceBehind" } as const)[verdict.kind])}
            </span>
            {st.reviewProgress > 0 && verdict.kind !== "awaiting-review" && (
              <span className="mt-0.5 block text-11 text-muted"><span className="num text-yellow" dir="ltr">+{st.reviewProgress}%</span> {t("reviewShort")}</span>
            )}
          </span>
        )}
        <ArrowLeft size={17} strokeWidth={1.75} className="shrink-0 text-faint transition ltr:rotate-180 rtl:group-hover:-translate-x-0.5 ltr:group-hover:translate-x-0.5 group-hover:text-text" />
      </IntentLink>
    </motion.div>
  );
}

export function TeamStrip({ projects }: { projects: Project[] }) {
  const t = useTranslations("home");
  const status = useTranslations("labels.workStatus");
  const me = useMe()!;
  const members = useStore((s) => s.members);
  const team = useMemo(() => members.filter((m) => m.id !== me.id && projects.some((p) => roleIn(p, m.id) === "developer")), [members, projects, me.id]);
  const presence = usePresenceMap(team);
  if (team.length === 0) return null;
  const tally = (Object.keys(WORK_STATUS) as (keyof typeof WORK_STATUS)[]).map((k) => ({ k, n: team.filter((m) => presence.get(m.id)?.status === k).length })).filter((x) => x.n > 0);
  return (
    <Card>
      <SectionTitle title={t("team")} />
      <div className="flex flex-wrap gap-2.5">
        {team.map((m) => (
          <IntentLink key={m.id} href={`/profile/${m.id}`} title={`${m.name} · ${status(presence.get(m.id)!.status)}`} className="transition hover:-translate-y-0.5">
            <Avatar member={m} size={44} status />
          </IntentLink>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-12 text-muted">
        {tally.map(({ k, n }) => (
          <span key={k} className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ background: WORK_STATUS[k].color }} />
            <span className="num font-medium text-text">{n}</span> {status(k)}
          </span>
        ))}
      </div>
    </Card>
  );
}
