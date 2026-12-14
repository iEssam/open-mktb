"use client";

import { useSprintFormatter } from "@/lib/useSprintFormatter";
import { AnimatePresence, motion } from "motion/react";
import { Flower2, FolderPlus, Moon, RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { AvatarStack, Button, cx, Empty, Poster, ProjectMark, Segments } from "@/components/ui";
import { Hero } from "@/components/home/shared";
import { ProjectForm } from "@/components/project/ProjectForm";
import { useProjectMenu } from "@/components/task/menus";
import { fmt } from "@/lib/format";
import { sprintStats } from "@/lib/metrics";
import { isSupervisorOf, roleIn } from "@/lib/roles";
import { useMe, useStore } from "@/lib/store";
import { useUI } from "@/lib/ui";
import { useProjectStatuses } from "@/lib/useProjectStatus";
import type { Project, ProjectStatus } from "@/lib/types";
import { useShallow } from "zustand/react/shallow";
import { InviteEntry } from "@/components/invites/InviteEntry";
import { useInvites } from "@/lib/invites/store";
import { pendingFor } from "@/lib/invites/view";
import { DEMO_MODE } from "@/lib/mode";
import { projectName } from "@/lib/projectName";
import { SPRING } from "@/lib/design/tokens";

const TABS: ProjectStatus[] = ["active", "paused", "buried"];

export default function ProjectsPage() {
  const t = useTranslations("projectsIndex");
  const statusLabel = useTranslations("labels.projectStatus");
  const me = useMe()!;
  const router = useRouter();
  const projects = useStore((s) => s.projects);
  const statuses = useProjectStatuses();
  const [tab, setTab] = useState<ProjectStatus>("active");
  const [creating, setCreating] = useState(false);
  const invitations = useInvites((s) => s.items);
  const pending = DEMO_MODE ? [] : pendingFor(invitations, me.id);

  const byTab = (t: ProjectStatus) =>
    projects
      .filter((p) => statuses.get(p.id)?.status === t)
      .sort((a, b) => Number(b.memberIds.includes(me.id)) - Number(a.memberIds.includes(me.id)));
  const list = byTab(tab);

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <Hero eyebrow={t("heading")} title={t("title")} sub={null} />
        <Button variant="solid" className="mb-8" onClick={() => setCreating(true)}>
          <FolderPlus size={16} strokeWidth={1.8} /> {t("newProject")}
        </Button>
      </div>

      {pending.length > 0 && (
        <section aria-label={t("invitations")} className="mb-6 space-y-1.5 lg:hidden">
          {pending.map((inv) => <InviteEntry key={inv.id} inv={inv} userId={me.id} className="bg-surface py-2.5" />)}
        </section>
      )}

      <div className="mb-6 inline-grid grid-cols-3 gap-0.5 rounded-12 bg-surface-2 p-0.5">
        {TABS.map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={cx("relative flex items-center justify-center gap-2 rounded-10 px-4 py-1.5 text-legacy-0.8438 font-medium transition", tab === t ? "text-text" : "text-muted hover:text-text")}
          >
            {tab === t && <motion.span layoutId="proj-filter" className="hairline absolute inset-0 rounded-10 bg-surface shadow-card" transition={SPRING.indicator} />}
            <span className="relative">{statusLabel(t)}</span>
            <span className="num relative text-12 text-faint">{byTab(t).length}</span>
          </button>
        ))}
      </div>

      {tab === "buried" ? (
        <Cemetery projects={list} />
      ) : list.length === 0 ? (
        <Empty icon={tab === "paused" ? Moon : FolderPlus} title={tab === "paused" ? t("noPaused") : t("noActive")} text={tab === "paused" ? t("allActive") : t("startProject")} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {list.map((p, i) => (
            <ProjectPoster key={p.id} project={p} delay={0} paused={tab === "paused"} idleDays={statuses.get(p.id)!.idleDays} auto={statuses.get(p.id)!.auto} onOpen={() => router.push(`/projects/${p.id}`)} />
          ))}
        </div>
      )}

      <AnimatePresence>{creating && <ProjectForm onClose={() => setCreating(false)} onSaved={(id) => router.push(`/projects/${id}`)} />}</AnimatePresence>
    </div>
  );
}

function ProjectPoster({ project: p, delay, paused, idleDays, auto, onOpen }: { project: Project; delay: number; paused: boolean; idleDays: number; auto: boolean; onOpen: () => void }) {
  const { sprintLabel } = useSprintFormatter();
  const locale = useLocale();
  const t = useTranslations("projectsIndex");
  const common = useTranslations("common");
  const roleLabel = useTranslations("labels.role");
  const me = useMe()!;
  const { sprints, tasks, members } = useStore(useShallow((s) => ({ sprints: s.sprints, tasks: s.tasks, members: s.members })));
  const sp = sprints.find((s) => s.projectId === p.id && s.status === "active");
  const st = sp && sprintStats(sp, tasks);
  const role = roleIn(p, me.id);
  const projectMenu = useProjectMenu();
  const router = useRouter();
  return (
    <div onPointerEnter={() => router.prefetch(`/projects/${p.id}`)} onContextMenu={projectMenu(p)} className={cx("relative h-full", paused && "opacity-75 saturate-[0.6] transition hover:opacity-100 hover:saturate-100")}>
      <Poster color={p.color} eyebrow={role ? t("yourRole", { role: roleLabel(role) }) : t("project")} delay={delay} onClick={onOpen} className="flex h-full min-h-[250px] flex-col">
        <div className="flex items-start justify-between gap-3">
          <div dir="auto" className="display min-w-0 line-clamp-2 text-start text-26 [overflow-wrap:anywhere]">{projectName(p, common("lockedProject"))}</div>
          <ProjectMark project={p} size={42} />
        </div>
        {p.goal && <p dir="auto" className="mt-1 line-clamp-3 text-start text-14 opacity-80 [overflow-wrap:anywhere]">{p.goal}</p>}
        <div className="mt-auto" />
        {paused ? (
          <div className="mt-6 inline-flex w-fit items-center gap-1.5 rounded-10 bg-black/15 px-3 py-1.5 text-13 font-medium">
            <Moon size={14} strokeWidth={1.8} /> {auto ? t("idle", { n: idleDays }) : t("paused")}
          </div>
        ) : !sp || !st ? (
          <div className="mt-6">
            <div className="flex items-end justify-between">
              <span className="text-13 font-medium opacity-80">{t("noSprint")}</span>
              <span className="num text-34 leading-none font-light opacity-40" dir="ltr">—</span>
            </div>
            <span className="mt-1 block h-[1.125rem]" aria-hidden />
            <Segments total={10} filled={0} className="mt-3 opacity-60" />
          </div>
        ) : (
          (
            <div className="mt-6">
              <div className="flex items-end justify-between">
                <span className="text-13 font-medium opacity-80">{sprintLabel(sp)}</span>
                <span className="text-end">
                  <span className="num block text-34 leading-none font-light" dir="ltr">
                    {st.progress}%
                  </span>
                  <span className={cx("mt-1 block h-[1.125rem] text-12 font-medium opacity-80", st.reviewProgress <= 0 && "invisible")}><span className="num" dir="ltr">+{st.reviewProgress}%</span> {t("awaitingReview")}</span>
                </span>
              </div>
              <Segments total={st.days} filled={st.today} className="mt-3" />
            </div>
          )
        )}
        <div className="mt-5">
          <AvatarStack members={members.filter((m) => p.memberIds.includes(m.id))} size={28} max={5} />
        </div>
      </Poster>
    </div>
  );
}

function Cemetery({ projects }: { projects: Project[] }) {
  const locale = useLocale();
  const t = useTranslations("projectsIndex");
  const common = useTranslations("common");
  const me = useMe()!;
  const setProjectStatus = useStore((s) => s.setProjectStatus);
  const tasks = useStore((s) => s.tasks);
  const say = useUI((s) => s.say);
  if (projects.length === 0) return <Empty icon={Flower2} title={t("emptyCemetery")} text={t("emptyCemeteryText")} />;
  return (
    <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {projects.map((p, i) => {
        const done = tasks.filter((t) => t.projectId === p.id && t.status === "done").length;
        return (
          <motion.div
            key={p.id}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
            className="relative flex flex-col items-center rounded-t-pill rounded-b-18 border-[0.5px] border-line-strong bg-surface-2 px-6 pt-14 pb-6 text-center"
          >
            <div className="grayscale">
              <ProjectMark project={p} size={40} />
            </div>
            <div className="mt-3 text-11 tracking-wide text-faint">{t("hereRests")}</div>
            <div className="display mt-0.5 text-21 text-text">{projectName(p, common("lockedProject"))}</div>
            <div className="mt-2 text-legacy-0.7812 text-muted">
              {fmt(p.createdAt, "MMMM yyyy", locale)} — {p.buriedAt ? fmt(p.buriedAt, "MMMM yyyy", locale) : ""}
            </div>
            <div className="mt-1 text-12 text-faint">{done ? t("completedBefore", { n: done }) : t("endedBeforeStart")}</div>
            <Flower2 size={18} strokeWidth={1.5} className="mt-4 text-faint" />
            {isSupervisorOf(p, me.id) && (
              <Button
                variant="ghost"
                className="mt-3 !h-8 !text-13"
                onClick={() => {
                  setProjectStatus(p.id, "active");
                  say(t("restored", { name: projectName(p, common("lockedProject")) }));
                }}
              >
                <RotateCcw size={14} strokeWidth={1.8} /> {t("restore")}
              </Button>
            )}
          </motion.div>
        );
      })}
    </div>
  );
}
