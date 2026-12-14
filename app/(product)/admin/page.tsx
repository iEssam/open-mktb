"use client";

import { AnimatePresence, motion } from "motion/react";
import { Building2, Check, Copy, ShieldAlert, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { AccountsList, type Account } from "@/components/admin/AccountsList";
import { Button, Card, cx, inputCls } from "@/components/ui";
import { LoadingRows } from "@/components/ui/LoadingFeedback";
import { supabaseBrowser } from "@/lib/supabase/client";

const ERRORS = {
  "invalid-email": "invalidEmail", forbidden: "forbidden", "not-configured": "notConfigured", "cannot-deactivate-self": "cannotDeactivateSelf",
  "not-found": "notFound", "cannot-approve-self": "cannotApproveSelf", "no-encryption-account": "noEncryptionAccount", network: "networkError",
} as const;

async function call<T = Record<string, unknown>>(url: string, init: RequestInit & { json?: unknown } = {}): Promise<{ ok: true; data: T } | { ok: false; message: string }> {
  try {
    const res = await fetch(url, { ...init, cache: "no-store", headers: { "Content-Type": "application/json" }, body: init.json ? JSON.stringify(init.json) : undefined });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, message: typeof data?.error === "string" ? data.error : "unknown" };
    return { ok: true, data };
  } catch {
    return { ok: false, message: "network" };
  }
}

type LinkInfo = { email: string; link: string };


export default function AdminPeople() {
  const t = useTranslations("admin");
  const locale = useLocale();
  const [meId, setMeId] = useState<string | null>(null);
  const [people, setPeople] = useState<Account[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<LinkInfo | null>(null);
  const [notice, setNotice] = useState<{ email: string; expiresAt: string } | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const { data: u } = await supabaseBrowser().auth.getUser();
      if (signal?.aborted) return;
      setMeId(u.user?.id ?? null);
      const r = await call<{ people: Account[] }>("/api/admin/people", { signal });
      if (signal?.aborted) return;
      if (!r.ok) return setError(r.message);
      setPeople(r.data.people ?? []);
    } catch {
      if (!signal?.aborted) setError("network");
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const recovery = async (p: Account) => {
    setBusy(`recover:${p.id}`);
    setError(null);
    const r = await call<{ link: string }>("/api/admin/recovery", { method: "POST", json: { userId: p.id } });
    setBusy(null);
    if (!r.ok) return setError(r.message);
    setLink({ email: p.email, link: r.data.link });
  };

  const approveReset = async (p: Account) => {
    setBusy(`reset:${p.id}`);
    setError(null);
    setNotice(null);
    const r = await call<{ expiresAt: string }>("/api/admin/identity-reset", { method: "POST", json: { userId: p.id } });
    setBusy(null);
    if (!r.ok) return setError(r.message);
    setNotice({ email: p.email, expiresAt: r.data.expiresAt });
  };

  const act = async (p: Account, action: "deactivate" | "reactivate") => {
    setBusy(`${action}:${p.id}`);
    setError(null);
    const r = await call(`/api/admin/people/${p.id}`, { method: "PATCH", json: { action } });
    if (r.ok) await load();
    else setError(r.message);
    setBusy(null);
  };

  return (
    <div className="space-y-8">
      <div>
        <div className="eyebrow text-muted">{t("platformAdmin")}</div>
        <h1 className="display text-36">{t("accounts")}</h1>
        <p className="mt-1 max-w-xl text-15 leading-7 text-muted">{t("description")}</p>
        <Link href="/workspaces" className="mt-2 inline-flex items-center gap-1.5 text-13 text-muted transition hover:text-text">
          <Building2 size={14} strokeWidth={1.75} /> {t("workspaceLink")}
        </Link>
      </div>

      {(error || notice || link) && (
        <Card>
          {error && (
            <div role="alert" className="rounded-12 px-3.5 py-2.5 text-13 font-medium" style={{ background: "color-mix(in oklab, var(--red) 12%, transparent)", color: "var(--red)" }}>
              {t(Object.hasOwn(ERRORS, error) ? ERRORS[error as keyof typeof ERRORS] : "genericError")}
              {!people && <Button type="button" variant="ghost" className="ms-2" onClick={() => { setError(null); void load(); }}>{t("retryAccounts")}</Button>}
            </div>
          )}
          {notice && (
            <div role="status" className="mt-3 rounded-12 px-3.5 py-2.5 text-13 font-medium first:mt-0" style={{ background: "color-mix(in oklab, var(--blue) 12%, transparent)", color: "var(--blue)" }}>
              {t("resetApproved", { email: notice.email, date: new Date(notice.expiresAt).toLocaleString(`${locale}-u-nu-latn`) })}
            </div>
          )}
          <AnimatePresence>{link && <LinkPanel info={link} onClose={() => setLink(null)} />}</AnimatePresence>
        </Card>
      )}

      <section aria-label={t("allAccounts")}>
        <div className="mb-3 flex items-baseline justify-between">
          <h2 className="display text-22">{t("allAccounts")}</h2>
          {people && <span className="num text-13 text-faint">{people.length}</span>}
        </div>
        {people && <AccountsList people={people} meId={meId} busy={busy} onAction={(p, action) => (action === "recover" ? void recovery(p) : action === "reset" ? void approveReset(p) : void act(p, action))} />}
        {!people && !error && (
          <Card className="!p-1.5"><LoadingRows label={t("loadingAccounts")} /></Card>
        )}
      </section>
    </div>
  );
}

function LinkPanel({ info, onClose }: { info: LinkInfo; onClose: () => void }) {
  const t = useTranslations("admin");
  const [copied, setCopied] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(info.link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      input.current?.select();
    }
  };
  useEffect(() => {
    void copy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} className="mt-4 rounded-16 p-4" style={{ background: "color-mix(in oklab, var(--yellow) 12%, var(--surface))", boxShadow: "inset 0 0 0 0.5px color-mix(in oklab, var(--yellow) 40%, transparent)" }}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-15 font-medium">{t("recoveryLink")}</div>
          <div className="text-13 text-muted" dir="ltr" style={{ textAlign: "start" }}>
            {info.email}
          </div>
        </div>
        <button onClick={onClose} aria-label={t("close")} className="rounded-full p-1.5 text-muted hover:bg-black/10">
          <X size={16} />
        </button>
      </div>
      <div className="mt-3 flex gap-2">
        <input ref={input} readOnly dir="ltr" value={info.link} onFocus={(e) => e.currentTarget.select()} className={cx(inputCls, "min-w-0 flex-1 !text-12")} />
        <Button variant="solid" onClick={copy} className="shrink-0">
          {copied ? <Check size={15} strokeWidth={2.4} /> : <Copy size={15} strokeWidth={1.9} />} {copied ? t("copied") : t("copy")}
        </Button>
      </div>
      <div className="mt-3 flex items-start gap-2 text-12 leading-6 text-muted">
        <ShieldAlert size={14} className="mt-1 shrink-0" />
        <span>{t("linkWarning")}</span>
      </div>
    </motion.div>
  );
}
