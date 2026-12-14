"use client";
import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { cx } from "@/components/ui";
import type { InvitationStatus } from "@/lib/crypto/inviteFlow";

const STEPS = ["stepInvitation", "stepVerification", "stepAddition", "stepOpening"] as const;
const reached = (status: InvitationStatus) => ({ invited: 0, accepted: 1, added: 2, joined: 4, declined: 0, cancelled: 0 })[status];

export function InviteSteps({ status }: { status: InvitationStatus }) {
  const t = useTranslations("invite");
  const done = reached(status);
  return (
    <ol className="flex items-center gap-1.5" aria-label={t("joinSteps")}>
      {STEPS.map((label, i) => (
        <li key={label} className="flex min-w-0 flex-1 items-center gap-1.5" aria-current={i === done ? "step" : undefined}>
          <span className={cx("grid size-4 shrink-0 place-items-center rounded-full text-9", i < done ? "bg-green text-white" : i === done ? "bg-blue text-white ring-4 ring-blue/20" : "bg-surface-3 text-faint")}>
            {i < done ? <Check size={10} strokeWidth={3} /> : i + 1}
          </span>
          <span className={cx("truncate text-11", i === done ? "font-medium text-text" : "text-faint")}>{t(label)}</span>
        </li>
      ))}
    </ol>
  );
}

export function CodeField({ label, code }: { label: string; code: string }) {
  const t = useTranslations("invite");
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-2 rounded-12 bg-surface-2 py-1.5 ps-3.5 pe-1.5">
      <input readOnly dir="ltr" aria-label={label} value={code || "…"} onFocus={(e) => e.currentTarget.select()} className="min-w-0 flex-1 bg-transparent text-start font-mono text-12 text-muted outline-none" />
      <button type="button" disabled={!code} onClick={() => void navigator.clipboard?.writeText(code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800); })}
        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-legacy-9 bg-surface px-3 text-13 font-medium hairline transition hover:brightness-110 disabled:opacity-40">
        {copied ? <Check size={14} className="text-green" /> : <Copy size={14} />} {t(copied ? "copied" : "copy")}
      </button>
    </div>
  );
}

export function TurnChip({ mine, text }: { mine: boolean; text: string }) {
  return (
    <span className={cx("inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-12 font-medium", mine ? "bg-blue/15 text-blue" : "bg-surface-2 text-muted")}>
      <span className={cx("size-1.5 rounded-full", mine ? "bg-blue" : "bg-faint")} /> {text}
    </span>
  );
}
