"use client";

import { usePresenceMap } from "@/lib/usePresence";
import { AnimatePresence, motion } from "motion/react";
import { CheckCircle2, HandHelping, MoreHorizontal, ShieldCheck, UserPlus } from "lucide-react";
import { IntentLink } from "@/components/ui/IntentLink";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Avatar, Card, cx } from "@/components/ui";
import { ago } from "@/lib/format";
import { capacityOf } from "@/lib/metrics";
import { memberWork, memberWorkLabel, memberWorkText, type MemberWork } from "@/lib/domain/memberWork";
import { useMe, useStore } from "@/lib/store";
import { roleIn } from "@/lib/roles";
import { canManageProject } from "@/lib/store/helpers";
import { Member, Project, Sprint } from "@/lib/types";
import { DEMO_MODE } from "@/lib/mode";
import { ProjectInvites } from "../ProjectInvites";
import { useShallow } from "zustand/react/shallow";
import { EASE } from "@/lib/design/tokens";

type Row = { member: Member; work: MemberWork; capacity: number };

export function Members({ project, sprint }: { project: Project; sprint?: Sprint }) {
  const locale = useLocale();
  const t = useTranslations("projectMembers");
  const workText = useTranslations("memberWork");
  const roleLabel = useTranslations("labels.role");
  const statusLabel = useTranslations("labels.workStatus");
  const me = useMe()!;
  const { members, tasks, toggleProjectMember, setProjectRole } = useStore(useShallow((s) => ({ members: s.members, tasks: s.tasks, toggleProjectMember: s.toggleProjectMember, setProjectRole: s.setProjectRole })));
  const activity = useStore((s) => s.activity);
  const team = members.filter((m) => project.memberIds.includes(m.id));
  const others = members.filter((m) => !project.memberIds.includes(m.id));
  const isSupervisor = useStore((st) => canManageProject(st, project.id));
  const encrypted = project.encrypted && !DEMO_MODE;
  const [adding, setAdding] = useState(false);
  const [managing, setManaging] = useState<string | null>(null);

  const supervisors = team.filter((m) => roleIn(project, m.id) === "supervisor");
  const planning = useStore((s) => s.sprints.find((sp) => sp.projectId === project.id && sp.status === "planning"));
  const shownSprint = sprint ?? planning;
  const phase = sprint ? "active" : "planning";
  const devs: Row[] = team
    .filter((m) => roleIn(project, m.id) === "developer")
    .map((m) => {
      const capacity = shownSprint ? capacityOf(shownSprint, m) : m.capacity;
      const mine = shownSprint ? tasks.filter((t) => t.sprintId === shownSprint.id && t.assigneeId === m.id) : [];
      return { member: m, capacity, work: memberWork(mine, phase, capacity) };
    });
  const presence = usePresenceMap(devs.map((d) => d.member));
  const team_ = devs.reduce((a, { work: w, capacity }) => {
    if (w.kind === "planning") return { done: a.done + w.assigned, total: a.total + capacity };
    if (w.kind === "active" && w.unit === "points") return { done: a.done + w.done, total: a.total + w.total };
    if (w.kind === "complete" && w.unit === "points") return { done: a.done + w.total, total: a.total + w.total };
    return a;
  }, { done: 0, total: 0 });
  const teamOver = phase === "planning" && team_.done > team_.total;
  const pct = team_.total ? Math.min(100, Math.round((team_.done / team_.total) * 100)) : 0;
  const lastSeen = (id: string) => activity.filter((a) => a.actorId === id).sort((a, b) => b.at.localeCompare(a.at))[0];

  const manage = (m: Member) =>
    isSupervisor && (
      <AnimatePresence initial={false}>
        {managing === m.id && (
          <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-t-[0.5px] border-line pt-2.5">
              <div className="grid grid-cols-2 gap-0.5 rounded-10 bg-surface-2 p-0.5">
                {(["developer", "supervisor"] as const).map((r) => (
                  <button key={r} onClick={() => setProjectRole(project.id, m.id, r)} className={cx("rounded-8 px-2.5 py-1 text-12 font-medium transition", roleIn(project, m.id) === r ? "hairline bg-surface text-text shadow-card" : "text-muted")}>
                    {roleLabel(r)}
                  </button>
                ))}
              </div>
              {m.id !== me.id && (
                <button onClick={() => toggleProjectMember(project.id, m.id)} className="text-12 text-muted hover:text-red">
                  {t("remove")}
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    );

  const manageBtn = (m: Member) =>
    isSupervisor && (
      <button onClick={() => setManaging((v) => (v === m.id ? null : m.id))} aria-expanded={managing === m.id} aria-label={t("manage", { name: m.name })} className={cx("grid size-7 shrink-0 place-items-center rounded-full text-muted transition hover:bg-surface-2 hover:text-text", managing === m.id && "bg-surface-2 text-text")}>
        <MoreHorizontal size={16} />
      </button>
    );

  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-center gap-x-8 gap-y-4 !p-4">
        <div className="flex items-center gap-3">
          <div className="flex -space-x-2 rtl:space-x-reverse">
            {team.slice(0, 5).map((m) => (
              <Avatar key={m.id} member={m} size={34} ring />
            ))}
          </div>
          <div>
            <div className="display text-18 leading-tight">{t("members", { n: team.length })}</div>
            <div className="text-12 text-muted">
              {t("roleCounts", { supervisors: supervisors.length, developers: devs.length })}
            </div>
          </div>
        </div>
        {devs.length > 0 && (
          <div className="min-w-[180px] flex-1">
            <div className="mb-1.5 flex items-baseline justify-between text-12 text-muted">
              <span>{phase === "planning" ? t("assignedCapacity") : t("sprintProgress")}</span>
              <span className="num">
                <b className={cx("text-15 font-medium", teamOver ? "text-red" : "text-text")}>{team_.done}</b> / {team_.total}
              </span>
            </div>
            <span className="block h-1.5 overflow-hidden rounded-full bg-surface-3">
              <motion.span className="block h-full rounded-full" style={{ background: teamOver ? "var(--red)" : phase === "planning" ? "var(--blue)" : "var(--green)" }} initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 0.8, ease: EASE.outQuint }} />
            </span>
          </div>
        )}
        {isSupervisor && (encrypted || others.length > 0) && (
          <button onClick={() => setAdding((v) => !v)} aria-expanded={adding} className={cx("inline-flex h-9 items-center gap-2 rounded-legacy-11 px-3.5 text-13 font-medium transition", adding ? "bg-text text-bg" : "bg-surface-2 hover:bg-surface-3")}>
            <UserPlus size={15} /> {encrypted ? t("invite") : t("add")}
          </button>
        )}
      </Card>

      <AnimatePresence initial={false}>
        {adding && isSupervisor && (
          <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
            {encrypted ? (
              <ProjectInvites project={project} meId={me.id} />
            ) : (
              <Card className="!p-4">
                <div className="eyebrow mb-2 text-muted">{t("chooseMember")}</div>
                <div className="flex flex-wrap gap-2">
                  {others.map((m) => (
                    <button key={m.id} onClick={() => toggleProjectMember(project.id, m.id)} className="flex items-center gap-2 rounded-legacy-11 bg-surface-2 py-1 ps-1 pe-3 text-13 hover:bg-surface-3">
                      <Avatar member={m} size={26} /> {m.name} +
                    </button>
                  ))}
                </div>
              </Card>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {supervisors.length > 0 && (
        <section>
          <div className="eyebrow mb-2 flex items-center gap-1.5 text-muted">
            <ShieldCheck size={13} /> {t("supervisors")}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {supervisors.map((m) => {
              const seen = lastSeen(m.id);
              return (
                <Card key={m.id} className="space-y-2.5 !rounded-16 !p-3">
                  <div className="flex items-center gap-3">
                    <IntentLink href={`/profile/${m.id}`} className="flex min-w-0 flex-1 items-center gap-3">
                      <Avatar member={m} size={38} status />
                      <span className="min-w-0">
                        <span className="block truncate text-15 font-medium">{m.name}</span>
                        <span className="block truncate text-12 text-muted">
                          {m.title}{seen ? ` · ${t("lastActivity", { time: ago(seen.at, locale) })}` : ""}
                        </span>
                      </span>
                    </IntentLink>
                    {manageBtn(m)}
                  </div>
                  {manage(m)}
                </Card>
              );
            })}
          </div>
        </section>
      )}

      {devs.length > 0 && (
        <section>
          <div className="eyebrow mb-2 text-muted">{t("developers")}</div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {devs.map(({ member: m, work }) => {
              const label = memberWorkLabel(work, (w) => memberWorkText(w, workText));
              const live = presence.get(m.id)!.status;
              const available = live === "available";
              return (
                <Card key={m.id} className="space-y-3 !rounded-16 !p-3.5">
                  <div className="flex items-center gap-3">
                    <IntentLink href={`/profile/${m.id}`} className="flex min-w-0 flex-1 items-center gap-3">
                      <Avatar member={m} size={40} status />
                      <span className="min-w-0">
                        <span className="block truncate text-15 font-medium">{m.name}</span>
                        <span className="block truncate text-12 text-muted">
                          {m.title}{available ? "" : ` · ${statusLabel(live)}`}
                        </span>
                      </span>
                    </IntentLink>
                    {manageBtn(m)}
                  </div>
                  <div>
                    <div className="mb-1.5 flex items-start justify-between gap-2">
                      <span className={cx("flex min-w-0 items-start gap-1 text-12 leading-5", label.tone === "over" ? "font-medium text-red" : label.tone === "success" ? "font-medium text-green" : "text-muted")}>
                        {label.tone === "success" && <CheckCircle2 size={13} strokeWidth={2.2} className="mt-[3px] shrink-0" />}
                        {label.text}
                      </span>
                      <span className={cx("num shrink-0 text-13", work.kind === "none" && "text-faint")}>{label.figure}</span>
                    </div>
                    <span className="flex h-1.5 overflow-hidden rounded-full bg-surface-3">
                      <motion.span className="block h-full shrink-0" style={{ background: label.tone === "over" ? "var(--red)" : work.kind === "planning" ? "var(--blue)" : "var(--green)" }} initial={{ width: 0 }} animate={{ width: `${label.fill}%` }} transition={{ duration: 0.8, ease: EASE.outQuint }} />
                      {label.pending > 0 && <motion.span className="block h-full shrink-0" style={{ background: "var(--yellow)" }} initial={{ width: 0 }} animate={{ width: `${label.pending}%` }} transition={{ duration: 0.8, ease: EASE.outQuint }} />}
                    </span>
                    {available && (
                      <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-green/12 px-2 py-0.5 text-11 font-medium text-green">
                        <HandHelping size={12} strokeWidth={2} /> {t("availableToHelp")}
                      </span>
                    )}
                  </div>
                  {manage(m)}
                </Card>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
