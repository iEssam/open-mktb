"use client";

import { useSprintFormatter } from "@/lib/useSprintFormatter";
import { strToU8, zipSync } from "fflate";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, Check, ChevronDown, FileDown, FileUp, Hourglass, X, type LucideIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { projectName } from "@/lib/projectName";
import { Avatar, Button, cx, StatusDot } from "@/components/ui";
import { firstName } from "@/lib/format";
import { buildExport, parseJiraCsv, planImport, type FieldChange, type ImportPlan, type JiraRow } from "@/lib/integrations/jira";
import { TASK_TITLE_MAX_LENGTH } from "@/lib/domain/tasks";
import { ImportLimitError, INPUT_LIMITS } from "@/lib/inputLimits";
import { STATUS_ORDER } from "@/lib/labels";
import { useStore } from "@/lib/store";
import { useUI } from "@/lib/ui";
import { JIRA_IMPORT_MAX_OPERATIONS, jiraImportOperations, StaleJiraPlanError } from "@/lib/domain/jira";
import { flushPendingSaves } from "@/lib/store/persistence";
import type { Member, Project, TaskStatus } from "@/lib/types";
import { useShallow } from "zustand/react/shallow";
import { CurvedScrollArea } from "@/components/ui/CurvedScrollArea";
import { holdPageRef } from "@/lib/holdPageBehind";
import { SPRING } from "@/lib/design/tokens";
import { Overlay } from "@/components/ui/Overlay";

export function JiraSheet({ project, file, onClose }: { project: Project; file?: File | null; onClose: () => void }) {
  const common = useTranslations("common");
  const t = useTranslations("jira");
  const limitText = useTranslations("inputLimits");
  const [rows, setRows] = useState<{ name: string; rows: JiraRow[]; missing: string[] } | null>(null);
  const [readError, setReadError] = useState("");
  const reading = useRef(0);
  const read = async (f: File | Blob, name: string) => {
    const attempt = ++reading.current;
    setReadError("");
    setRows(null);
    try {
      if (f.size > INPUT_LIMITS.jiraBytes) throw new ImportLimitError("jiraBytes");
      const parsed = parseJiraCsv(await f.text());
      if (attempt === reading.current) setRows({ name, ...parsed });
    } catch (error) {
      if (attempt !== reading.current) return;
      setReadError(error instanceof ImportLimitError
        ? error.limit === "jiraRows"
          ? limitText("jiraCount", { max: INPUT_LIMITS.jiraRows })
          : limitText("jiraSize", { max: INPUT_LIMITS.jiraBytes / 1_048_576 })
        : t("invalidFile"));
    }
  };
  useEffect(() => {
    if (file) void read(file, file.name);
  }, [file]);

  return (
    <Overlay ref={holdPageRef} className="grid place-items-center p-3 sm:p-6" onClick={onClose}>
      <motion.div
        initial={{ y: 40, scale: 0.98 }}
        animate={{ y: 0, scale: 1 }}
        exit={{ y: 30, opacity: 0 }}
        transition={SPRING.sheet}
        onClick={(e) => e.stopPropagation()}
        data-jira-sheet
        className="relative flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-28 bg-surface-overlay text-text shadow-dialog"
      >
        <div className="relative shrink-0 px-14 pt-6 pb-5 text-center">
          <div className="mx-auto max-w-md space-y-1">
            <div className="eyebrow truncate text-muted">{projectName(project, common("lockedProject"))}</div>
            <h2 className="display text-32">Jira</h2>
            <p className="wrap-anywhere text-legacy-0.9 text-muted">{rows ? rows.name : t("intro")}</p>
          </div>
          <button type="button" onClick={onClose} className="absolute end-2 top-2 grid size-11 cursor-pointer place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-text focus-visible:bg-surface-2" aria-label={t("close")}>
            <X size={20} aria-hidden />
          </button>
        </div>
        <CurvedScrollArea label={t("sync")} className="flex-1" viewportClassName="px-4 pb-6 sm:px-6" style={{ borderTopLeftRadius: 0, borderTopRightRadius: 0 }}>
          {readError && <p role="alert" className="mb-3 text-center text-14 text-red">{readError}</p>}
          {rows ? (
            <Preview project={project} parsed={rows} onBack={() => setRows(null)} onDone={onClose} />
          ) : (
            <Doors project={project} onFile={(f) => read(f, f.name)} onSample={async () => read(await (await fetch("/samples/jira-sample.csv")).blob(), t("sampleName"))} />
          )}
        </CurvedScrollArea>
      </motion.div>
    </Overlay>
  );
}


const jiraCard = "flex min-w-0 flex-col items-center gap-3 rounded-22 border px-4 py-5 text-center sm:px-5 md:min-h-[16rem]";

function JiraCardHeading({ icon: Icon, label, title, active }: { icon: LucideIcon; label: string; title: string; active?: boolean }) {
  return (
    <div className="space-y-1">
      <Icon size={32} strokeWidth={1.4} aria-hidden className={cx("mx-auto mb-3", active ? "text-blue" : "text-muted")} />
      <div className="eyebrow text-muted">{label}</div>
      <h3 className="display text-24">{title}</h3>
    </div>
  );
}

function Doors({ project, onFile, onSample }: { project: Project; onFile: (f: File) => void; onSample: () => void }) {
  const t = useTranslations("jira");
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const pending = project.jira?.pending;

  return (
    <div className="space-y-4">
      {pending && (
        <div className="flex items-start gap-3 rounded-16 bg-yellow/15 px-4 py-3 text-14">
          <Hourglass size={17} strokeWidth={1.8} className="mt-0.5 shrink-0 text-yellow" />
          <div>
            <div className="font-medium">{t("pending", {n: pending.taskIds.length})}</div>
            <div className="text-muted">{t("pendingHelp")}</div>
          </div>
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <div
          onDragOver={(e) => (e.preventDefault(), setOver(true))}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            const f = e.dataTransfer.files[0];
            if (f) onFile(f);
          }}
          className={cx(
            jiraCard, "border-dashed transition-colors",
            over ? "border-blue bg-blue/8" : "border-line-strong bg-surface",
          )}
        >
          <JiraCardHeading icon={FileUp} label={t("fromJira")} title={t("dropFile")} active={over} />
          <p className="max-w-[18rem] text-legacy-0.82 leading-6 text-muted">{t("dropHelp")}</p>
          <div className="mt-auto flex flex-wrap items-center justify-center gap-2 pt-1">
            <Button type="button" variant="solid" onClick={() => input.current?.click()}>
              <FileUp size={15} strokeWidth={1.8} aria-hidden /> {t("chooseFile")}
            </Button>
            <Button type="button" variant="ghost" onClick={onSample}>{t("trySample")}</Button>
          </div>
          <input ref={input} type="file" accept=".csv,text/csv" hidden onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
        </div>

        <ExportDoor project={project} />
      </div>
      <p className="text-center text-12 text-faint">{t("transferHelp")}</p>
    </div>
  );
}

function ExportDoor({ project }: { project: Project }) {
  const t = useTranslations("jira");
  const tc = useTranslations("confirm");
  const locale = useLocale();
  const { sprintLabel } = useSprintFormatter();
  const { sprints, tasks, members } = useStore(useShallow((s) => ({ sprints: s.sprints, tasks: s.tasks, members: s.members })));
  const markJiraExported = useStore((s) => s.markJiraExported);
  const say = useUI((u) => u.say);
  const options = sprints
    .filter((s) => s.projectId === project.id)
    .sort((a, b) => b.number - a.number)
    .slice(0, 3);
  const [sprintId, setSprintId] = useState(options.find((s) => s.status === "active")?.id ?? options.find((s) => s.status === "done")?.id ?? options[0]?.id);
  const list = tasks.filter((t) => t.sprintId === sprintId);
  const out = buildExport(list, project, members);
  const sprint = options.find((s) => s.id === sprintId);

  const download = (confirmed = false): void => {
    if (!sprint) return;
    if (project.encrypted && !confirmed) {
      return useUI.getState().ask({ title: tc("exportTitle"), body: t("encryptedExportWarning"), confirmLabel: tc("download"), danger: true, onConfirm: () => download(true) });
    }
    const base = `${(list[0]?.key.split("-")[0] ?? "office").toLowerCase()}-sprint-${String(sprint.number).padStart(2, "0")}`;
    const files: Record<string, Uint8Array> = {};
    if (out.create) files[`${base}-create.csv`] = strToU8(out.create);
    if (out.update) files[`${base}-update.csv`] = strToU8(out.update);
    const names = Object.keys(files);
    const blob = names.length === 1 ? new Blob([files[names[0]] as BlobPart], { type: "text/csv" }) : new Blob([zipSync(files) as BlobPart], { type: "application/zip" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = names.length === 1 ? names[0] : `${base}-jira.zip`;
    a.click();
    URL.revokeObjectURL(a.href);
    markJiraExported(project.id, list.map((t) => t.id));
    say(out.createCount ? t("exportedAwaiting", {n: out.createCount}) : t("exportedUpdate"));
  };

  return (
    <div className={cx(jiraCard, "border-line bg-surface")}>
      <JiraCardHeading icon={FileDown} label={t("toJira")} title={t("prepareFile")} />
      {options.length > 0 && <div className="flex flex-wrap justify-center gap-1.5">
        {options.map((s) => (
          <button
            key={s.id}
            type="button"
            aria-pressed={s.id === sprintId}
            onClick={() => setSprintId(s.id)}
            className={cx("rounded-legacy-9 px-3 py-1 text-legacy-0.8 transition", s.id === sprintId ? "bg-text text-bg" : "bg-surface-2 text-muted hover:text-text")}
          >
            {sprintLabel(s)}
          </button>
        ))}
      </div>}
      <p className="max-w-[18rem] text-legacy-0.82 leading-6 text-muted">
        {list.length === 0
          ? t("noSprintTasks")
          : t("exportSummary", {items: new Intl.ListFormat(locale, {style: "long", type: "conjunction"}).format([...(out.createCount ? [t("willCreate", {n: out.createCount})] : []), ...(out.updateCount ? [t("willUpdate", {n: out.updateCount})] : [])])})}
      </p>
      <div className="mt-auto pt-1">
        <Button type="button" variant="solid" disabled={!list.length} onClick={() => download()}>
          <FileDown size={15} strokeWidth={1.8} aria-hidden /> {t("download")}
        </Button>
      </div>
    </div>
  );
}


function Preview({ project, parsed, onBack, onDone }: { project: Project; parsed: { rows: JiraRow[]; missing: string[] }; onBack: () => void; onDone: () => void }) {
  const t = useTranslations("jira");
  const limitText = useTranslations("inputLimits");
  const locale = useLocale();
  const list = new Intl.ListFormat(locale, {style: "long", type: "conjunction"});
  const { tasks, members, activity } = useStore(useShallow((s) => ({ tasks: s.tasks, members: s.members, activity: s.activity })));
  const apply = useStore((s) => s.applyJiraImport);
  const saveMaps = useStore((s) => s.saveJiraMaps);
  const say = useUI((u) => u.say);
  const [choices, setChoices] = useState<Record<string, "ours" | "jira">>({});
  const [committed, setCommitted] = useState(false);
  const [stale, setStale] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  const plan = useMemo(() => {
    const lastLocal = new Map<string, string>();
    for (const a of activity) if ((lastLocal.get(a.taskId) ?? "") < a.at) lastLocal.set(a.taskId, a.at);
    return planImport(parsed.rows, { project, tasks, members, lastLocal });
  }, [parsed, project, tasks, members, activity]);

  if (committed) return null;
  if (parsed.missing.length)
    return (
      <Notice title={t("invalidFile")} text={t("missingColumns", {columns: list.format(parsed.missing)})} onBack={onBack} />
    );
  if (plan.duplicates.length)
    return <Notice title={t("duplicatesTitle")} text={t("duplicatesHelp", {items: list.format(plan.duplicates)})} onBack={onBack} />;
  if (plan.longTitles.length || plan.longDescriptions.length) {
    const errors = [
      plan.longTitles.length ? t("longTitlesHelp", { max: TASK_TITLE_MAX_LENGTH, items: list.format(plan.longTitles) }) : "",
      plan.longDescriptions.length ? limitText("jiraDescription", { max: INPUT_LIMITS.taskDescription, items: list.format(plan.longDescriptions) }) : "",
    ].filter(Boolean);
    return <Notice title={t("invalidFile")} text={errors.join(" ")} onBack={onBack} />;
  }
  if (plan.unmappedStatuses.length || plan.unmappedPeople.length)
    return <MappingQuestions plan={plan} project={project} members={members} onAnswer={(st, ppl) => saveMaps(project.id, st, ppl)} onBack={onBack} />;

  const nothing = !plan.created.length && !plan.changed.length && !plan.linked.length && !plan.rebased.length;
  if (nothing) return <Notice title={t("allMatch")} text={t("allMatchHelp", {n: parsed.rows.length})} onBack={onBack} ok />;

  if (jiraImportOperations(plan) > JIRA_IMPORT_MAX_OPERATIONS)
    return <Notice title={t("tooLargeTitle")} text={t("tooLargeHelp", {n: parsed.rows.length})} onBack={onBack} />;

  const commit = async () => {
    if (saving) return;
    setSaving(true);
    setSaveFailed(false);
    try {
      await flushPendingSaves(15000, true);
    } catch {
      setSaving(false);
      setSaveFailed(true);
      return;
    }
    let r: ReturnType<typeof apply>;
    try {
      r = apply(project.id, plan, choices);
    } catch (error) {
      setSaving(false);
      if (!(error instanceof StaleJiraPlanError)) throw error;
      setChoices({});
      setStale(true);
      return;
    }
    try {
      await flushPendingSaves(30000, true);
    } catch {
      setSaving(false);
      setCommitted(true);
      say(t("saveFailed"));
      onDone();
      return;
    }
    const parts = [...(r.added ? [t("resultAdded", {n:r.added})] : []), ...(r.updated ? [t("resultUpdated", {n:r.updated})] : []), ...(r.linked ? [t("resultLinked", {n:r.linked})] : [])];
    say(parts.length ? list.format(parts) : t("baselineSaved"));
    setCommitted(true);
    onDone();
  };

  return (
    <div className="space-y-5">
      {stale && <p role="alert" className="text-sm text-muted">{t("stalePreview")}</p>}
      {saveFailed && <p role="alert" className="text-sm text-muted">{t("pendingSaveFailed")}</p>}
      {plan.rebased.length > 0 && <p className="text-sm text-muted">{t("baselinePending")}</p>}
      {(plan.created.length > 0 || plan.changed.length > 0) && (
        <div className="grid grid-cols-3 gap-3">
          <Count n={plan.created.length} label={t("new")} tone="blue" />
          <Count n={plan.changed.length} label={t("changed")} tone="yellow" />
          <Count n={plan.unchanged} label={t("unchanged")} />
        </div>
      )}
      {plan.linked.length > 0 && (
        <div className="flex items-start gap-3 rounded-20 bg-green/12 px-5 py-4">
          <Check size={20} strokeWidth={2.2} className="mt-0.5 shrink-0 text-green" />
          <div>
            <div className="display text-legacy-1.2">{t("importConfirmed")}</div>
            <div className="text-legacy-0.85 text-muted">
              {t("linkedCount", {n: plan.linked.length})}{" "}
              <span dir="ltr" className="num">
                {plan.linked.slice(0, 4).map((l) => l.key).join(", ")}
                {plan.linked.length > 4 ? "…" : ""}
              </span>
            </div>
          </div>
        </div>
      )}

      {plan.changed.length > 0 && (
        <Group title={t("changed")} open>
          {plan.changed.map(({ task, row, changes }) => (
            <div key={task.id} className="rounded-14 bg-surface p-3 hairline">
              <div className="flex items-baseline gap-2">
                <span className="truncate text-legacy-0.92 font-medium">{task.title}</span>
                <span className="num shrink-0 text-legacy-0.72 text-faint" dir="ltr">
                  {row.key || task.jira?.key}
                </span>
              </div>
              <div className="mt-1.5 space-y-1">
                {changes.map((c) => {
                  const id = `${task.id}:${c.field}`;
                  const pick = choices[id] ?? (c.conflict && !c.jiraNewer ? "ours" : "jira");
                  return (
                    <div key={c.field} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-legacy-0.82">
                      <span className="text-faint">{t(`fields.${c.field}`)}:</span>
                      <Value c={c} side="from" members={members} struck={pick === "jira"} />
                      <ArrowLeft size={13} className="text-faint ltr:rotate-180" />
                      <Value c={c} side="to" members={members} struck={pick === "ours"} />
                      {c.conflict && (
                        <button
                          onClick={() => setChoices((x) => ({ ...x, [id]: pick === "jira" ? "ours" : "jira" }))}
                          className="ms-auto rounded-8 bg-yellow/15 px-2 py-0.5 text-legacy-0.72 text-text transition hover:bg-yellow/25"
                          title={t("conflict")}
                        >
                          {t(pick === "jira" ? "keepOurs" : "useJira")}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </Group>
      )}

      {plan.created.length > 0 && (
        <Group title={t("newToBacklog")}>
          {plan.created.map(({ row, values }) => (
            <div key={row.key || row.summary} className="flex items-center gap-2.5 rounded-12 bg-surface px-3 py-2 hairline">
              <StatusDot status={values.status} size={9} />
              <span className="min-w-0 flex-1 truncate text-legacy-0.88">{row.summary}</span>
              <span className="num text-legacy-0.72 text-faint" dir="ltr">
                {row.key}
              </span>
            </div>
          ))}
        </Group>
      )}

      <div className="flex items-center justify-between gap-2 pt-1">
        <Button variant="ghost" onClick={onBack}>
          {t("anotherFile")}
        </Button>
        <Button variant="solid" onClick={() => void commit()} disabled={saving}>
          <Check size={15} strokeWidth={2} /> {t("apply")}
        </Button>
      </div>
    </div>
  );
}

function Value({ c, side, members, struck }: { c: FieldChange; side: "from" | "to"; members: Member[]; struck: boolean }) {
  const statusLabel = useTranslations("labels.taskStatus");
  const t = useTranslations("jira");
  const v = c[side];
  let text: string;
  if (c.field === "status") text = statusLabel(v as TaskStatus);
  else if (c.field === "assigneeId") text = v ? firstName(members.find((m) => m.id === v)?.name ?? "") : t("unassigned");
  else if (v === null || v === "") text = "—";
  else text = String(v);
  return (
    <span className={cx("inline-flex max-w-[14rem] items-center gap-1.5 truncate", struck ? "text-faint line-through" : "font-medium")}>
      {c.field === "status" && <StatusDot status={v as TaskStatus} size={8} />}
      {text}
    </span>
  );
}

function MappingQuestions({
  plan,
  project,
  members,
  onAnswer,
  onBack,
}: {
  plan: ImportPlan;
  project: Project;
  members: Member[];
  onAnswer: (statuses: Record<string, TaskStatus>, people: Record<string, string | null>) => void;
  onBack: () => void;
}) {
  const statusLabel = useTranslations("labels.taskStatus");
  const t = useTranslations("jira");
  const [st, setSt] = useState<Record<string, TaskStatus>>({});
  const [ppl, setPpl] = useState<Record<string, string | null>>({});
  const team = members.filter((m) => project.memberIds.includes(m.id));
  const done = plan.unmappedStatuses.every((s) => s in st) && plan.unmappedPeople.every((p) => p in ppl);
  const chip = (on: boolean) => cx("flex items-center gap-1.5 rounded-10 px-3 py-1.5 text-legacy-0.82 transition", on ? "bg-text text-bg" : "bg-surface-2 text-muted hover:text-text");

  return (
    <div className="space-y-5">
      <p className="text-legacy-0.9 text-muted">{t("mappingHelp", {n: plan.unmappedStatuses.length + plan.unmappedPeople.length})}</p>
      {plan.unmappedStatuses.map((s) => (
        <div key={s}>
          <div className="mb-2 text-legacy-0.95">
            {t.rich("mapStatus", {name:s, strong: chunks => <bdi className="font-medium">{chunks}</bdi>})}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {STATUS_ORDER.map((x) => (
              <button key={x} onClick={() => setSt((m) => ({ ...m, [s]: x }))} className={chip(st[s] === x)}>
                <StatusDot status={x} size={8} /> {statusLabel(x)}
              </button>
            ))}
          </div>
        </div>
      ))}
      {plan.unmappedPeople.map((p) => (
        <div key={p}>
          <div className="mb-2 text-legacy-0.95">
            {t.rich("mapPerson", {name:p, strong: chunks => <bdi className="font-medium">{chunks}</bdi>})}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {team.map((m) => (
              <button key={m.id} onClick={() => setPpl((x) => ({ ...x, [p]: m.id }))} className={chip(ppl[p] === m.id)}>
                <Avatar member={m} size={18} /> {firstName(m.name)}
              </button>
            ))}
            <button onClick={() => setPpl((x) => ({ ...x, [p]: null }))} className={chip(p in ppl && ppl[p] === null)}>
              {t("unassigned")}
            </button>
          </div>
        </div>
      ))}
      <div className="flex items-center justify-between gap-2 pt-1">
        <Button variant="ghost" onClick={onBack}>
          {t("anotherFile")}
        </Button>
        <Button variant="solid" disabled={!done} onClick={() => onAnswer(st, ppl)}>
          {t("continue")}
        </Button>
      </div>
    </div>
  );
}

function Count({ n, label, tone }: { n: number; label: string; tone?: "blue" | "yellow" }) {
  return (
    <div className={cx("rounded-20 p-4", tone === "blue" ? "bg-blue text-white" : tone === "yellow" ? "bg-yellow-fill text-charcoal" : "bg-surface hairline")}>
      <div className="num text-legacy-2.6 leading-none font-light">{n}</div>
      <div className="mt-1 text-legacy-0.85 opacity-80">{label}</div>
    </div>
  );
}

function Group({ title, open: initial = false, children }: { title: string; open?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(initial);
  return (
    <div>
      <button onClick={() => setOpen((o) => !o)} className="mb-2 flex items-center gap-1.5 text-legacy-0.85 font-medium text-muted hover:text-text">
        <ChevronDown size={15} className={cx("transition", !open && "rtl:rotate-90 ltr:-rotate-90")} /> {title}
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="space-y-2 overflow-hidden">
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Notice({ title, text, onBack, ok }: { title: string; text: string; onBack: () => void; ok?: boolean }) {
  const t = useTranslations("jira");
  return (
    <div className="flex flex-col items-center gap-2 rounded-22 border border-dashed border-line-strong px-6 py-12 text-center">
      {ok ? <Check size={28} strokeWidth={1.6} className="text-green" /> : <FileUp size={28} strokeWidth={1.4} className="text-muted" />}
      <div className="display text-legacy-1.35">{title}</div>
      <p className="max-w-sm text-14 leading-7 text-muted">{text}</p>
      <Button variant="ghost" className="mt-2" onClick={onBack}>
        {t("back")}
      </Button>
    </div>
  );
}
