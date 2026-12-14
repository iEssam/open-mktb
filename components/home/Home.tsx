"use client";

import { FolderPlus } from "lucide-react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { Card, SectionTitle } from "@/components/ui";
import { Hero, NextMeetingLine, ProjectProgressCard, useWhileAway } from "./shared";
import { firstName, fmt } from "@/lib/format";
import { greetingKey } from "@/lib/greeting";
import { kashida } from "@/lib/typography";
import { myProjectsByRole } from "@/lib/roles";
import { useMe, useStore } from "@/lib/store";
import { useProjectStatuses } from "@/lib/useProjectStatus";
import { useFullyLoaded } from "@/lib/data/loadState";
import { Project } from "@/lib/types";
import { allAwaitingReview } from "@/lib/metrics";
import { BlockedAlert, MyTasks, NeedsYou, useDeveloperData } from "./DeveloperSections";
import { AttentionBoard, ProjectRows, TeamStrip, useSupervisorData } from "./SupervisorSections";

export function Home() {
  const t = useTranslations("home");
  const locale = useLocale();
  const me = useMe()!;
  const projects = useStore((s) => s.projects);
  const statuses = useProjectStatuses();
  const mine = myProjectsByRole(projects, me.id);
  const isActive = (p: Project) => statuses.get(p.id)?.status === "active";
  const developing = mine.developing.filter(isActive);
  const supervising = mine.supervising.filter(isActive);
  const all = mine.all;
  const dev = useDeveloperData(developing);
  const sup = useSupervisorData(supervising);
  const away = useWhileAway();
  const full = useFullyLoaded();

  const alerts = sup.attention.filter((a) => a.kind !== "scope");
  const actions = away.items.filter((i) => i.action).slice(0, 3);
  const needs = alerts.length + actions.length;

  const parts: string[] = [];
  const handedIn = allAwaitingReview(dev.mine);
  if (developing.length) parts.push(dev.open.length === 0 ? t("allDone") : handedIn ? t("awaitingReview") : dev.today.length ? t("dueToday", { n: dev.today.length }) : t("openSprint", { n: dev.open.length }));
  if (supervising.length) parts.push(full ? (needs ? t("supervisionNeeds", { n: needs }) : t("projectsSmooth")) : t("loadingAttention"));
  const sub = parts.length ? `${new Intl.ListFormat(locale, { style: "long", type: "conjunction" }).format(parts)}.` : t("noActiveProjects");
  const greeting = t(greetingKey(new Date().getHours()));
  const greetingTitle = t("greetingName", { greeting, name: firstName(me.name) });
  const hero = <Hero eyebrow={fmt(new Date().toISOString(), locale === "ar" ? "EEEE، d MMMM" : "EEEE, d MMMM", locale)} title={locale === "ar" ? kashida(greetingTitle) : greetingTitle} accessibleTitle={greetingTitle} sub={sub} compact={supervising.length === 0} />;

  if (supervising.length > 0)
    return (
      <div className="grid min-w-0 gap-x-10 xl:grid-cols-[minmax(0,1fr)_23rem]">
        <div className="min-w-0 space-y-6">
          {hero}
          {developing.length > 0 && <BlockedAlert tasks={dev.blocked} />}
          {developing.length > 0 && <MyTasks data={dev} projects={developing} />}
          <AttentionBoard alerts={alerts} actions={actions} loading={!full} />
        </div>
        <aside className="mt-8 min-w-0 space-y-6 xl:mt-0 xl:pt-16">
          <NextMeetingLine />
          <ProjectRows projects={all} />
          <TeamStrip projects={supervising} />
        </aside>
      </div>
    );

  return (
    <div className="grid min-w-0 gap-x-10 xl:h-[calc(100dvh-8rem)] xl:grid-cols-[minmax(0,1fr)_23rem]">
      <div className="flex min-h-0 min-w-0 flex-col gap-5">
        {hero}
        {all.length === 0 && <FirstProject />}
        <NextMeetingLine />
        {developing.length > 0 && <BlockedAlert tasks={dev.blocked} />}
        {developing.length > 0 && <MyTasks data={dev} projects={developing} fit />}
      </div>

      <aside className="mt-8 flex min-h-0 min-w-0 flex-col gap-6 xl:mt-0 xl:pt-16">
        <NeedsYou />
        {all.length > 0 && (
          <section className="flex min-h-0 flex-col">
            <SectionTitle title={t("myProjects")} />
            <div className="min-h-0 space-y-2.5 xl:-mx-5 xl:-mt-2 xl:-mb-8 xl:overflow-y-auto xl:px-5 xl:pt-2 xl:pb-8" style={{ scrollbarWidth: "none" }}>
              {all.map((p) => (
                <ProjectProgressCard key={p.id} project={p} />
              ))}
            </div>
          </section>
        )}
      </aside>
    </div>
  );
}

function FirstProject() {
  const t = useTranslations("home");
  return (
    <Card className="flex flex-col items-center gap-3 py-12 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-2 text-muted">
        <FolderPlus size={22} strokeWidth={1.6} />
      </span>
      <div className="display text-22">{t("firstProject")}</div>
      <p className="max-w-sm text-14 leading-7 text-muted">{t("firstProjectText")}</p>
      <Link href="/projects" className="mt-1 inline-flex h-10 items-center gap-2 rounded-legacy-11 bg-text px-4 text-14 font-medium text-bg transition hover:brightness-[1.06] active:scale-[0.98]">
        <FolderPlus size={16} strokeWidth={1.9} /> {t("projects")}
      </Link>
    </Card>
  );
}
