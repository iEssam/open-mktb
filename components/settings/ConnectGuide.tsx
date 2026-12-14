"use client";

import { Check, ChevronDown, Copy } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState, type ReactNode } from "react";
import { cx, Segmented } from "@/components/ui";
import { SITE_URL } from "@/lib/site";
import { AppMark } from "./AppMark";

const ENDPOINT = `${SITE_URL}/api/mcp`;
const CLIENTS = ["claude", "chatgpt", "other"] as const;
type Client = (typeof CLIENTS)[number];
const STEPS = {
  claude: ["steps.claude.1", "steps.claude.2", "steps.claude.3", "steps.claude.4"],
  chatgpt: ["steps.chatgpt.1", "steps.chatgpt.2", "steps.chatgpt.3", "steps.chatgpt.4"],
  other: ["steps.other.1", "steps.other.2", "steps.other.3"],
} as const;
const NOTES = { claude: "steps.claude.note", chatgpt: "steps.chatgpt.note", other: "steps.other.note" } as const;

export function ConnectGuide({ collapsible }: { collapsible: boolean }) {
  const t = useTranslations("mcp");
  const [open, setOpen] = useState(!collapsible);
  const [client, setClient] = useState<Client>("claude");
  const panelId = useId();
  const b = (chunks: ReactNode) => <b dir="auto" className="whitespace-nowrap font-semibold text-text">{chunks}</b>;
  const code = (chunks: ReactNode) => <code dir="ltr" className="rounded-6 bg-surface-2 px-1.5 py-0.5 text-legacy-0.78 text-text">{chunks}</code>;

  const body = (
    <div id={panelId} className="flex flex-col gap-4 px-3 pt-1 pb-3">
      {!collapsible && (
        <div>
          <div className="text-15 font-semibold">{t("connectTitle")}</div>
          <p className="mt-1 text-13 leading-6 text-muted">{t("connectLead")}</p>
        </div>
      )}

      <div>
        <div className="mb-1.5 text-12 font-medium text-muted">{t("serverUrl")}</div>
        <CopyField value={ENDPOINT} copy={t("copy")} copied={t("copied")} />
      </div>

      <Segmented kind="tabs" variant="apps" label={t("chooseApp")} value={client} onChange={setClient}
        options={CLIENTS.map((c) => ({ value: c, label: <><AppMark brand={c} size={22} /><span className="truncate">{t(`client.${c}`)}</span></> }))} />

      <ol role="tabpanel" className="flex flex-col gap-2.5">
        {STEPS[client].map((key, i) => (
          <li key={key} className="flex gap-3 text-legacy-0.8438 leading-6 text-muted">
            <span className="num mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-surface-2 text-11 font-semibold text-text">{i + 1}</span>
            <span className="min-w-0">{t.rich(key, { b, code })}</span>
          </li>
        ))}
      </ol>
      <p className="rounded-10 bg-surface-2 px-3 py-2 text-12 leading-5 text-muted">{t(NOTES[client])}</p>
    </div>
  );

  if (!collapsible) return body;
  return (
    <div className="border-t border-line pt-1">
      <button type="button" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((o) => !o)} className="flex w-full items-center justify-between gap-3 rounded-10 px-3 py-2.5 text-start text-14 font-medium hover:bg-surface-2/60">
        {t("connectAnother")}
        <ChevronDown size={16} className={cx("shrink-0 text-muted transition-transform", open && "rotate-180")} />
      </button>
      {open && body}
    </div>
  );
}

function CopyField({ value, copy, copied }: { value: string; copy: string; copied: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="flex items-center gap-2 rounded-12 bg-surface-2 p-1 ps-3">
      <code dir="ltr" className="num min-w-0 flex-1 text-start text-13 leading-5">
        {(() => { const u = new URL(value); return <>{u.origin}<wbr />{u.pathname}</>; })()}
      </code>
      <button
        type="button"
        onClick={() => {
          navigator.clipboard?.writeText(value).catch(() => {});
          setDone(true);
          setTimeout(() => setDone(false), 1800);
        }}
        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-legacy-9 bg-surface px-3 text-13 font-medium shadow-card hairline transition hover:bg-surface-3"
      >
        {done ? <Check size={14} className="text-green" strokeWidth={2.4} /> : <Copy size={14} />}
        {done ? copied : copy}
      </button>
      <span role="status" className="sr-only">{done ? copied : ""}</span>
    </div>
  );
}
