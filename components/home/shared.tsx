"use client";

import { useSprintFormatter } from "@/lib/useSprintFormatter";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, ChevronDown, MapPin, Video } from "lucide-react";
import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { projectName } from "@/lib/projectName";
import { Avatar, AvatarStack, cx, ProjectMark, Ring, Skeleton } from "@/components/ui";
import { IntentLink } from "@/components/ui/IntentLink";
import { useFullyLoaded } from "@/lib/data/loadState";
import { ago, firstName, fmt, timeOf } from "@/lib/format";
import { BRAND } from "@/lib/labels";
import { allAwaitingReview, sprintStats } from "@/lib/metrics";
import { EASE } from "@/lib/design/tokens";

export const APPROVED = "var(--green)";
export const AWAITING = "var(--yellow)";
import { useMe, useStore } from "@/lib/store";
import { useUI } from "@/lib/ui";
import { myProjectsByRole } from "@/lib/roles";
import { ActivityText } from "@/components/task/ActivityText";
import { useProjectMenu } from "@/components/task/menus";
import { GITLAB_ACTOR } from "@/lib/integrations/gitlab";
import { GitPullRequest } from "lucide-react";
import type { Meeting, Project } from "@/lib/types";
import { useShallow } from "zustand/react/shallow";

export function Hero({ eyebrow, title, accessibleTitle, sub, compact }: { eyebrow: string; title: React.ReactNode; accessibleTitle?: string; sub: React.ReactNode; compact?: boolean }) {
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22, ease: EASE.outQuint }} className={compact ? "pt-6 pb-2 sm:pt-8 xl:pt-10" : "pt-6 pb-8 sm:pt-10"}>
      <div className="eyebrow text-muted">{eyebrow}</div>
      <h1 aria-label={accessibleTitle} className="display mt-1 text-36 sm:text-50" style={{ lineHeight: 1.3 }}>
        {title}
      </h1>
      {sub && <p className="mt-1 text-17 text-muted sm:text-19">{sub}</p>}
    </motion.div>
  );
}

export function MeetingPlace({ meeting, className }: { meeting: Meeting; className?: string }) {
  const t = useTranslations("home");
  if (meeting.mode === "online")
    return (
      <span className={`inline-flex items-center gap-1.5 ${className ?? ""}`}>
        <Video size={14} strokeWidth={1.8} /> {t("online")}
      </span>
    );
  return (
    <span className={`inline-flex items-center gap-1.5 ${className ?? ""}`}>
      <MapPin size={14} strokeWidth={1.8} /> {meeting.room || t("meetingRoom")}
    </span>
  );
}

export function useUpcomingMeetings(limit = 3) {
  const me = useMe()!;
  const meetings = useStore((s) => s.meetings);
  return useMemo(
    () =>
      meetings
        .filter((m) => m.participantIds.includes(me.id) && new Date(m.end).getTime() > Date.now())
        .sort((a, b) => a.start.localeCompare(b.start))
        .slice(0, limit),
    [meetings, me.id, limit],
  );
}

export function NextMeetingLine() {
  const t = useTranslations("home");
  const locale = useLocale();
  const next = useUpcomingMeetings(1)[0];
  const full = useFullyLoaded();
  const members = useStore((s) => s.members);
  const [open, setOpen] = useState(false);
  // The placeholder has the meeting line's exact box, so the line replacing it moves nothing.
  if (!next) return full ? null : (
    <div role="progressbar" aria-label={t("loadingNextMeeting")} className="flex shrink-0 items-center gap-3 rounded-20 bg-surface-2/60 px-4 py-3 text-15">
      <Skeleton className="h-2.5 w-2.5 shrink-0 rounded-full" />
      <span className="min-w-0 flex-1">
        <Skeleton className="inline-block h-3.5 w-40 max-w-full align-middle" />
        {"\u200b"}
      </span>
    </div>
  );
  const isToday = fmt(next.start, "yyyy-MM-dd") === fmt(new Date().toISOString(), "yyyy-MM-dd");
  const live = new Date(next.start).getTime() <= Date.now();
  const place = next.mode === "online" ? t("online") : next.room || t("meetingRoom");
  return (
    <div className="shrink-0 overflow-hidden rounded-20 bg-surface-2/60 transition-colors hover:bg-surface-2">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center gap-3 px-4 py-3 text-start text-15">
        <span className="relative flex h-2.5 w-2.5 shrink-0">
          {live && <span className="absolute inset-0 animate-ping rounded-full bg-blue opacity-60" />}
          <span className="relative h-2.5 w-2.5 rounded-full bg-blue" />
        </span>
        <span className="min-w-0 flex-1 truncate">
          <span className="font-medium">
            {live ? t("now") : isToday ? "" : `${fmt(next.start, "EEEE", locale)} · `}
            {!live && <span className="num">{timeOf(next.start, locale)}</span>}
          </span>
          <span className="font-medium"> · {next.title}</span>
          <span className="text-muted"> · {place}</span>
        </span>
        <ChevronDown size={16} strokeWidth={1.8} className={`shrink-0 text-faint transition ${open ? "rotate-180" : ""}`} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.28, ease: EASE.outQuint }}>
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-1 pb-4">
              <AvatarStack members={members.filter((m) => next.participantIds.includes(m.id))} size={28} />
              <div className="flex items-center gap-2">
                {next.mode === "online" && next.link && (
                  <a href={next.link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-full bg-blue px-3.5 py-1.5 text-13 font-medium text-white transition hover:opacity-90">
                    <Video size={14} strokeWidth={2} /> {t("join")}
                  </a>
                )}
                <IntentLink href="/calendar" className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-13 font-medium text-muted transition hover:bg-surface-3 hover:text-text">
                  {t("calendar")} <ArrowLeft size={14} strokeWidth={1.8} className="ltr:rotate-180" />
                </IntentLink>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function useWhileAway() {
  const t = useTranslations("home");
  const me = useMe()!;
  const since = useStore((s) => s.sinceForCurrent) ?? new Date(Date.now() - 86_400_000).toISOString();
  const { tasks, comments, activity, members, projects } = useStore(useShallow((s) => ({ tasks: s.tasks, comments: s.comments, activity: s.activity, members: s.members, projects: s.projects })));

  const items = useMemo(() => {
    const supervising = new Set(myProjectsByRole(projects, me.id).supervising.map((p) => p.id));
    const relevant = (taskId: string) => {
      const t = tasks.find((x) => x.id === taskId);
      return !!t && (t.assigneeId === me.id || supervising.has(t.projectId));
    };
    const out: { id: string; at: string; who: string; taskId: string; action: boolean; render: (title: string) => React.ReactNode; quote?: string }[] = [];
    for (const c of comments) {
      if (c.createdAt <= since || c.authorId === me.id) continue;
      const mentioned = c.body.includes(`@${me.name}`);
      if (!mentioned && !relevant(c.taskId)) continue;
      out.push({
        id: c.id,
        at: c.createdAt,
        who: c.authorId,
        taskId: c.taskId,
        action: mentioned,
        quote: c.body,
        render: (title) => (
          t.rich(mentioned ? "mentioned" : "newComment", { title, task: (chunks) => <b className="font-medium text-text"><bdi>«{chunks}»</bdi></b> })
        ),
      });
    }
    for (const a of activity) {
      if (a.at <= since || a.actorId === me.id || a.kind === "nudge" || (!relevant(a.taskId) && a.meta.toId !== me.id)) continue;
      out.push({ id: a.id, at: a.at, who: a.actorId, taskId: a.taskId, action: a.meta.toId === me.id, render: (title) => <ActivityText activity={a} title={title} meId={me.id} members={members} /> });
    }
    return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8);
  }, [tasks, comments, activity, projects, since, me, members, t]);

  return { items, since };
}
export type AwayItem = ReturnType<typeof useWhileAway>["items"][number];

export function AwayRow({ item, onPick, floating }: { item: AwayItem; onPick?: () => void; floating?: boolean }) {
  const locale = useLocale();
  const members = useStore((s) => s.members);
  const task = useStore((s) => s.tasks.find((t) => t.id === item.taskId));
  const openTask = useUI((s) => s.openTask);
  const who = members.find((m) => m.id === item.who);
  const bot = item.who === GITLAB_ACTOR;
  if ((!who && !bot) || !task) return null;
  return (
    <button
      onClick={() => {
        openTask(task.id);
        onPick?.();
      }}
      className={cx("flex w-full items-start gap-3 rounded-12 px-2 py-2.5 text-start", floating ? "hover:bg-surface-overlay-hover" : "hover:bg-surface-2")}
    >
      {who ? (
        <Avatar member={who} size={28} className="mt-0.5" />
      ) : (
        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-surface-2 text-muted">
          <GitPullRequest size={14} strokeWidth={1.9} />
        </span>
      )}
      <span className="min-w-0 flex-1 text-14 leading-6 text-muted">
        <span className="block">{item.render(task.title)}</span>
        {item.quote && <span className="mt-0.5 line-clamp-1 block text-13 text-faint">«{item.quote}»</span>}
        <span className="mt-0.5 block text-12 text-faint">
          {who ? firstName(who.name) : "GitLab"} · {ago(item.at, locale)}
        </span>
      </span>
    </button>
  );
}

export function ProjectProgressCard({ project, delay = 0 }: { project: Project; delay?: number }) {
  const common = useTranslations("common");
  const { sprintLabel } = useSprintFormatter();
  const t = useTranslations("home");
  const sprints = useStore((s) => s.sprints);
  const tasks = useStore((s) => s.tasks);
  const sprint = sprints.find((sp) => sp.projectId === project.id && sp.status === "active");
  const st = sprint && sprintStats(sprint, tasks);
  const me = useMe();
  const mineHandedIn = !!st && !!me && allAwaitingReview(st.tasks.filter((t) => t.assigneeId === me.id));
  const projectMenu = useProjectMenu();
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay }}>
      <IntentLink
        href={`/projects/${project.id}`}
        onContextMenu={projectMenu(project)}
        className="group flex items-center gap-4 rounded-18 border-[0.5px] border-line-strong bg-surface p-4 transition hover:-translate-y-px hover:shadow-card"
      >
        <ProjectMark project={project} size={44} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-legacy-0.9688 font-medium">{projectName(project, common("lockedProject"))}</span>
          <span className="block text-12 text-muted">{sprint && st ? t("sprintDay", { sprint: sprintLabel(sprint), today: st.today, days: st.days }) : t("noActiveSprint")}</span>
          {st && mineHandedIn ? (
            <span className="mt-0.5 block text-12 font-medium text-yellow">{t("awaitingReview")}</span>
          ) : st && st.reviewProgress > 0 ? (
            <span className="mt-0.5 block text-12 text-muted">{t("waitingPercent", { percent: st.reviewProgress })}</span>
          ) : null}
        </span>
        {st && (
          <Ring value={st.progress} secondary={{ value: st.reviewProgress, color: AWAITING }} size={56} stroke={4} color={APPROVED} track="var(--surface-3)">
            <span className="num text-11 leading-none font-medium" dir="ltr">
              {st.progress}%
            </span>
          </Ring>
        )}
        <ArrowLeft size={17} strokeWidth={1.75} className="text-faint transition ltr:rotate-180 rtl:group-hover:-translate-x-0.5 ltr:group-hover:translate-x-0.5 group-hover:text-text" />
      </IntentLink>
    </motion.div>
  );
}
