"use client";

import { AnimatePresence, motion } from "motion/react";
import { Check, Copy, EyeOff, Trash2, X } from "lucide-react";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { cx } from "@/components/ui";
import { repository } from "@/lib/data";
import { useSyncStatus } from "@/lib/data/supabase/status";
import { DELETABLE_HIDDEN, describeHidden, hiddenDeleteFailureCode, isHiddenKind, type HiddenDeleteFailure, type HiddenItem } from "@/lib/hiddenItems";
import { isSupervisorOf } from "@/lib/roles";
import { useMe } from "@/lib/store";
import { useUI } from "@/lib/ui";
import type { Project } from "@/lib/types";
import { useShallow } from "zustand/react/shallow";
import { projectName } from "@/lib/projectName";

export function HiddenItemsNotice({ project }: { project: Project }) {
  const locale = useLocale();
  const t = useTranslations("security.hidden");
  const counts = useTranslations("security.hidden.counts");
  const kinds = useTranslations("security.hidden.kind");
  const common = useTranslations("common");
  const deletionError = useTranslations("hiddenDeleteErrors");
  const describe = (items: readonly HiddenItem[]) => describeHidden(items, locale, (kind, n) => counts(kind, { n }));
  const kindLabel = (table: string) => isHiddenKind(table) ? kinds(table) : table;
  const { hidden, dismissed, dismiss } = useSyncStatus(useShallow((s) => ({ hidden: s.hidden, dismissed: s.dismissed, dismiss: s.dismiss })));
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<HiddenDeleteFailure[]>([]);
  const { ask, say } = useUI(useShallow((u) => ({ ask: u.ask, say: u.say })));
  const me = useMe();
  const mine = hidden.filter((h) => h.projectId === project.id);
  const show = mine.length > 0 && !dismissed.includes(project.id);
  const deletable = mine.filter((h) => DELETABLE_HIDDEN.has(h.table));
  const supervisor = !!me && isSupervisorOf(project, me.id);
  const canDelete = supervisor && deletable.length > 0 && !!repository.deleteHidden;
  const tied = mine.filter((h) => !DELETABLE_HIDDEN.has(h.table) && h.table !== "projects" && h.table !== "sprints" && h.table !== "meetings");

  const remove = () =>
    ask({
      title: t("deleteTitle"),
      body: t("deleteBody", { items: describe(deletable), cascade: deletable.some((h) => h.table === "tasks") ? t("deleteCascade") : "" }),
      confirmLabel: t("deleteConfirm"),
      danger: true,
      onConfirm: async () => {
        setBusy(true);
        setErrors([]);
        try {
          const { deleted, failed } = await repository.deleteHidden!(deletable);
          setErrors(failed);
          if (deleted.length) say(t("deleted", { n: deleted.length }));
          if (failed.length) setOpen(true);
        } catch (e) {
          setErrors(deletable.map((item) => ({ item, code: hiddenDeleteFailureCode(e) })));
          setOpen(true);
        } finally {
          setBusy(false);
        }
      },
    });

  const details = () =>
    [t("projectDetails", { name: projectName(project, common("lockedProject")), id: project.id }), ...mine.map((h) => `${kindLabel(h.table)}: ${h.id}`)].join("\n");

  return (
    <AnimatePresence initial={false}>
      {show && (
        <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
          <div role="status" className="mb-4 rounded-16 border-[0.5px] border-yellow/35 bg-yellow/[0.08] px-4 py-3">
            <div className="flex items-start gap-3">
              <EyeOff size={17} className="mt-0.5 shrink-0 text-yellow" />
              <div className="min-w-0 flex-1 text-13 leading-6">
                <p>
                  {t.rich("notice", { items: describe(mine), item: (chunks) => <b className="font-medium">{chunks}</b> })}
                  <span className="text-muted"> {t("reassuring")}</span>
                </p>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-12">
                  {canDelete && (
                    <button type="button" onClick={remove} disabled={busy} aria-busy={busy}
                      className="inline-flex h-7 items-center gap-1.5 rounded-8 bg-red/10 px-2.5 font-medium text-red transition hover:bg-red/20 disabled:opacity-60">
                      <Trash2 size={13} /> {busy ? t("deleting") : deletable.length === mine.length ? t("deleteAll") : t("deleteItems", { items: describe(deletable) })}
                    </button>
                  )}
                  <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="font-medium text-muted underline-offset-2 hover:text-text hover:underline">
                    {open ? t("hideDetails") : t("details")}
                  </button>
                  {!supervisor && deletable.length > 0 && <span className="text-faint">{t("supervisorOnly")}</span>}
                </div>
                {errors.length > 0 && (
                  <ul role="alert" className="mt-2 space-y-0.5 text-12 leading-5 text-red">
                    {[...new Set(errors.map((e) => e.code))].map((code) => <li key={code}>{deletionError(code)}</li>)}
                  </ul>
                )}
                <AnimatePresence initial={false}>
                  {open && (
                    <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
                      <p className="mt-2 text-12 leading-6 text-muted">
                        {t("explanation")}
                      </p>
                      {tied.length > 0 && (
                        <p className="mt-1 text-12 leading-6 text-muted">
                          {t("tied", { items: describe(tied) })}
                        </p>
                      )}
                      <ul className="mt-2 space-y-1">
                        {mine.map((h) => (
                          <li key={`${h.table}:${h.id}`} className="flex items-center gap-2 text-12">
                            <span className="rounded-full bg-surface-2 px-2 py-px text-muted">{kindLabel(h.table)}</span>
                            <code className="truncate font-mono text-faint" dir="ltr">{h.id}</code>
                          </li>
                        ))}
                      </ul>
                      <button
                        type="button"
                        onClick={() => void navigator.clipboard?.writeText(details()).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800); }).catch(() => {})}
                        className={cx("mt-2 inline-flex h-7 items-center gap-1.5 rounded-8 bg-surface-2 px-2.5 text-12 font-medium transition hover:bg-surface-3")}
                      >
                        {copied ? <Check size={13} className="text-green" /> : <Copy size={13} />} {copied ? t("copied") : t("copy")}
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
              <button type="button" onClick={() => dismiss(project.id)} aria-label={t("dismiss")} title={t("dismissTitle")} className="grid size-7 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-text">
                <X size={15} />
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
