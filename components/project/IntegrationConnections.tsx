"use client";
import { Check, ChevronDown, Copy, Plus, RotateCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Button, cx, IconButton, inputCls, Select } from "@/components/ui";
import { BrandBars } from "@/components/ui/BrandBars";
import { LoadingRows } from "@/components/ui/LoadingFeedback";
import type { AuthenticationMode, IntegrationConnection, IntegrationProvider } from "@/lib/integrations/core/types";
import { LOGO } from "@/lib/design/tokens";

const errorKeys = {
  "integration-key-not-configured": "keyMissing", "repository-already-connected": "alreadyConnected",
  "invalid-webhook-token": "invalidToken", "invalid-connection": "invalidConnection", "connection-changed": "connectionChanged",
} as const;
class ConnectionError extends Error {
  constructor(readonly code: string) { super(code); this.name = "ConnectionError"; }
}
function errorKey(error: unknown): (typeof errorKeys)[keyof typeof errorKeys] | "generic" {
  return error instanceof ConnectionError && Object.hasOwn(errorKeys, error.code) ? errorKeys[error.code as keyof typeof errorKeys] : "generic";
}
type MessageKey = "copyFailed" | `errors.${ReturnType<typeof errorKey>}`;
const PROVIDER_LABEL: Record<IntegrationProvider, string> = { gitlab: "GitLab", github: "GitHub" };

function ProviderMark({ provider }: { provider: IntegrationProvider }) {
  return (
    <span role="img" aria-label={PROVIDER_LABEL[provider]} className="grid size-8 shrink-0 place-items-center rounded-10 bg-surface-3 text-text">
      {provider === "github" ? (
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 16 16" fill="currentColor">
          <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.65 7.65 0 0 1 2-.27c.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
        </svg>
      ) : (
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24">
          <path fill={LOGO.gitlabRed} d="m12 22.2 4.42-13.6H7.58L12 22.2ZM7.58 8.6 5.37 1.8a.45.45 0 0 0-.86 0L2.3 8.6h5.28Zm14.12 0-2.21-6.8a.45.45 0 0 0-.86 0l-2.21 6.8h5.28Z" />
          <path fill={LOGO.gitlabOrange} d="m12 22.2-9.7-13.6h5.28L12 22.2Zm0 0 9.7-13.6h-5.28L12 22.2Z" />
          <path fill={LOGO.gitlabYellow} d="m2.3 8.6-2.14 6.6a.9.9 0 0 0 .33 1L12 22.2 2.3 8.6Zm19.4 0 2.14 6.6a.9.9 0 0 1-.33 1L12 22.2l9.7-13.6Z" />
        </svg>
      )}
    </span>
  );
}

async function request(path: string, method = "GET", body?: unknown) {
  const response = await fetch(`/api/integrations${path}`, { method, cache: "no-store", headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await response.json();
  if (!response.ok) throw new ConnectionError(typeof data.error === "string" ? data.error : "unknown");
  return data;
}
const status = (c: IntegrationConnection) =>
  !c.enabled ? { key: "disabled" as const, color: "var(--faint)" }
  : !c.configured ? { key: "awaitingAuth" as const, color: "var(--yellow)" }
  : c.last_received_at ? { key: "receiving" as const, color: "var(--green)" }
  : { key: "awaitingEvent" as const, color: "var(--yellow)" };

export function IntegrationConnections({ projectId }: { projectId: string }) {
  const t = useTranslations("integrations");
  const locale = useLocale();
  const [connections, setConnections] = useState<IntegrationConnection[]>([]);
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<MessageKey | null>(null);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(async () => {
    setLoading(true); setMessage(null);
    try {
      const data = await request(`?projectId=${encodeURIComponent(projectId)}`);
      setConnections(data.connections); setReady(data.configured);
    } catch (error) { setMessage(`errors.${errorKey(error)}`); }
    finally { setLoading(false); }
  }, [projectId]);
  useEffect(() => { void load(); }, [load]);
  return <section aria-label={t("repositories")} className="space-y-2.5">
    <div className="flex items-center justify-between">
      <span className="eyebrow text-muted">{t("repositories")}</span>
      <IconButton type="button" aria-label={t(loading ? "loadingRepositories" : "refresh")} disabled={loading} onClick={() => void load()} className="!h-8 !w-8">
        {loading ? <BrandBars loading height={14} width={2} gap={2} /> : <RotateCw size={15} strokeWidth={1.8} aria-hidden />}
      </IconButton>
    </div>
    {loading && connections.length === 0 && <LoadingRows label={t("loadingRepositories")} count={2} />}
    {message && <p role="alert" className="text-13 text-red">{t(message)}</p>}
    {!loading && !ready && !message && <p role="status" className="rounded-12 bg-surface-2 px-3.5 py-2.5 text-13 leading-6 text-muted">{t("serverKeyRequired")}</p>}
    {!loading && connections.length === 0 && !adding && !message && ready && <p className="text-13 leading-6 text-muted">{t("empty")}</p>}
    {connections.map(connection => {
      const s = status(connection), expanded = open === connection.id;
      return <div key={`${connection.id}:${connection.credential_version}`} className="overflow-hidden rounded-14 bg-surface-2/60 hairline">
        <button type="button" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : connection.id)} className="flex w-full items-center gap-3 px-3.5 py-3 text-start transition hover:bg-surface-2">
          <ProviderMark provider={connection.provider} />
          <span className="min-w-0 flex-1">
            <span dir="ltr" className="block truncate text-start text-14 font-medium">{connection.repository_path}</span>
            <span className="flex items-center gap-1.5 text-12 text-muted"><span className="h-1.5 w-1.5 rounded-full" style={{ background: s.color }} />{t(`status.${s.key}`)}{connection.last_received_at && <> · {new Date(connection.last_received_at).toLocaleString(`${locale}-u-nu-latn`, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</>}</span>
          </span>
          <ChevronDown size={16} strokeWidth={1.8} className={cx("shrink-0 text-faint transition", expanded && "rotate-180")} />
        </button>
        {expanded && <div className="border-t-[0.5px] border-line p-3.5"><ConnectionEditor projectId={projectId} connection={connection} disabled={!ready} onSaved={() => void load()} /></div>}
      </div>;
    })}
    {adding
      ? <div className="rounded-14 bg-surface-2/60 p-3.5 hairline"><ConnectionEditor projectId={projectId} onSaved={() => { setAdding(false); void load(); }} onCancel={() => setAdding(false)} /></div>
      : !loading && ready && <Button type="button" variant="ghost" className="!h-9 w-full justify-start" onClick={() => setAdding(true)}><Plus size={16} strokeWidth={1.8} /> {t("connect")}</Button>}
    <p className="text-12 leading-6 text-faint">{t("dataNotice")}</p>
  </section>;
}

function ConnectionEditor({ projectId, connection, disabled, onSaved, onCancel }: { projectId: string; connection?: IntegrationConnection; disabled?: boolean; onSaved: () => void; onCancel?: () => void }) {
  const t = useTranslations("integrations");
  const [provider, setProvider] = useState<IntegrationProvider>(connection?.provider ?? "gitlab");
  const github = provider === "github";
  const [repositoryUrl, setRepositoryUrl] = useState("");
  const [repositoryId, setRepositoryId] = useState("");
  const [mode, setMode] = useState<AuthenticationMode>(connection?.auth_mode ?? "signing");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<MessageKey | null>(null);
  const [copied, setCopied] = useState(false);
  const webhook = connection && typeof window !== "undefined" ? `${window.location.origin}/api/webhooks/${connection.provider}/${connection.id}` : "";
  async function save(enabled = true) {
    setBusy(true); setMessage(null);
    try {
      await request(connection ? `/${connection.id}` : "", connection ? "PATCH" : "POST", {
        projectId, provider, repositoryUrl, repositoryId, authMode: github ? "signing" : mode, token,
        enabled, expectedVersion: connection?.credential_version,
      });
      setToken(""); onSaved();
    } catch (error) { setMessage(`errors.${errorKey(error)}`); }
    finally { setBusy(false); }
  }
  const label = "mb-1 block text-12 font-medium";
  const needsToken = !!connection && !github && mode !== connection.auth_mode && !token;
  return <div className="space-y-3.5">
    {connection ? <>
      <div>
        <label htmlFor={`hook-${connection.id}`} className={label}>{t("webhookUrl")}</label>
        <div className="flex gap-1.5">
          <input id={`hook-${connection.id}`} readOnly dir="ltr" value={webhook} className={cx(inputCls, "min-w-0 flex-1 text-start !text-12")} onFocus={e => e.currentTarget.select()} />
          <IconButton type="button" aria-label={t("copyUrl")} className="!h-auto w-10 bg-surface hairline" onClick={async () => {
            try { await navigator.clipboard.writeText(webhook); setCopied(true); setTimeout(() => setCopied(false), 1800); }
            catch { setMessage("copyFailed"); }
          }}>{copied ? <Check size={16} strokeWidth={2} className="text-green" /> : <Copy size={16} strokeWidth={1.75} />}</IconButton>
        </div>
      </div>
      <details className="group rounded-12 bg-surface/60 px-3 py-2 hairline">
        <summary className="cursor-pointer list-none text-13 font-medium text-muted transition group-open:text-text">{t("setup", { provider: PROVIDER_LABEL[connection.provider] })}</summary>
        <ol className="mt-2 list-inside list-decimal space-y-1 text-12 leading-6 text-muted">
          {connection.provider === "github" ? <>
            <li>{t("githubStep1")}</li>
            <li>{t("githubStep2")}</li>
            <li>{t("githubStep3")}</li>
          </> : <>
            <li>{t("gitlabStep1")}</li>
            <li>{mode === "signing" ? t("gitlabSigning") : t("gitlabSecret")}</li>
            <li>{t("gitlabStep3")}</li>
          </>}
          <li>{t("testEvent")}</li>
        </ol>
      </details>
    </> : <>
      <div>
        <label htmlFor="provider" className={label}>{t("provider")}</label>
        <Select id="provider" value={provider} onChange={e => setProvider(e.target.value as IntegrationProvider)}><option value="gitlab">GitLab</option><option value="github">GitHub</option></Select>
      </div>
      <div>
        <label htmlFor="repo-url" className={label}>{t("repositoryUrl")}</label>
        <input id="repo-url" dir="ltr" value={repositoryUrl} onChange={e => setRepositoryUrl(e.target.value)} placeholder={github ? "https://github.com/owner/repository" : "https://gitlab.com/group/repository"} className={cx(inputCls, "text-start")} />
      </div>
      <div>
        <label htmlFor="repo-id" className={label}>{t(github ? "repositoryId" : "projectId")}</label>
        <input id="repo-id" dir="ltr" inputMode="numeric" value={repositoryId} onChange={e => setRepositoryId(e.target.value)} placeholder="123456" className={cx(inputCls, "text-start")} />
        {github && <span className="mt-1 block text-12 text-muted">{t("githubIdHint")}</span>}
      </div>
      <p className="text-12 text-muted">{t("afterCreation")}</p>
    </>}
    {!github && <div>
      <label htmlFor={`mode-${connection?.id ?? "new"}`} className={label}>{t("authentication")}</label>
      <Select id={`mode-${connection?.id ?? "new"}`} value={mode} onChange={e => setMode(e.target.value as AuthenticationMode)}>
        <option value="signing">{t("signingMode")}</option><option value="secret">{t("secretMode")}</option>
      </Select>
    </div>}
    {connection && <div>
      <label htmlFor={`token-${connection.id}`} className={label}>{t(github ? "webhookSecret" : mode === "signing" ? "signingToken" : "secretToken")}</label>
      <input id={`token-${connection.id}`} type="password" dir="ltr" autoComplete="new-password" value={token} onChange={e => setToken(e.target.value)} placeholder={connection.configured && connection.auth_mode === mode ? t("keepToken") : github || mode !== "signing" ? t("minimumToken") : "whsec_…"} className={cx(inputCls, "text-start")} />
    </div>}
    <div className="flex flex-wrap items-center gap-2 pt-1">
      <Button type="button" variant="solid" disabled={busy || disabled || (!connection && (!repositoryUrl || !repositoryId)) || needsToken} onClick={() => void save()}>{busy ? t("saving") : connection ? t("saveAuth") : t("create")}</Button>
      {connection?.enabled && <Button type="button" variant="ghost" disabled={busy || disabled} onClick={() => void save(false)}>{t("disable")}</Button>}
      {onCancel && <Button type="button" variant="ghost" onClick={onCancel}>{t("cancel")}</Button>}
    </div>
    {message && <p role="status" className="text-13 leading-6 text-muted">{t(message)}</p>}
  </div>;
}
