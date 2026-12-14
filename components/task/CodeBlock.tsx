"use client";

import { Check, Copy, GitBranch, GitPullRequest } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { cx } from "@/components/ui";
import { firstName } from "@/lib/format";
import { branchName, codeAttention, codeStage, nextEvent, type CodeStage, type Tone } from "@/lib/integrations/gitlab";
import { useMe, useStore } from "@/lib/store";
import { useUI } from "@/lib/ui";
import type { Member, MergeRequest, Task } from "@/lib/types";
import { ExternalCodeStatus, useIntegrationStatus } from "@/components/integrations/IntegrationStatus";
import { DEMO_MODE } from "@/lib/mode";
import { externalCodeAttention } from "@/lib/integrations/core/status";

const TONE: Record<Tone, string> = { neutral: "var(--blue)", good: "var(--green)", warn: "var(--yellow)", bad: "var(--red)" };
const STAGES: CodeStage[] = ["branch", "review", "merge", "deploy"];

type CodeTranslator = (key: "fromYou" | "fromPerson" | "checksRunning" | "checksPassed" | "closed" | "failed" | "buildStep" | "openForReason" | "production" | "staging" | "awaitingDeploy" | "draft" | "changes" | "approved" | "yourReview" | "personReview", values?: Record<string, string | number>) => string;
export function codeSentence(mr: MergeRequest, members: Member[], meId: string, t: CodeTranslator): { main: string; sub?: string } {
  const who = (id?: string) => (id === meId ? t("fromYou") : t("fromPerson", { name: firstName(members.find((m) => m.id === id)?.name ?? "") }));
  const reviewer = mr.reviewerIds[0];
  const checks = mr.pipeline === "running" ? t("checksRunning") : mr.pipeline === "passed" ? t("checksPassed") : undefined;
  if (mr.state === "closed") return { main: t("closed") };
  if (mr.pipeline === "failed") return { main: t("failed", { job: mr.failedJob ?? t("buildStep") }), sub: t("openForReason") };
  if (mr.state === "merged")
    return { main: mr.env === "production" ? t("production") : mr.env === "staging" ? t("staging") : t("awaitingDeploy") };
  if (mr.state === "draft") return { main: t("draft"), sub: checks };
  if (mr.review === "changes") return { main: t("changes", { n: mr.notes, who: who(reviewer) }), sub: checks };
  if (mr.review === "approved") return { main: t("approved", { who: who(reviewer) }), sub: checks };
  return { main: reviewer === meId ? t("yourReview") : t("personReview", { name: firstName(members.find((m) => m.id === reviewer)?.name ?? "") }), sub: checks };
}

export function CodeBlock({ task, hideBranch }: { task: Task;   hideBranch?: boolean }) {
  const t = useTranslations("codeStatus");
  const me = useMe()!;
  const members = useStore((s) => s.members);
  const mrs = [...(task.mrs ?? [])].sort((a, b) => Number(a.state === "closed") - Number(b.state === "closed"));
  const branch = !hideBranch && task.status !== "done";
  if (!DEMO_MODE) return <div className="space-y-3"><ExternalCodeStatus taskId={task.id} />{branch && <CopyBranch task={task} />}</div>;
  if (!mrs.length) return branch ? <CopyBranch task={task} /> : null;
  return (
    <div className="space-y-2">
      {mrs.map((mr) => {
        const { stage, tone } = codeStage(mr);
        const { main, sub } = codeSentence(mr, members, me.id, t);
        return (
          <a key={mr.iid} href={mr.url} target="_blank" rel="noreferrer" className="block rounded-16 bg-surface p-4 transition hairline hover:bg-surface-2">
            <div className="flex items-start gap-3">
              <GitPullRequest size={18} strokeWidth={1.8} className="mt-0.5 shrink-0" style={{ color: TONE[tone] }} />
              <div className="min-w-0 flex-1">
                <div className="text-legacy-0.95 font-medium">{main}</div>
                <div className="truncate text-legacy-0.78 text-faint">
                  {sub ? `${sub} · ` : ""}
                  <span dir="ltr" className="num">
                    !{mr.iid}
                  </span>{" "}
                  {mr.title.replace(/^[A-Z]+-\d+:\s*/, "")}
                </div>
              </div>
            </div>
            <Journey stage={stage} tone={tone} />
          </a>
        );
      })}
    </div>
  );
}

function Journey({ stage, tone }: { stage: CodeStage; tone: Tone }) {
  const t = useTranslations("codeStatus.stages");
  const at = STAGES.findIndex((s) => s === stage);
  const reached = (i: number) => i < at || (i === at && tone === "good");
  return (
    <div className="mt-3.5 grid grid-cols-4">
      {STAGES.map((s, i) => (
        <div key={s} className="relative flex flex-col items-center gap-1.5">
          {i > 0 && <span className="absolute top-[5px] end-1/2 h-[2px] w-full -translate-y-1/2" style={{ background: i <= at ? (i === at && tone !== "good" ? "var(--line-strong)" : "var(--green)") : "var(--line)" }} />}
          <span
            className="relative h-[10px] w-[10px] rounded-full"
            style={{
              background: i === at ? TONE[tone] : reached(i) ? "var(--green)" : "var(--surface-3)",
              boxShadow: i === at ? `0 0 0 4px color-mix(in oklab, ${TONE[tone]} 22%, transparent)` : undefined,
            }}
          />
          <span className={cx("text-legacy-0.7", i === at ? "font-medium text-text" : "text-faint")}>{t(s)}</span>
        </div>
      ))}
    </div>
  );
}

export function BranchChip({ name }: { name: string }) {
  const t = useTranslations("codeStatus");
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        navigator.clipboard?.writeText(name).catch(() => {});
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }}
      title={copied ? t("branchCopied") : t("copyBranch")}
      aria-label={`${t("copyBranch")}: ${name}`}
      className="group inline-flex max-w-full items-center gap-1.5 rounded-8 px-1.5 py-0.5 text-faint transition hover:bg-surface-2 hover:text-text"
    >
      <GitBranch size={12} strokeWidth={1.8} className="shrink-0" />
      <span dir="ltr" className="num truncate text-11">{name}</span>
      {copied ? <Check size={12} className="shrink-0 text-green" strokeWidth={2.4} /> : <Copy size={11} className="shrink-0 opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100 [@media(hover:none)]:opacity-100" />}
      <span role="status" className="sr-only">{copied ? t("branchCopied") : ""}</span>
    </button>
  );
}

function CopyBranch({ task }: { task: Task }) {
  const t = useTranslations("codeStatus");
  const [copied, setCopied] = useState(false);
  const name = branchName(task);
  return (
    <button
      onClick={() => {
        navigator.clipboard?.writeText(name).catch(() => {});
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }}
      className="group flex w-full items-center gap-3 rounded-16 border border-dashed border-line-strong px-4 py-3 text-start transition hover:border-blue/60 hover:bg-blue/5"
    >
      <GitBranch size={17} strokeWidth={1.8} className="shrink-0 text-muted" />
      <div className="min-w-0 flex-1">
        <div className="text-14 font-medium">{copied ? t("branchCopied") : t("copyBranch")}</div>
        <div dir="ltr" className="num truncate text-start text-12 text-faint">
          {name}
        </div>
      </div>
      {copied ? <Check size={16} className="text-green" strokeWidth={2.2} /> : <Copy size={15} className="text-faint transition group-hover:text-text" />}
    </button>
  );
}

export function CodeMark({ task, className }: { task: Task; className?: string }) {
  const t = useTranslations("codeStatus");
  const external = useIntegrationStatus(task.id);
  const tone = DEMO_MODE ? codeAttention(task) : externalCodeAttention(external.items);
  if (!tone) return null;
  return (
    <span title={tone === "bad" ? t("checkFailed") : t("reviewNotes")} className={cx("inline-flex shrink-0", className)}>
      <GitPullRequest size={14} strokeWidth={2} style={{ color: TONE[tone] }} />
    </span>
  );
}

export function useCodeAlerts() {
  const tr = useTranslations("codeStatus");
  const me = useMe();
  const activity = useStore((s) => s.activity);
  const tasks = useStore((s) => s.tasks);
  const members = useStore((s) => s.members);
  const say = useUI((u) => u.say);
  const openTask = useUI((u) => u.openTask);
  const seen = useRef<number | null>(null);

  useEffect(() => {
    if (seen.current === null) {
      seen.current = activity.length;
      return;
    }
    const fresh = activity.slice(seen.current);
    seen.current = activity.length;
    if (!me) return;
    for (const a of fresh) {
      if (a.meta.toId !== me.id || a.actorId === me.id) continue;
      const t = tasks.find((x) => x.id === a.taskId);
      if (!t) continue;
      const text =
        a.kind === "review_requested"
          ? tr("reviewRequested", { title: t.title })
          : a.kind === "mr_comment"
            ? tr("newNotes", { title: t.title })
            : a.kind === "pipeline_failed"
              ? tr("pipelineFailed", { title: t.title })
              : null;
      if (text) say(text, { label: tr("open"), run: () => openTask(t.id) });
    }
  }, [activity, me, tasks, members, say, openTask, tr]);
}

export function useGitlabSimulator() {
  const tr = useTranslations("codeStatus");
  const me = useMe();
  const say = useUI((u) => u.say);
  return () => {
    const s = useStore.getState();
    if (!me) return;
    const live = s.projects.filter((p) => p.status !== "buried" && p.memberIds.includes(me.id));
    const devs = (pid: string) => {
      const p = live.find((x) => x.id === pid)!;
      return p.memberIds.filter((m) => !p.supervisorIds.includes(m));
    };
    const nextIid = Math.max(40, ...s.tasks.flatMap((t) => (t.mrs ?? []).map((m) => m.iid))) + 1;
    const pool = s.tasks.filter((t) => live.some((p) => p.id === t.projectId) && t.sprintId && (t.status !== "done" || t.mrs?.length));
    const mine = pool.filter((t) => t.assigneeId === me.id);
    const candidates = (mine.length ? mine : pool)
      .map((t) => ({ t, e: nextEvent(t, devs(t.projectId), nextIid) }))
      .filter((x) => x.e);
    if (!candidates.length) return say(tr("nothingToSimulate"));
    const { t, e } = candidates[Math.floor(Math.random() * candidates.length)];
    const prev = t.status;
    const auto = s.gitlabEvent(e!);
    if (auto)
      say(auto === "done" ? tr("simulatedDone", { title: t.title }) : tr("simulatedReview", { title: t.title }), { label: tr("undo"), run: () => s.setStatus(t.id, prev) });
    else if (t.assigneeId === me.id && e!.type !== "review" && e!.type !== "pipeline") say(tr("gitlabUpdate", { title: t.title }), { label: tr("open"), run: () => useUI.getState().openTask(t.id) });
  };
}
