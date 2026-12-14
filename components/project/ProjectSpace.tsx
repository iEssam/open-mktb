"use client";

import { useSprintFormatter } from "@/lib/useSprintFormatter";
import { AnimatePresence, motion } from "motion/react";
import { CalendarDays, FileUp, Hourglass, Flower2, Moon, Play, RotateCcw } from "lucide-react";
import { LockedProject } from "@/components/security/LockedProject";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { AvatarStack, Button, cx, Segmented } from "@/components/ui";
import { JiraSheet } from "./JiraSheet";
import { useUI } from "@/lib/ui";
import { useProjectStatus } from "@/lib/useProjectStatus";
import { fmt } from "@/lib/format";
import { BRAND } from "@/lib/labels";
import { useMe, useStore } from "@/lib/store";
import { roleIn } from "@/lib/roles";
import { canManageProject } from "@/lib/store/helpers";
import type { Project } from "@/lib/types";
import { useShallow } from "zustand/react/shallow";
import { useLoadState } from "@/lib/data/loadState";
import { DEMO_MODE } from "@/lib/mode";
import { parseTab, tabUrl, type ProjectTab } from "@/lib/projectTabs";
import { ProjectMenu } from "./ProjectMenu";
import { HiddenItemsNotice } from "./HiddenItemsNotice";
import { Overview } from "./tabs/Overview";
import { Tasks } from "./tabs/Tasks";
import { Sprints } from "./tabs/Sprints";
import { Members } from "./tabs/Members";
import { Prep } from "./tabs/Prep";
import { projectName } from "@/lib/projectName";
import { COLOR } from "@/lib/design/tokens";
import { Overlay } from "@/components/ui/Overlay";

const TABS = [
  { id: "overview" },
  { id: "tasks" },
  { id: "prep", supervisors: true },
  { id: "sprints" },
  { id: "members" },
] as const satisfies readonly { id: ProjectTab; supervisors?: boolean }[];

export function ProjectSpace({ project }: { project: Project }) {
  const { sprintLabel } = useSprintFormatter();
  const locale = useLocale();
  const t = useTranslations("projectSpace");
  const common = useTranslations("common");
  const name = projectName(project, common("lockedProject"));
  const roleLabel = useTranslations("labels.role");
  const params = useSearchParams()!;
  const urlTab = parseTab(params.get("tab"));
  const [tab, setTab] = useState<ProjectTab>(urlTab);
  const pushed = useRef<ProjectTab[]>([]);
  useEffect(() => {
    const at = pushed.current.indexOf(urlTab);
    if (at >= 0) { pushed.current.splice(0, at + 1); return; }
    pushed.current = [];
    setTab(urlTab);
  }, [urlTab]);
  const select = useCallback((next: ProjectTab) => {
    setTab(next);
    const { pathname, search, hash } = window.location;
    const url = tabUrl(pathname, search, hash, next);
    if (url !== pathname + search + hash) { pushed.current.push(next); window.history.pushState(null, "", url); }
  }, []);
  const { sprints, members } = useStore(useShallow((s) => ({ sprints: s.sprints, members: s.members })));
  const active = sprints.find((s) => s.projectId === project.id && s.status === "active");
  const planning = sprints.find((s) => s.projectId === project.id && s.status === "planning");
  const team = members.filter((m) => project.memberIds.includes(m.id));
  const b = BRAND[project.color];
  const me = useMe()!;
  const state = useProjectStatus(project);
  const canManage = useStore((st) => canManageProject(st, project.id));
  const setProjectStatus = useStore((s) => s.setProjectStatus);
  const say = useUI((u) => u.say);
  const myRole = roleIn(project, me.id);
  const [jira, setJira] = useState<{ file: File | null } | null>(null);
  const dropping = useCsvDrop(canManage, (file) => setJira({ file }));

  return (
    <div className="pt-4">
      <AnimatePresence>
        {jira && <JiraSheet project={project} file={jira.file} onClose={() => setJira(null)} />}
        {dropping && !jira && (
          <Overlay
            layer="float"
            tone={55}
            className="pointer-events-none flex items-center justify-center"
          >
            <div className="flex flex-col items-center gap-3 rounded-28 border-2 border-dashed border-white/40 px-14 py-12 text-white">
              <FileUp size={40} strokeWidth={1.3} />
              <div className="display text-legacy-1.8">{t("dropJira")}</div>
            </div>
          </Overlay>
        )}
      </AnimatePresence>
      {canManage && project.jira?.pending && (
        <button
          onClick={() => setJira({ file: null })}
          className="mb-3 flex w-full items-center gap-2.5 rounded-16 border-[0.5px] border-line-strong bg-surface px-4 py-3 text-start text-14 transition hover:bg-surface-2"
        >
          <Hourglass size={16} strokeWidth={1.7} className="shrink-0 text-yellow" />
          <span className="font-medium">{t("jiraPending", { n: project.jira.pending.taskIds.length })}</span>
          <span className="truncate text-muted max-sm:hidden">— {t("jiraInstructions")}</span>
        </button>
      )}
      {state.status !== "active" && (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-16 border-[0.5px] border-line-strong bg-surface px-4 py-3 text-14"
        >
          <span className="flex items-center gap-2 text-muted">
            {state.status === "buried" ? <Flower2 size={16} strokeWidth={1.7} /> : <Moon size={16} strokeWidth={1.7} />}
            {state.status === "buried"
              ? project.buriedAt ? t("buriedSince", { date: fmt(project.buriedAt, "d MMMM yyyy", locale) }) : t("buried")
              : state.auto
                ? t("idle", { n: state.idleDays })
                : t("paused")}
          </span>
          {canManage && (
            <Button
              variant="soft"
              className="!h-8 !text-13"
              onClick={() => {
                setProjectStatus(project.id, "active");
                say(state.status === "buried" ? t("restored", { name }) : t("resumed"));
              }}
            >
              {state.status === "buried" ? <RotateCcw size={14} strokeWidth={1.8} /> : <Play size={14} strokeWidth={1.8} />}
              {state.status === "buried" ? t("restore") : t("resume")}
            </Button>
          )}
        </motion.div>
      )}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="relative overflow-hidden rounded-32 px-6 pt-5 pb-4 sm:px-8"
        style={{ background: b.bg, color: b.fg }}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 dir="auto" className="display mt-1 line-clamp-2 text-start text-34 wrap-anywhere sm:text-42">
              {name}
            </h1>
            {project.goal && <p dir="auto" className="mt-1 line-clamp-3 max-w-xl text-start text-15 opacity-85 wrap-anywhere">{project.goal}</p>}
          </div>
          <div className="flex flex-col items-end gap-3">
            <div className="flex items-center gap-2">
              <AvatarStack members={team} size={34} max={6} />
              {canManage && <ProjectMenu project={project} paused={state.status === "paused"} onJira={() => setJira({ file: null })} />}
            </div>
            {planning && (
              <Link
                href={`/projects/${project.id}/planning`}
                className="inline-flex items-center gap-2 rounded-10 px-4 py-2 text-14 font-medium transition hover:scale-[1.03]"
                style={{ background: b.fg, color: project.color === "ivory" || project.color === "yellow" ? COLOR.white : COLOR.charcoal }}
              >
                <CalendarDays size={16} aria-hidden="true" /> {t("planSprint", { sprint: sprintLabel(planning) })}
              </Link>
            )}
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <Segmented kind="tabs" variant="projectTabs" layoutId="proj-tab" label={t("sections")} value={tab} onChange={select}
          options={project.locked ? [] : TABS.filter((item) => !("supervisors" in item) || canManage).map((item) => ({ value: item.id, label: t(`tabs.${item.id}`) }))} />
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-12 font-medium">
          {active ? <>
            <span className="rounded-full bg-current/10 px-3 py-1.5" style={{ backgroundColor: `color-mix(in srgb, ${b.fg} 10%, transparent)` }}>{sprintLabel(active)}</span>
            <span className="rounded-full px-3 py-1.5" style={{ backgroundColor: `color-mix(in srgb, ${b.fg} 10%, transparent)` }}>{fmt(active.start, "d MMMM", locale)} – {fmt(active.end, "d MMMM", locale)}</span>
          </> : <span className="rounded-full px-3 py-1.5" style={{ backgroundColor: `color-mix(in srgb, ${b.fg} 10%, transparent)` }}>{t("project")}</span>}
          {myRole && <span className="rounded-full px-3 py-1.5" style={{ backgroundColor: `color-mix(in srgb, ${b.fg} 10%, transparent)` }}>{t("yourRole", { role: roleLabel(myRole) })}</span>}
        </div>
        </div>
      </motion.div>

      <div className="mt-4">
        {!project.locked && <HiddenItemsNotice project={project} />}
        {project.locked ? (
          <LockedProject project={project} />
        ) : (
          <TabContent tab={tab}>
            {tab === "overview" && <Overview project={project} sprint={active} />}
            {(tab === "tasks" || (tab === "prep" && !canManage)) && <Tasks project={project} sprint={active} />}
            {tab === "prep" && canManage && <Prep project={project} onImport={() => setJira({ file: null })} />}
            {tab === "sprints" && <Sprints project={project} />}
            {tab === "members" && <Members project={project} sprint={active} />}
          </TabContent>
        )}
      </div>
    </div>
  );
}

function TabContent({ tab, children }: { tab: ProjectTab; children: React.ReactNode }) {
  const phase = useLoadState((s) => s.phase);
  if (!DEMO_MODE && phase === "idle") return <TabSkeleton tab={tab} />;
  return <div role="tabpanel">{children}</div>;
}

function TabSkeleton({ tab }: { tab: ProjectTab }) {
  const t = useTranslations("common");
  const block = (cls: string) => <div className={cx("animate-pulse rounded-20 bg-surface-2", cls)} />;
  return (
    <div role="status" aria-label={t("loadingTab")} className="space-y-3">
      {tab === "tasks" ? <div className="flex gap-3 overflow-hidden">{[0, 1, 2, 3].map((i) => <div key={i} className="w-[272px] shrink-0 space-y-2">{block("h-8")}{block("h-24")}{block("h-24")}</div>)}</div>
        : tab === "members" ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{[0, 1, 2].map((i) => <div key={i}>{block("h-44")}</div>)}</div>
        : tab === "sprints" ? <>{block("h-28")}{block("h-28")}{block("h-28")}</>
        : <div className="grid gap-4 sm:grid-cols-2">{block("h-36")}{block("h-36")}{block("h-56 sm:col-span-2")}</div>}
    </div>
  );
}

function useCsvDrop(enabled: boolean, onFile: (f: File) => void) {
  const [over, setOver] = useState(false);
  const cb = useRef(onFile);
  cb.current = onFile;
  useEffect(() => {
    if (!enabled) return;
    let depth = 0;
    const hasFile = (e: DragEvent) => e.dataTransfer?.types.includes("Files");
    const enter = (e: DragEvent) => hasFile(e) && (depth++, setOver(true));
    const leave = (e: DragEvent) => hasFile(e) && --depth <= 0 && ((depth = 0), setOver(false));
    const overH = (e: DragEvent) => hasFile(e) && e.preventDefault();
    const drop = (e: DragEvent) => {
      if (!hasFile(e)) return;
      depth = 0;
      setOver(false);
      const f = e.dataTransfer?.files[0];
      if ((e.target as HTMLElement).closest?.("[data-jira-sheet]")) return;
      e.preventDefault();
      if (f && /\.csv$/i.test(f.name)) cb.current(f);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", overH);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", overH);
      window.removeEventListener("drop", drop);
    };
  }, [enabled]);
  return over;
}
