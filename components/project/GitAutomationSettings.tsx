"use client";
import { useEffect, useState, type ReactNode } from "react";
import { useUI } from "@/lib/ui";
import { useTranslations } from "next-intl";
import { ChevronDown } from "lucide-react";
import { Button, cx, Select, Skeleton } from "@/components/ui";
import { STATUS_ORDER } from "@/lib/labels";
import { AUTOMATION_EVENTS, DEFAULT_AUTOMATION, type AutomationEvent, type GitAutomation } from "@/lib/integrations/core/automation";
import type { TaskStatus } from "@/lib/types";

type State = GitAutomation & { legacy?: boolean };

export function useGitAutomationDraft(projectId?: string) {
  const [value, setValue] = useState<State | null>(null);
  const [saved, setSaved] = useState<State | null>(null);
  const [message, setMessage] = useState<"loadError" | "forbidden" | "invalid" | "saveError" | null>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!projectId) return;
    const controller = new AbortController();
    const load = async (id: string) => {
      try {
        const response = await fetch(`/api/integrations/automation?projectId=${encodeURIComponent(id)}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        const { automation } = await response.json();
        if (controller.signal.aborted) return;
        setValue(automation);
        setSaved(automation);
      } catch {
        if (!controller.signal.aborted) setMessage("loadError");
      }
    };
    void load(projectId);
    return () => controller.abort();
  }, [projectId, revision]);

  const dirty = value !== null && JSON.stringify(value) !== JSON.stringify(saved);
  const save = async () => {
    if (!projectId || !value || !dirty) return true;
    setMessage(null);
    try {
      const response = await fetch("/api/integrations/automation", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId, automation: value }),
      });
      const data = await response.json();
      if (!response.ok) {
        setMessage(data.error === "forbidden" ? "forbidden" : data.error === "invalid-automation" ? "invalid" : "saveError");
        return false;
      }
      setValue(data.automation);
      setSaved(data.automation);
      return true;
    } catch {
      setMessage("saveError");
      return false;
    }
  };

  const retry = () => { setMessage(null); setRevision((current) => current + 1); };
  return { value, setValue, message, dirty, save, retry };
}

export function GitAutomationSettings({ draft }: { draft: ReturnType<typeof useGitAutomationDraft> }) {
  const statusLabel = useTranslations("labels.taskStatus");
  const t = useTranslations("gitAutomation");
  const tc = useTranslations("confirm");
  const { value, setValue, message, retry } = draft;
  if (!value) return message ? (
    <div className="flex flex-wrap items-center gap-2">
      <p role="alert" className="text-13 text-red">{t(message)}</p>
      <Button type="button" variant="ghost" onClick={retry}>{t("retryLoad")}</Button>
    </div>
  ) : (
    <div role="progressbar" aria-label={t("loading")} className="space-y-3">
      <Skeleton className="h-5 w-32" />
      {[0, 1, 2].map((row) => (
        <div key={row} className="flex min-h-10 items-center justify-between gap-3">
          <Skeleton className="h-3.5 w-28" /><Skeleton className="h-9 w-32" />
        </div>
      ))}
    </div>
  );

  const patch = (next: Partial<GitAutomation>) => setValue({ ...value, ...next });
  const setEvent = (key: AutomationEvent, status: TaskStatus | "none") => setValue({
    ...value, events: { ...value.events, [key]: status === "none" ? { ...value.events[key], enabled: false } : { enabled: true, status } },
  });
  const { legacy, ...current } = value;
  const atDefaults = JSON.stringify(current) === JSON.stringify(DEFAULT_AUTOMATION);
  return <section aria-label={t("title")} className="space-y-3">
    <div>
      <span className="eyebrow text-muted">{t("heading")}</span>
      <p className="mt-0.5 text-13 leading-6 text-muted">{t("description")}</p>
    </div>
    {message && <p role="alert" className="text-13 text-red">{t(message)}</p>}
    {legacy && <div role="note" className="space-y-2.5 rounded-14 bg-surface-2/60 p-3.5 hairline">
      <p className="text-13 leading-6">{t.rich("legacy", { example: (chunks) => <span dir="ltr" className="num">{chunks}</span> })}</p>
      <Button type="button" variant="soft" className="!h-8" onClick={() => useUI.getState().ask({ title: tc("applyRulesTitle"), body: t("applyConfirm"), confirmLabel: t("applyNew"), onConfirm: () => setValue(DEFAULT_AUTOMATION) })}>{t("applyNew")}</Button>
    </div>}
    <ul className="divide-y-[0.5px] divide-line rounded-14 bg-surface-2/60 px-3.5 hairline">
      {AUTOMATION_EVENTS.map(key => <li key={key} className="flex items-center justify-between gap-3 py-2">
        <span className="min-w-0 flex-1 text-13">{t(`events.${key}`)}</span>
        <Select aria-label={t(`events.${key}`)} wrapClassName="w-36 shrink-0" className="!h-8 !py-0 !text-13" value={value.events[key].enabled ? value.events[key].status : "none"} onChange={e => setEvent(key, e.target.value as TaskStatus | "none")}>
          <option value="none">{t("noChange")}</option>
          {STATUS_ORDER.map(s => <option key={s} value={s}>{statusLabel(s)}</option>)}
        </Select>
      </li>)}
    </ul>
    <details className="group rounded-14 bg-surface-2/60 hairline">
      <summary className="flex cursor-pointer list-none items-center justify-between px-3.5 py-2.5 text-13 font-medium">
        {t("advanced")} <ChevronDown size={15} strokeWidth={1.8} className="text-faint transition group-open:rotate-180" />
      </summary>
      <div className="space-y-4 border-t-[0.5px] border-line px-3.5 py-3.5">
        <Rule label={t("completion")} hint={t("completionHint")}>
          <Select aria-label={t("completion")} value={value.completion} onChange={e => patch({ completion: e.target.value as GitAutomation["completion"] })}>
            <option value="closing_keywords">{t("closingKeywords")}</option>
            <option value="branch_title">{t("branchTitle")}</option>
            <option value="any_reference">{t("anyReference")}</option>
          </Select>
        </Rule>
        <Rule label={t("multiple")} hint={t("multipleHint")}>
          <Select aria-label={t("multiple")} value={value.multiple} onChange={e => patch({ multiple: e.target.value as GitAutomation["multiple"] })}>
            <option value="all_required">{t("allRequired")}</option>
            <option value="first">{t("first")}</option>
          </Select>
        </Rule>
        <Rule label={t("manual")} hint={t("manualHint")}>
          <Select aria-label={t("manual")} value={value.manual} onChange={e => patch({ manual: e.target.value as GitAutomation["manual"] })}>
            <option value="respect">{t("respect")}</option>
            <option value="override">{t("override")}</option>
          </Select>
        </Rule>
        <div className="space-y-2 text-13">
          <span className="block text-12 font-medium">{t("protection")}</span>
          <Check label={t("protectDone")} on={value.protectDone} onChange={on => patch({ protectDone: on })} />
          <Check label={t("protectBlocked")} on={value.protectBlocked} onChange={on => patch({ protectBlocked: on })} />
        </div>
      </div>
    </details>
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" variant="ghost" disabled={atDefaults} onClick={() => setValue(DEFAULT_AUTOMATION)}>{t("restore")}</Button>
    </div>
  </section>;
}

function Rule({ label, hint, children }: { label: string; hint: string; children: ReactNode }) {
  return <div>
    <div className="mb-1 text-12 font-medium">{label}</div>
    {children}
    <p className="mt-1 text-12 leading-5 text-muted">{hint}</p>
  </div>;
}
function Check({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return <label className={cx("flex cursor-pointer items-center gap-2.5")}>
    <input type="checkbox" checked={on} onChange={e => onChange(e.target.checked)} className="h-4 w-4 accent-[var(--blue)]" />{label}
  </label>;
}
