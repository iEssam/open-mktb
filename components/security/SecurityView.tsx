"use client";

import { AlertTriangle, Check, ChevronLeft, Copy, FileKey2, Hourglass, KeyRound, Laptop, Lock, Plus, ShieldAlert, ShieldCheck, ShieldX, Smartphone, UserCheck, Wrench } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Button, Card, cx, Empty, inputCls, Pill, SectionTitle } from "@/components/ui";
import { type DeviceRow } from "@/lib/crypto/devices";
import { CryptoError, type CryptoErrorCode } from "@/lib/crypto/cryptoErrors";
import { setupDeviceAuthority as setupFirstDevice, registerAuthorityDevice as registerThisDevice, recoverDeviceAuthority, changeAuthorityDevice, acceptDeviceCheckpoint, upgradeDeviceAuthority, enrollmentStep, type EnrollmentStep } from "@/lib/crypto/authorityLifecycle";
import { applySetupCode, createSetupCode } from "@/lib/crypto/setupFlow";
import { decodeSetupCode, encodeSetupCode, SETUP_CODE_PREFIX, setupCheckCode, SetupCodeError, type SetupCodeErrorCode } from "@/lib/crypto/setupCode";
import { directoryFingerprint, authorityDeviceFingerprint } from "@/lib/crypto/deviceAuthority";
import { acceptMemberIdentity, recoverProjects, resetManagedEncryption, resetMyEncryption, revokeAndRotate } from "@/lib/crypto/lifecycle";
import { RECHECK_GRANTS } from "@/lib/data/supabase";
import { fingerprint, identityPublicKey } from "@/lib/crypto/identity";
import { browserDeviceStore } from "@/lib/crypto/keystore";
import { shareKeysWithDevice } from "@/lib/crypto/projectKeys";
import { keyring, policyCheckpoint, refreshKeys, rotateTrustedProject, supabaseGrantServer, useIdentityAlerts } from "@/lib/crypto/runtime";
import { contentHeadStore } from "@/lib/crypto/keystore";
import { projectLockReason } from "@/lib/crypto/setupFlow";
import { lockFromReason, securityStatus, type Attention, type LockedProject, type SecurityStatus } from "@/lib/crypto/securityStatus";
import { asRejectResult, deviceAction, DeviceRequestError, type RejectResult } from "@/lib/crypto/deviceRequests";
import { supabaseBrowser } from "@/lib/supabase/client";
import Link from "next/link";
import { supabaseKeyServer } from "@/lib/crypto/supabase-server";
import { cryptoCtx, useCrypto } from "@/lib/crypto/useCrypto";
import { DEMO_MODE } from "@/lib/mode";
import { ProjectPolicyTrust } from "./ProjectPolicyTrust";
import { BackupCard, RestoreFromVault } from "./RecoveryVault";
import { RecoverySetupFlow } from "./RecoverySetupFlow";
import { useStore } from "@/lib/store";
import { projectName } from "@/lib/projectName";
import { deviceLabel as labelForUserAgent, displayDeviceLabel } from "@/lib/crypto/deviceLabel";
import { codedError, reasonOf } from "@/lib/errors";

const deviceLabel = () => labelForUserAgent(navigator.userAgent);

export function SecurityView({ connectedApps }: { connectedApps?: ReactNode }) {
  const t = useTranslations("securityEnrollment");
  const cryptoError = useTranslations("cryptoErrors");
  const status = useCrypto((s) => s.status);
  const error = useCrypto((s) => s.error);
  const errorCode = useCrypto((s) => s.errorCode);
  const refresh = useCrypto((s) => s.refresh);
  const userId = useStore((s) => s.currentUserId);

  useEffect(() => {
    if (!DEMO_MODE) void refresh();
  }, [refresh, userId]);

  useEffect(() => {
    if (status !== "pending") return;
    const t = setInterval(() => void refresh(), 4000);
    return () => clearInterval(t);
  }, [status, refresh]);

  if (DEMO_MODE) return <Empty icon={ShieldAlert} title={t("demoTitle")} text={t("demoText")} />;

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6 pt-4" aria-busy={status === "loading"}>
      <SectionTitle eyebrow={t("security")} title={t("title")} />
      {error && <div role="alert" className="rounded-14 bg-red/10 px-4 py-3 text-sm text-red">{cryptoError(errorCode ?? "unexpected")}</div>}
      {(status === "loading" || status === "unsupported") && <StatusCard status={securityStatus({ ...NO_ATTENTION, device: status })} />}
      {status === "loading" && <div aria-hidden="true" className="space-y-6 motion-safe:animate-pulse">
        <div className="space-y-2 px-1"><div className="h-5 w-24 rounded bg-surface-2" /><div className="h-4 w-2/3 max-w-full rounded bg-surface-2" /></div>
        <Card className="space-y-6"><div className="h-12 rounded-10 bg-surface-2" /><div className="h-12 rounded-10 bg-surface-2" /><div className="h-12 rounded-10 bg-surface-2" /></Card>
      </div>}
      {status === "none" && <Setup />}
      {status === "needs-device" && <NewDevice />}
      {status === "pending" && <Pending />}
      {status === "revoked" && <Revoked />}
      {status === "ready" && <Devices connectedApps={connectedApps} />}
      {status !== "ready" && connectedApps}
    </div>
  );
}

type ActionMessageCode = "requestNotVisible" | "adminApprovalNeeded" | "verifyPolicyFirst" | "signOutError";
class SecurityActionError extends Error {
  constructor(readonly code: ActionMessageCode, readonly detail = "") { super(code); }
}
type ActionFailure =
  | { kind: "setup"; code: SetupCodeErrorCode }
  | { kind: "request" }
  | { kind: "crypto"; code: CryptoErrorCode }
  | { kind: "action"; code: ActionMessageCode; detail: string };

function useAction() {
  const setupError = useTranslations("setupErrors");
  const requestError = useTranslations("deviceRequestErrors");
  const cryptoError = useTranslations("cryptoErrors");
  const enrollment = useTranslations("securityEnrollment");
  const dashboard = useTranslations("securityDashboard");
  const management = useTranslations("deviceManagement");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ActionFailure | null>(null);
  const run = useCallback(async (fn: () => Promise<void>) => {
    setBusy(true);
    setFailure(null);
    try {
      await fn();
    } catch (e) {
      setFailure(e instanceof SetupCodeError ? { kind: "setup", code: e.code } : e instanceof DeviceRequestError ? { kind: "request" } : e instanceof CryptoError ? { kind: "crypto", code: e.code } : e instanceof SecurityActionError ? { kind: "action", code: e.code, detail: e.detail } : { kind: "crypto", code: "unexpected" });
    } finally {
      setBusy(false);
    }
  }, []);
  const err = !failure ? null : failure.kind === "setup" ? setupError(failure.code)
    : failure.kind === "request" ? requestError("unexpectedResponse")
    : failure.kind === "crypto" ? cryptoError(failure.code)
    : failure.code === "requestNotVisible" ? enrollment(failure.code, { detail: failure.detail })
    : failure.code === "adminApprovalNeeded" ? enrollment(failure.code)
    : failure.code === "verifyPolicyFirst" ? dashboard(failure.code)
    : management("signOutError");
  return { busy, err, run };
}

const Err = ({ text }: { text: string | null }) => (text ? <div role="alert" className="rounded-12 bg-red/10 px-3.5 py-2.5 text-13 text-red">{text}</div> : null);

const NO_ATTENTION = { requests: [], identityChanges: [], locked: [], legacyUpgrade: false };

const TONE: Record<SecurityStatus["tone"], { icon: LucideIcon; color: string }> = {
  ok: { icon: ShieldCheck, color: "var(--green)" },
  attention: { icon: ShieldAlert, color: "var(--yellow)" },
  progress: { icon: Hourglass, color: "var(--blue)" },
  blocked: { icon: ShieldX, color: "var(--red)" },
  neutral: { icon: KeyRound, color: "var(--muted)" },
};
const ITEM_TONE: Record<Attention["tone"], string> = { danger: "var(--red)", warning: "var(--yellow)", info: "var(--blue)" };

type ItemAction = { label: string; run: () => void | Promise<void> };

function StatusCard({ status, actions }: { status: SecurityStatus; actions?: (item: Attention) => ItemAction | null }) {
  const t = useTranslations("securitySummary");
  const tone = TONE[status.tone];
  const Icon = tone.icon;
  return (
    <Card className="space-y-4" aria-live="polite">
      <div className="flex items-start gap-3">
        <Icon size={26} strokeWidth={1.6} className="mt-0.5 shrink-0" style={{ color: tone.color }} />
        <div className="min-w-0 space-y-1">
          <h3 className="display text-19">{t(`device.${status.device}.title`)}</h3>
          <p className="text-sm leading-7 text-muted">{status.device === "ready" && status.items.length ? t("needsAttention", { n: status.items.length }) : t(`device.${status.device}.message`)}</p>
        </div>
      </div>
      {status.step && <Steps at={status.step.at} of={status.step.of} />}
      {status.items.length > 0 && (
        <ul className="space-y-2">
          {status.items.map((item) => <AttentionRow key={item.kind + item.ids.join()} item={item} action={actions?.(item) ?? null} />)}
        </ul>
      )}
    </Card>
  );
}

function AttentionRow({ item, action }: { item: Attention; action: ItemAction | null }) {
  const t = useTranslations("securitySummary");
  const [busy, setBusy] = useState(false);
  return (
    <li className="flex items-start gap-3 rounded-14 bg-surface-2 px-3.5 py-3">
      <span className="mt-2 size-2 shrink-0 rounded-full" style={{ background: ITEM_TONE[item.tone] }} aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-start">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="text-15 font-medium">{t(`items.${item.kind}.title`, { n: item.ids.length, name: item.name ?? "", label: item.label || t("deviceFallback") })}</div>
          <p className="text-13 leading-6 text-muted">{item.detail || t(`items.${item.kind}.text`)}</p>
        </div>
        {action && (
          <Button variant="ghost" className="shrink-0 self-start" disabled={busy} onClick={async () => { setBusy(true); try { await action.run(); } finally { setBusy(false); } }}>
            {action.label} <ChevronLeft size={15} className="ltr:rotate-180" />
          </Button>
        )}
      </div>
    </li>
  );
}

const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });

function TaskCard({ id, icon: Icon, title, when, open, onToggle, children }: { id: string; icon: LucideIcon; title: string; when: string; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <div id={id} className="scroll-mt-24 rounded-18 border border-line">
      <button type="button" className="flex w-full items-center gap-3 px-4 py-3.5 text-start" aria-expanded={open} onClick={onToggle}>
        <Icon size={20} strokeWidth={1.6} className="shrink-0 text-muted" />
        <span className="min-w-0 flex-1">
          <span className="block text-15 font-medium">{title}</span>
          <span className="block text-13 leading-6 text-muted">{when}</span>
        </span>
        <ChevronLeft size={16} className={cx("shrink-0 text-faint transition-transform", open ? "-rotate-90" : "ltr:rotate-180")} />
      </button>
      {open && <div className="space-y-3 border-t border-line px-4 py-4 text-sm leading-7 text-muted">{children}</div>}
    </div>
  );
}

const Numbered = ({ steps }: { steps: ReactNode[] }) => (
  <ol className="space-y-1.5">
    {steps.map((step, i) => (
      <li key={i} className="flex gap-2.5"><span className="grid size-5 shrink-0 place-items-center rounded-full bg-surface-2 text-12 font-medium text-text">{i + 1}</span><span>{step}</span></li>
    ))}
  </ol>
);

const SectionHeading = ({ id, title, text }: { id?: string; title: string; text?: string }) => (
  <div id={id} className="scroll-mt-24 space-y-0.5 px-1 pt-2">
    <h3 className="display text-17">{title}</h3>
    {text && <p className="text-13 leading-6 text-muted">{text}</p>}
  </div>
);

function Setup() {
  const t = useTranslations("securityEnrollment");
  const userId = useStore((s) => s.currentUserId)!;
  const refresh = useCrypto((s) => s.refresh);
  const { busy, err, run } = useAction();
  const [phrase, setPhrase] = useState<string | null>(null);

  const finish = () => {
    setPhrase(null);
    void refresh();
  };
  if (phrase) return <RecoverySetupFlow userId={userId} phrase={phrase} onDone={finish} />;
  return (
    <>
    <StatusCard status={securityStatus({ ...NO_ATTENTION, device: "none" })} />
    <Card className="space-y-4">
      <p className="text-sm leading-7 text-muted">
        {t.rich("setupExplanation", { strong: (chunks) => <b>{chunks}</b> })}
      </p>
      <Err text={err} />
      <Button variant="solid" disabled={busy} onClick={() => run(async () => setPhrase((await setupFirstDevice(cryptoCtx(userId), deviceLabel())).phrase))}>
        {busy ? t("creating") : t("start")}
      </Button>
    </Card>
    </>
  );
}

async function describeDeviceState(userId: string): Promise<string> {
  try {
    const local = await browserDeviceStore.load(userId);
    const rows = await supabaseKeyServer().listDevices(userId);
    const mine = rows.find((d) => d.deviceId === local?.deviceId);
    return `local:${local ? "yes" : "no"},server-rows:${rows.length},mine:${mine ? mine.status : "missing"}`;
  } catch {
    return "diagnostic-unavailable";
  }
}

const groups = (code: string) => code.replace(/\s/g, "").match(/.{1,4}/g)?.join(" ") ?? "";

function CodeBox({ code, label, compact }: { code: string; label: string; compact?: boolean }) {
  const t = useTranslations("securityEnrollment");
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-2 rounded-14 bg-surface-2 px-4 py-3">
      <div dir="ltr" aria-label={label} className={cx("min-w-0 flex-1 break-all text-start font-mono tracking-wider", compact ? "line-clamp-3 text-12 leading-5 text-muted" : "text-15 sm:text-17")}>
        {code ? (compact ? code : groups(code)) : "…"}
      </div>
      <button
        type="button"
        aria-label={t("copyLabel", { label })}
        disabled={!code}
        onClick={() => void navigator.clipboard?.writeText(code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800); })}
        className={cx("flex h-8 shrink-0 items-center gap-1.5 rounded-10 text-muted hover:bg-surface hover:text-text", compact ? "bg-surface px-2.5 text-12 font-medium" : "w-8 justify-center")}
      >
        {copied ? <Check size={16} className="text-green" /> : <Copy size={16} />}
        {compact && <span aria-live="polite" className={copied ? "text-green" : undefined}>{copied ? t("copied") : t("copy")}</span>}
      </button>
    </div>
  );
}

function Steps({ at, of }: { at: number; of: number }) {
  const t = useTranslations("securityEnrollment");
  return (
    <div className="flex items-center gap-2 text-13 text-muted" aria-label={t("step", { at, of })}>
      {Array.from({ length: of }, (_, i) => (
        <span key={i} className={cx("h-1.5 w-8 rounded-full", i < at ? "bg-text" : "bg-surface-2")} />
      ))}
      <span>{t("step", { at, of })}</span>
    </div>
  );
}

const Waiting = ({ text }: { text: string }) => (
  <div role="status" className="flex items-center gap-2 text-sm text-muted">
    <span className="relative flex size-2.5"><span className="absolute inline-flex size-full animate-ping rounded-full bg-blue opacity-60" /><span className="relative inline-flex size-2.5 rounded-full bg-blue" /></span>
    {text}
  </div>
);

let lastSetupSummary: SetupSummary | null = null;
type SetupSummary = { verified: number; failed: { id: string; reason: string; code?: SetupCodeErrorCode; cryptoCode?: import("@/lib/crypto/cryptoErrors").CryptoErrorCode }[]; keysLoaded: number };

function SetupCodeEntry({ onDone }: { onDone: (summary: SetupSummary) => void }) {
  const t = useTranslations("securityEnrollment");
  const userId = useStore((s) => s.currentUserId)!;
  const [code, setCode] = useState("");
  const [check, setCheck] = useState("");
  const { busy, err, run } = useAction();
  const apply = (value: string) =>
    run(async () => {
      const r = await applySetupCode(userId, value);
      setCode("");
      onDone({ verified: r.verified.length, failed: r.failed, keysLoaded: r.keysLoaded });
    });
  useEffect(() => {
    let live = true;
    if (code.trim()) void setupCheckCode(code).then((c) => live && setCheck(c));
    else setCheck("");
    return () => { live = false; };
  }, [code]);
  return (
    <div className="space-y-3">
      <textarea
        dir="ltr"
        rows={3}
        className={inputCls}
        aria-label={t("setupCode")}
        placeholder={t("pasteCode")}
        autoComplete="off"
        spellCheck={false}
        value={code}
        disabled={busy}
        onChange={(e) => setCode(e.target.value)}
        onPaste={(e) => {
          const pasted = e.clipboardData.getData("text");
          if (pasted.trim().startsWith("MKTB1.")) { e.preventDefault(); setCode(pasted); void apply(pasted); }
        }}
      />
      {check && <div className="text-13 text-muted">{t.rich("matchCode", { code: check, codeText: (chunks) => <span dir="ltr" className="font-mono text-text">{chunks}</span> })}</div>}
      <Err text={err} />
      <Button variant="solid" disabled={busy || !code.trim()} onClick={() => apply(code)}>
        {busy ? t("checking") : t("verifyOpen")}
      </Button>
    </div>
  );
}

function SetupCodeShare({ autoCreate, title }: { autoCreate?: boolean; title?: string }) {
  const t = useTranslations("securityEnrollment");
  const userId = useStore((s) => s.currentUserId)!;
  const projects = useStore((s) => s.projects);
  const [code, setCode] = useState("");
  const [check, setCheck] = useState("");
  const [count, setCount] = useState(0);
  const { busy, err, run } = useAction();
  const create = useCallback(() => run(async () => {
    const r = await createSetupCode(userId, projects.filter(p => p.encrypted).map(p => p.id));
    setCode(r.code); setCount(r.projects); setCheck(await setupCheckCode(r.code));
  }), [run, userId, projects]);
  useEffect(() => { if (autoCreate) void create(); }, [autoCreate, create]);
  return (
    <div className="space-y-3">
      {title && <div className="font-medium">{title}</div>}
      {!code ? (
        <Button variant="soft" disabled={busy} onClick={() => void create()}>{busy ? t("preparing") : t("createCode")}</Button>
      ) : (
        <>
          <CodeBox code={code} label={t("setupCode")} compact />
          <p className="text-13 leading-6 text-muted">
            {t.rich("shareCode", { count, code: check, codeText: (chunks) => <span dir="ltr" className="font-mono text-text">{chunks}</span> })}
          </p>
          <p className="text-13 leading-6 text-faint">{t("transferCode")}</p>
        </>
      )}
      <Err text={err} />
    </div>
  );
}

function NewDevice() {
  const t = useTranslations("securityEnrollment");
  const userId = useStore((s) => s.currentUserId)!;
  const refresh = useCrypto((s) => s.refresh);
  const { busy, err, run } = useAction();
  const [phrase, setPhrase] = useState("");
  const [checkpoint, setCheckpoint] = useState("");
  return (
    <div className="space-y-4">
      <StatusCard status={securityStatus({ ...NO_ATTENTION, device: "needs-device" })} />
      <Card className="space-y-4">
        <div className="flex items-center gap-2 font-medium"><Laptop size={18} strokeWidth={1.6} /> {t("haveDevice")}</div>
        <p className="text-sm leading-7 text-muted">{t("deviceInstructions")}</p>
        <Err text={err} />
        <Button
          variant="solid"
          disabled={busy}
          onClick={() =>
            run(async () => {
              await registerThisDevice(cryptoCtx(userId), deviceLabel());
              await refresh();
              if (useCrypto.getState().status === "needs-device") throw new SecurityActionError("requestNotVisible", await describeDeviceState(userId));
            })
          }
        >
          {busy ? t("requesting") : t("requestApproval")}
        </Button>
      </Card>
      <details className="group rounded-18 border border-line px-4 py-3">
        <summary className="cursor-pointer text-sm font-medium">{t("havePhrase")}</summary>
        <div className="mt-3 space-y-3">
          <textarea dir="ltr" rows={3} className={inputCls} placeholder={t("phrasePlaceholder")} autoComplete="off" spellCheck={false} value={phrase} onChange={(e) => setPhrase(e.target.value)} />
          <RestoreFromVault onPhrase={setPhrase} />
          <p className="text-13 leading-6 text-muted">{t("checkpointHint")}</p>
          <input className={inputCls} dir="ltr" aria-label={t("checkpoint")} placeholder={t("checkpoint")} value={checkpoint} onChange={(e) => setCheckpoint(e.target.value)} />
          <Button
            variant="soft"
            disabled={busy || phrase.trim().split(/\s+/).length < 24 || !checkpoint.trim()}
            onClick={() =>
              run(async () => {
                const code = checkpoint.trim();
                const bundle = code.startsWith(SETUP_CODE_PREFIX) ? decodeSetupCode(code, userId) : null;
                const directory = await recoverDeviceAuthority(cryptoCtx(userId), phrase, deviceLabel(), bundle?.directory ?? code);
                await recoverProjects(userId, phrase);
                setPhrase("");
                // Recovery checked the original fingerprint and signed a new list. Recheck that
                // exact list, retaining the independent project and content checkpoints.
                if (bundle) {
                  const result = await applySetupCode(userId, encodeSetupCode({ ...bundle, directory }));
                  lastSetupSummary = { verified: result.verified.length, failed: result.failed, keysLoaded: result.keysLoaded };
                }
                await refresh();
              })
            }
          >
            {t("recoverPhrase")}
          </Button>
        </div>
      </details>
      <details className="rounded-18 border border-line px-4 py-3">
        <summary className="cursor-pointer text-sm font-medium text-muted">{t("lostBoth")}</summary>
        <div className="mt-3"><ResetCard onDone={() => void refresh()} /></div>
      </details>
    </div>
  );
}

function ResetCard({ onDone }: { onDone: () => void }) {
  const t = useTranslations("securityEnrollment");
  const userId = useStore((s) => s.currentUserId)!;
  const [sure, setSure] = useState(false);
  const [phrase, setPhrase] = useState<string | null>(null);
  const { busy, err, run } = useAction();
  const reset = async () => {
    const keys = await supabaseKeyServer().getUserKeys(userId);
    if (!keys?.directory) return (await resetMyEncryption(userId), onDone());
    try {
      setPhrase((await resetManagedEncryption(userId, deviceLabel())).phrase);
    } catch (e) {
      if (reasonOf(e) === "admin_approval_required") throw new SecurityActionError("adminApprovalNeeded");
      throw e;
    }
  };
  if (phrase) return <RecoverySetupFlow userId={userId} phrase={phrase} onDone={() => (setPhrase(null), onDone())} />;
  return (
    <Card className="space-y-3">
      <h3 className="display text-17">{t("resetTitle")}</h3>
      <p className="text-sm leading-7 text-muted">
        {t("resetWarning")}
      </p>
      <Err text={err} />
      {!sure ? (
        <Button variant="ghost" onClick={() => setSure(true)}>
          {t("startNewKeys")}
        </Button>
      ) : (
        <div className="flex gap-2">
          <Button variant="danger" disabled={busy} onClick={() => run(reset)}>
            {t("confirmReset")}
          </Button>
          <Button variant="ghost" onClick={() => setSure(false)}>
            {t("undo")}
          </Button>
        </div>
      )}
    </Card>
  );
}

function IdentityAlerts() {
  const t = useTranslations("securityDashboard");
  const userId = useStore((s) => s.currentUserId)!;
  const alerts = useIdentityAlerts((s) => s.userIds);
  const members = useStore((s) => s.members);
  const projects = useStore((s) => s.projects);
  const [fps, setFps] = useState<Record<string, string>>({});
  const [identityKeys, setIdentityKeys] = useState<Record<string, string>>({});
  const [checkpoints,setCheckpoints]=useState<Record<string,string>>({});
  const { busy, err, run } = useAction();
  const key = alerts.join();
  useEffect(() => {
    let live = true;
    void Promise.all(
      alerts.map(async (id) => {
        const k = await supabaseKeyServer().getUserKeys(id);
        return [id, k ? await fingerprint(k.identityPublicKey) : "—", k?.identityPublicKey ?? ""] as const;
      }),
    ).then((e) => { if(live) { setFps(Object.fromEntries(e.map(([id,fp])=>[id,fp]))); setIdentityKeys(Object.fromEntries(e.map(([id,,key])=>[id,key]))); } });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!alerts.length) return null;
  return (
    <Card className="space-y-3 border-yellow">
      <div className="flex items-center gap-2 font-medium">
        <ShieldAlert size={18} /> {t("identityTitle")}
      </div>
      <p className="text-sm leading-6 text-muted">{t("identityHint")}</p>
      <Err text={err} />
      {alerts.map((id) => (
        <div key={id} className="flex items-center gap-3 rounded-14 bg-surface-2 px-3 py-2.5">
          <div className="min-w-0 flex-1">
            <div className="text-15 font-medium">{members.find((m) => m.id === id)?.name ?? t("member")}</div>
            <div dir="ltr" className="truncate text-start font-mono text-12 text-faint">{fps[id] ?? "…"}</div>
            <input dir="ltr" className={inputCls} aria-label={t("memberFingerprint")} placeholder={t("memberFingerprintPlaceholder")} value={checkpoints[id] ?? ""} onChange={e=>setCheckpoints({...checkpoints,[id]:e.target.value})}/>
          </div>
          <Button
            variant="blue"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await acceptDeviceCheckpoint(cryptoCtx(userId),id,identityKeys[id],checkpoints[id] ?? "");
                await acceptMemberIdentity(userId, id, projects, identityKeys[id]);
                window.dispatchEvent(new Event(RECHECK_GRANTS));
              })
            }
          >
            {t("verifiedAccept")}
          </Button>
        </div>
      ))}
    </Card>
  );
}

function useFingerprints(rows: { deviceId: string; publicKey: string; signingPublicKey?:string }[]) {
  const [map, setMap] = useState<Record<string, string>>({});
  const key = rows.map((r) => `${r.deviceId}:${r.publicKey}:${r.signingPublicKey}`).join();
  useEffect(() => {
    let live = true;
    void Promise.all(rows.map(async (r) => [r.deviceId, await authorityDeviceFingerprint(r)] as const)).then((e) => live && setMap(Object.fromEntries(e)));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return map;
}

function Pending() {
  const t = useTranslations("deviceApproval");
  const userId = useStore((s) => s.currentUserId)!;
  const refresh = useCrypto((s) => s.refresh);
  const [fp, setFp] = useState("");
  const [step, setStep] = useState<EnrollmentStep | null>(null);
  const { busy, err, run } = useAction();
  useEffect(() => {
    void browserDeviceStore.load(userId).then((d) => d && authorityDeviceFingerprint(d).then(setFp));
  }, [userId]);
  useEffect(() => {
    let live = true;
    const tick = () => void enrollmentStep(cryptoCtx(userId)).then((s) => { if (!live) return; setStep(s); if (s === "ready" || s === "revoked" || s === "unregistered") void refresh(); }).catch(() => undefined);
    tick();
    const t = setInterval(tick, 4000);
    return () => { live = false; clearInterval(t); };
  }, [userId, refresh]);

  if (step === "needs-setup-code")
    return (
      <>
      <StatusCard status={securityStatus({ ...NO_ATTENTION, device: "needs-setup-code" })} />
      <Card className="space-y-4">
        <div className="flex items-center gap-2 text-sm text-green"><Check size={16} /> {t("approvedHere")}</div>
        <p className="text-sm leading-7 text-muted">{t("pasteAfterApproval")}</p>
        <SetupCodeEntry onDone={(summary) => {
          lastSetupSummary = summary;
          window.dispatchEvent(new Event(RECHECK_GRANTS));
          void refresh();
        }} />
        <p className="text-13 leading-6 text-faint">{t("missingCode")}</p>
      </Card>
      </>
    );

  return (
    <>
    <StatusCard status={securityStatus({ ...NO_ATTENTION, device: "pending" })} />
    <Card className="space-y-4">
      <p className="text-sm leading-7 text-muted">{t("pendingInstructions")}</p>
      <CodeBox code={fp} label={t("thisDeviceCode")} />
      <Waiting text={t("waiting")} />
      <Err text={err} />
      <button
        type="button"
        disabled={busy}
        className="text-13 text-faint underline-offset-4 hover:underline"
        onClick={() => run(async () => { await browserDeviceStore.clear(userId); await refresh(); })}
      >
        {t("cancelRequest")}
      </button>
    </Card>
    </>
  );
}

function Revoked() {
  const t = useTranslations("deviceApproval");
  const userId = useStore((s) => s.currentUserId)!;
  const refresh = useCrypto((s) => s.refresh);
  return (
    <>
    <StatusCard status={securityStatus({ ...NO_ATTENTION, device: "revoked" })} />
    <Card className="space-y-3">
      <p className="text-sm leading-7 text-muted">{t("revokedHint")}</p>
      <Button variant="soft" onClick={async () => (await browserDeviceStore.clear(userId), await refresh())}>
        {t("registerAgain")}
      </Button>
    </Card>
    </>
  );
}

function useLockedProjects(userId: string) {
  const cryptoError = useTranslations("cryptoErrors");
  const projects = useStore((s) => s.projects);
  const [locked, setLocked] = useState<LockedProject[]>([]);
  const [tick, setTick] = useState(0);
  const recheck = useCallback(() => setTick((t) => t + 1), []);
  const key = projects.filter((p) => p.locked || p.rotationRequired).map((p) => `${p.id}:${p.locked ? 1 : 0}:${p.rotationRequired ? 1 : 0}`).join();
  useEffect(() => {
    let live = true;
    const affected = projects.filter((p) => p.locked || p.rotationRequired);
    void Promise.all(affected.map(async (p): Promise<LockedProject | null> => {
      try {
        const reason = await projectLockReason(userId, p.id, !!p.rotationRequired, true);
        const lock = lockFromReason(reason.kind);
        return lock ? { id: p.id, lock, supervisor: p.supervisorIds.includes(userId), ...(reason.kind === "grant-rejected" ? { detail: reason.reasonCode ? cryptoError(reason.reasonCode) : reason.reason } : {}) } : null;
      } catch { return null; }
    })).then((rows) => { if (live) setLocked(rows.filter((r): r is LockedProject => !!r)); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, key, tick, cryptoError]);
  useEffect(() => {
    const t = setInterval(recheck, 15000);
    window.addEventListener(RECHECK_GRANTS, recheck);
    return () => { clearInterval(t); window.removeEventListener(RECHECK_GRANTS, recheck); };
  }, [recheck]);
  return { locked, recheck };
}

type Task = "add" | "locked" | "lost" | "backup" | "secure" | null;

type DeviceNotice = { kind: "rejected"; result: RejectResult } | { kind: "revoked"; rotated: number; waiting: number };

type SecuritySection = "devices" | "actions" | "verify" | "apps";
const securitySections: SecuritySection[] = ["devices", "actions", "verify", "apps"];
function readSecuritySection(): SecuritySection {
  if (typeof window === "undefined") return "devices";
  const section = new URLSearchParams(window.location.search).get("section") as SecuritySection;
  return securitySections.includes(section) ? section : "devices";
}

function Devices({ connectedApps }: { connectedApps?: ReactNode }) {
  const t = useTranslations("securityDashboard");
  const guide = useTranslations("securityGuide");
  const approval = useTranslations("deviceApproval");
  const management = useTranslations("deviceManagement");
  const userId = useStore((s) => s.currentUserId)!;
  const members = useStore((s) => s.members);
  const projects = useStore((s) => s.projects);
  const alerts = useIdentityAlerts((s) => s.userIds);
  const [rows, setRows] = useState<DeviceRow[]>([]);
  const [thisId, setThisId] = useState<string | null>(null);
  const [note, setNote] = useState<DeviceNotice | null>(null);
  const [identityFp, setIdentityFp] = useState("");
  const [directoryFp, setDirectoryFp] = useState("");
  const [legacy, setLegacy] = useState(false);
  const [legacyPhrase, setLegacyPhrase] = useState("");
  const [approved, setApproved] = useState<string | null>(null);
  const [summary, setSummary] = useState<SetupSummary | null>(null);
  const [task, setTask] = useState<Task>(null);
  const [section, setSection] = useState<SecuritySection>("devices");
  useEffect(() => {
    const sync = () => setSection(readSecuritySection());
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  const selectSection = (next: SecuritySection) => {
    const url = new URL(window.location.href);
    if (next === "devices") url.searchParams.delete("section");
    else url.searchParams.set("section", next);
    window.history.pushState(null, "", url);
    setSection(next);
  };
  const showTarget = (next: SecuritySection, id: string) => {
    selectSection(next);
    requestAnimationFrame(() => scrollTo(id));
  };
  const fps = useFingerprints(rows);
  const { locked, recheck } = useLockedProjects(userId);
  const { busy, err, run } = useAction();

  const load = useCallback(async () => {
    setRows((await supabaseKeyServer().listDevices(userId)).filter((d) => d.status !== "revoked"));
    const local = await browserDeviceStore.load(userId);
    setThisId(local?.deviceId ?? null);
    setLegacy(!!local?.identitySeed && !local.signingPrivateKey);
    setIdentityFp(local?.identityPublicKey ? await fingerprint(local.identityPublicKey) : local?.identitySeed ? await fingerprint(identityPublicKey(local.identitySeed)) : "");
    const checkpoint = await browserDeviceStore.loadDirectory?.(userId, userId);
    setDirectoryFp(checkpoint ? await directoryFingerprint(checkpoint) : "");
  }, [userId]);
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 5000);
    return () => clearInterval(t);
  }, [load]);
  useEffect(() => {
    if (lastSetupSummary) { setSummary(lastSetupSummary); lastSetupSummary = null; }
  }, []);

  const pending = rows.filter((d) => d.status === "pending" && d.deviceId !== thisId);
  const active = rows.filter((d) => d.status !== "pending" || d.deviceId === thisId);
  const status = securityStatus({
    device: "ready",
    requests: approved ? [] : pending.map((d) => ({ id: d.deviceId, label: d.label && displayDeviceLabel(d.label) })),
    identityChanges: alerts.map((id) => ({ id, name: members.find((m) => m.id === id)?.name ?? t("member") })),
    locked,
    legacyUpgrade: legacy,
  });
  const openTask = (t: Exclude<Task, null>) => { setTask(t); showTarget("actions", `task-${t}`); };
  const actions = (item: Attention): ItemAction | null => {
    switch (item.kind) {
      case "device-request": return { label: t("reviewRequest"), run: () => scrollTo(`request-${item.ids[0]}`) };
      case "identity-changed": return { label: t("verifyIdentity"), run: () => scrollTo("identity") };
      case "legacy-upgrade": return { label: t("upgradeNow"), run: () => scrollTo("legacy") };
      case "projects-verify": return { label: t("pasteSetup"), run: () => openTask("locked") };
      case "rotation-yours": return { label: t("rotateKey"), run: () => scrollTo("rotation") };
      case "projects-mismatch": case "key-rejected": return { label: t("details"), run: () => showTarget("verify", "projects-trust") };
      case "key-missing": return { label: t("checkNow"), run: async () => { window.dispatchEvent(new Event(RECHECK_GRANTS)); await refreshKeys(userId); recheck(); } };
      default: return null;
    }
  };
  const toRotate = locked.filter((p) => p.lock === "rotation" && p.supervisor);

  return (
    <div className="space-y-4">
      <StatusCard status={status} actions={actions} />
      {summary && <SetupSummaryCard summary={summary} />}
      {note && <div role="status" className="flex items-start gap-2 rounded-12 bg-surface-2 px-3.5 py-2.5 text-13 text-muted"><Check size={15} className="mt-0.5 shrink-0 text-green" /><span className="flex-1">{note.kind === "rejected" ? approval(`rejectResult.${note.result}`) : note.rotated || note.waiting ? management("revokedWithProjects", { rotated: note.rotated, waiting: note.waiting }) : management("revoked")}</span><button type="button" className="text-faint hover:text-text" onClick={() => setNote(null)}>{t("dismiss")}</button></div>}

      {approved ? (
        <Card className="space-y-4 border-green">
          <Steps at={2} of={2} />
          <div className="flex items-center gap-2 font-medium text-green"><Check size={18} /> {t("approved")}</div>
          <SetupCodeShare autoCreate title={t("copyToNewDevice")} />
          <Button variant="ghost" onClick={() => setApproved(null)}>{t("done")}</Button>
        </Card>
      ) : (
        pending.map((d) => (
          <ApproveDevice key={d.deviceId} device={d} code={fps[d.deviceId] ?? ""}
            onApproved={async () => { setApproved(d.deviceId); await load(); }}
            onRejected={async (result) => { setNote({ kind: "rejected", result }); if (result === "rejected") { openTask("secure"); } await load(); }} />
        ))
      )}
      <div id="identity" className="scroll-mt-24"><IdentityAlerts /></div>
      {legacy && (
        <Card id="legacy" className="scroll-mt-24 space-y-2">
          <div className="font-medium">{t("upgradeTitle")}</div>
          <p className="text-sm leading-7 text-muted">{t("upgradeHint")}</p>
          <textarea className={inputCls} dir="ltr" rows={2} autoComplete="off" spellCheck={false} aria-label={t("upgradePhrase")} value={legacyPhrase} onChange={(e) => setLegacyPhrase(e.target.value)} />
          <Button disabled={busy || legacyPhrase.trim().split(/\s+/).length !== 24} onClick={() => run(async () => {
            await refreshKeys(userId);
            await upgradeDeviceAuthority(cryptoCtx(userId), legacyPhrase, deviceLabel());
            await recoverProjects(userId, legacyPhrase);
            setLegacyPhrase("");
            await load();
            window.dispatchEvent(new Event(RECHECK_GRANTS));
          })}>{t("upgradeDevices")}</Button>
        </Card>
      )}
      {toRotate.length > 0 && <RotationCard projectIds={toRotate.map((p) => p.id)} />}

      <nav aria-label={t("sectionsLabel")} className="flex gap-1 overflow-x-auto rounded-14 bg-surface-2 p-1">
        {securitySections.filter((item) => item !== "apps" || connectedApps).map((item) => (
          <button key={item} type="button" aria-current={section === item ? "page" : undefined} onClick={() => selectSection(item)}
            className={cx("min-h-10 flex-1 shrink-0 rounded-10 px-3 text-sm whitespace-nowrap transition", section === item ? "bg-surface font-medium text-text shadow-card" : "text-muted hover:text-text")}>
            {t(`section_${item}`)}
          </button>
        ))}
      </nav>

      {section === "devices" && <>
      <SectionHeading title={t("devicesTitle")} text={t("devicesHint")} />
      <Card id="devices" className="scroll-mt-24 space-y-1 p-2">
        {active.map((d) => (
          <DeviceItem key={d.deviceId} device={d} code={fps[d.deviceId] ?? ""} mine={d.deviceId === thisId} onChanged={async (message) => { setNote(message); await load(); }} />
        ))}
      </Card>

      </>}
      {section === "actions" && <>
      <SectionHeading title={t("actionsTitle")} />
      <div className="space-y-2">
        <TaskCard id="task-add" icon={Plus} title={guide("addTitle")} when={guide("addWhen")} open={task === "add"} onToggle={() => setTask(task === "add" ? null : "add")}>
          <Numbered steps={[
            guide("addStep1"), guide("addStep2"), guide("addStep3"),
          ]} />
          <p>{guide("alreadyApproved")}</p>
          <SetupCodeShare />
        </TaskCard>
        <TaskCard id="task-locked" icon={Lock} title={guide("lockedTitle")} when={guide("lockedWhen")} open={task === "locked"} onToggle={() => setTask(task === "locked" ? null : "locked")}>
          <Numbered steps={[
            guide("lockedStep1"), guide("lockedStep2"),
          ]} />
          <SetupCodeEntry onDone={(result) => { setSummary(result); window.dispatchEvent(new Event(RECHECK_GRANTS)); recheck(); }} />
          <p className="text-13 text-faint">{guide("stillLocked")}</p>
        </TaskCard>
        <TaskCard id="task-lost" icon={Smartphone} title={guide("lostTitle")} when={guide("lostWhen")} open={task === "lost"} onToggle={() => setTask(task === "lost" ? null : "lost")}>
          <Numbered steps={[
            guide.rich("lostStep1", { link: (chunks) => <button type="button" className="text-blue underline-offset-4 hover:underline" onClick={() => showTarget("devices", "devices")}>{chunks}</button> }),
            guide("lostStep2"), guide("lostStep3"),
          ]} />
          <p>{guide("lostWarning")}</p>
          <p className="text-13 text-faint">{guide("lostThisDevice")}</p>
        </TaskCard>
        <TaskCard id="task-secure" icon={ShieldAlert} title={guide("secureTitle")} when={guide("secureWhen")} open={task === "secure"} onToggle={() => setTask(task === "secure" ? null : "secure")}>
          <SecureAccount />
        </TaskCard>
        <TaskCard id="task-backup" icon={FileKey2} title={guide("backupTitle")} when={guide("backupWhen")} open={task === "backup"} onToggle={() => setTask(task === "backup" ? null : "backup")}>
          <p>{guide("backupHint")}</p>
          <BackupCard userId={userId} bare />
        </TaskCard>
      </div>

      </>}
      {section === "verify" && <>
      <SectionHeading id="verify" title={guide("verifyTitle")} text={guide("verifyHint")} />
      <Card className="space-y-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-sm font-medium"><UserCheck size={16} strokeWidth={1.6} /> {guide("accountFingerprint")}</div>
          <p className="text-13 leading-6 text-muted">{guide("accountFingerprintHint")}</p>
          <CodeBox code={identityFp} label={guide("accountFingerprintLabel")} compact />
        </div>
        <details className="group">
          <summary className="cursor-pointer text-13 text-muted">{guide("directoryFingerprint")}</summary>
          <div className="mt-2 space-y-1.5">
            <p className="text-13 leading-6 text-muted">{guide("directoryHint")}</p>
            <CodeBox code={directoryFp} label={guide("directoryLabel")} compact />
          </div>
        </details>
      </Card>
      <ProjectTrustList id="projects-trust" userId={userId} projects={projects.filter(p => p.encrypted)} locked={locked} />

      <details className="rounded-18 border border-line px-4 py-3">
        <summary className="flex cursor-pointer items-center gap-2 text-sm font-medium text-muted"><Wrench size={16} strokeWidth={1.6} /> {guide("advanced")}</summary>
        <div className="mt-3 space-y-5">
          <p className="text-13 leading-6 text-muted">{guide("advancedHint")}</p>
          <div className="space-y-2">
            <div className="text-sm font-medium">{guide("recoverKeys")}</div>
            <p className="text-13 leading-6 text-muted">{guide("recoverKeysHint")}</p>
            <RecoverGrants userId={userId} />
          </div>
          <div className="space-y-2">
            <div className="text-sm font-medium">{guide("manualPolicies")}</div>
            <p className="text-13 leading-6 text-muted">{guide("manualPoliciesHint")}</p>
            <ProjectPolicyTrust />
          </div>
        </div>
      </details>
      </>}
      {section === "apps" && connectedApps}
      <Err text={err} />
    </div>
  );
}

function RotationCard({ projectIds }: { projectIds: string[] }) {
  const t = useTranslations("securityDashboard");
  const common = useTranslations("common");
  const userId = useStore((s) => s.currentUserId)!;
  const projects = useStore((s) => s.projects);
  const { busy, err, run } = useAction();
  return (
    <Card id="rotation" className="scroll-mt-24 space-y-3">
      <div className="font-medium">{t("rotationTitle")}</div>
      <p className="text-sm leading-7 text-muted">{t("rotationHint")}</p>
      {projectIds.map((id) => {
        const p = projects.find((x) => x.id === id);
        return (
          <div key={id} className="flex items-center justify-between gap-3 rounded-14 bg-surface-2 px-3.5 py-2.5">
            <span className="truncate text-15">{p ? projectName(p, common("lockedProject")) : t("project")}</span>
            <Button variant="solid" disabled={busy} onClick={() => run(async () => {
              await refreshKeys(userId);
              const trusted = policyCheckpoint(userId, id);
              if (!trusted || !trusted.supervisors.includes(userId)) throw new SecurityActionError("verifyPolicyFirst");
              await rotateTrustedProject(userId, id);
              window.dispatchEvent(new Event(RECHECK_GRANTS));
              window.location.reload();
            })}>{busy ? t("rotating") : t("rotateKey")}</Button>
          </div>
        );
      })}
      <Err text={err} />
    </Card>
  );
}

function ProjectTrustList({ id, userId, projects, locked }: { id: string; userId: string; projects: { id: string; name: string; nameUnavailable?: boolean; encrypted?: boolean }[]; locked: LockedProject[] }) {
  const t = useTranslations("securityDashboard");
  const common = useTranslations("common");
  const [trusted, setTrusted] = useState<Record<string, boolean>>({});
  const key = projects.map((p) => p.id).join() + locked.map((l) => l.id + l.lock).join();
  useEffect(() => {
    let live = true;
    void Promise.all(projects.map(async (p) => {
      const policy = policyCheckpoint(userId, p.id);
      const ok = !!policy && (!p.encrypted || await contentHeadStore.isTrusted(userId, p.id));
      return [p.id, ok] as const;
    })).then((rows) => { if (live) setTrusted(Object.fromEntries(rows)); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, key]);
  if (!projects.length) return null;
  return (
    <Card id={id} className="scroll-mt-24 space-y-1 p-2">
      <div className="px-3 pt-2 text-13 text-muted">{t("projectsOnDevice")}</div>
      {projects.map((p) => {
        const lock = locked.find((l) => l.id === p.id)?.lock;
        const ok = !lock && trusted[p.id];
        return (
          <div key={p.id} className="flex items-center gap-3 rounded-14 px-3 py-2.5">
            <span className="min-w-0 flex-1 truncate text-15">{projectName(p, common("lockedProject"))}</span>
            <span className="text-12 text-faint">{p.encrypted ? t("encrypted") : t("unencrypted")}</span>
            {ok ? <Pill color="green">{t("trustedHere")}</Pill> : lock ? <Pill color="yellow">{t(`lock.${lock}`)}</Pill> : trusted[p.id] === false ? <Pill color="yellow">{t("lock.verify")}</Pill> : <Pill>…</Pill>}
          </div>
        );
      })}
    </Card>
  );
}

function SetupSummaryCard({ summary }: { summary: SetupSummary }) {
  const t = useTranslations("securityDashboard");
  const common = useTranslations("common");
  const setupError = useTranslations("setupErrors");
  const cryptoError = useTranslations("cryptoErrors");
  const projects = useStore((s) => s.projects);
  const name = (id: string) => { const p = projects.find((project) => project.id === id); return p ? projectName(p, common("lockedProject")) : t("project"); };
  return (
    <Card className="space-y-2 border-green">
      <div className="flex items-center gap-2 font-medium text-green"><Check size={18} /> {t("setupComplete")}</div>
      <ul className="space-y-1 text-sm text-muted">
        <li>✓ {t("devicesTrusted")}</li>
        {summary.verified > 0 && <li>✓ {t("projectsVerified", { n: summary.verified })}</li>}
        <li>{summary.keysLoaded > 0 ? `✓ ${t("keysReceived", { n: summary.keysLoaded })}` : t("noKeysReceived")}</li>
        {summary.failed.map((f) => <li key={f.id} className="text-red">✗ {name(f.id)}: {f.code ? setupError(f.code) : cryptoError(f.cryptoCode ?? "unexpected")}</li>)}
      </ul>
      <Button variant="solid" onClick={() => window.location.assign("/projects")}>{t("openProjects")}</Button>
    </Card>
  );
}

function ApproveDevice({ device, code, onApproved, onRejected }: { device: DeviceRow; code: string; onApproved: () => Promise<void>; onRejected: (result: RejectResult) => Promise<void> }) {
  const t = useTranslations("deviceApproval");
  const userId = useStore((s) => s.currentUserId)!;
  const [mode, setMode] = useState<"review" | "approve" | "reject">("review");
  const [phrase, setPhrase] = useState("");
  const { busy, err, run } = useAction();
  const back = () => { setMode("review"); setPhrase(""); };
  return (
    <Card id={`request-${device.deviceId}`} className={cx("scroll-mt-24 space-y-4", mode === "reject" ? "border-red" : "border-blue")}>
      <div className="flex items-center gap-2">
        <Laptop size={20} strokeWidth={1.6} className="shrink-0 text-blue" />
        <h3 className="display text-18">{t("requestTitle", { label: (device.label && displayDeviceLabel(device.label)) || t("device") })}</h3>
      </div>
      {mode === "review" && (
        <>
          <Steps at={1} of={2} />
          <p className="text-sm leading-7 text-muted">{t("compareCode")}</p>
          <CodeBox code={code} label={t("newDeviceCode")} />
          <div className="flex flex-wrap gap-2">
            <Button variant="blue" disabled={!code} onClick={() => setMode("approve")}>{t("matches")}</Button>
            <Button variant="ghost" onClick={() => setMode("reject")}>{t("unknownDevice")}</Button>
          </div>
        </>
      )}
      {mode === "approve" && (
        <>
          <Steps at={2} of={2} />
          <p className="text-sm leading-7 text-muted">{t("signApproval")}</p>
          <textarea className={inputCls} dir="ltr" rows={3} autoComplete="off" spellCheck={false} aria-label={t("recoveryPhrase")} placeholder={t("twentyFourWords")} value={phrase} onChange={(e) => setPhrase(e.target.value)} />
          <RestoreFromVault onPhrase={setPhrase} />
          <Err text={err} />
          <div className="flex flex-wrap gap-2">
            <Button
              variant="solid"
              disabled={busy || phrase.trim().split(/\s+/).length !== 24}
              onClick={() => run(async () => {
                await changeAuthorityDevice(cryptoCtx(userId), phrase, device.deviceId, false, code);
                setPhrase("");
                await refreshKeys(userId);
                await shareKeysWithDevice(cryptoCtx(userId), keyring, supabaseGrantServer(), device);
                await onApproved();
              })}
            >
              {busy ? t("approving") : t("approve")}
            </Button>
            <Button variant="ghost" disabled={busy} onClick={back}>{t("back")}</Button>
          </div>
        </>
      )}
      {mode === "reject" && (
        <>
          <div className="space-y-2 rounded-14 bg-red/10 px-3.5 py-3 text-13 leading-6">
            <div className="flex items-center gap-2 font-medium text-red"><AlertTriangle size={16} /> {t("unexpected")}</div>
            <p className="text-muted">{t("unexpectedWarning")}</p>
            <ul className="list-disc space-y-1 ps-5 text-muted">
              <li>{t("rejectOnly")}</li>
              <li>{t("unchanged")}</li>
            </ul>
          </div>
          <Err text={err} />
          <div className="flex flex-wrap gap-2">
            <Button variant="danger" disabled={busy} onClick={() => run(async () => {
              const { data, error } = await supabaseBrowser().rpc("reject_device_request", { p_device: device.deviceId });
              if (error) throw codedError(error);
              const result = asRejectResult(data);
              await onRejected(result);
            })}>{busy ? t("rejecting") : t("reject")}</Button>
            <Button variant="ghost" disabled={busy} onClick={back}>{t("back")}</Button>
          </div>
        </>
      )}
    </Card>
  );
}

function DeviceItem({ device, code, mine, onChanged }: { device: DeviceRow; code: string; mine: boolean; onChanged: (note: DeviceNotice) => Promise<void> }) {
  const t = useTranslations("deviceManagement");
  const userId = useStore((s) => s.currentUserId)!;
  const [revoking, setRevoking] = useState(false);
  const [phrase, setPhrase] = useState("");
  const { busy, err, run } = useAction();
  return (
    <div className="rounded-14 px-3 py-3">
      <div className="flex items-center gap-3">
        <Laptop size={20} strokeWidth={1.6} className="shrink-0 text-muted" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-15 font-medium">
            <span dir="auto" className="truncate">{(device.label && displayDeviceLabel(device.label)) || t("device")}</span>
            {mine && <Pill color="blue">{t("thisDevice")}</Pill>}
            {device.status === "pending" && <Pill color="yellow">{t("pending")}</Pill>}
          </div>
          <details className="group mt-1 text-12 text-muted">
            <summary className="w-fit cursor-pointer rounded-md bg-surface-2 px-2 py-0.5 text-legacy-0.7 transition hover:text-text">{t("fingerprintLabel")}</summary>
            <code dir="ltr" className="mt-1 block w-fit max-w-full rounded-lg bg-surface-2 px-2.5 py-1.5 text-start font-mono text-legacy-0.7 leading-5 text-muted wrap-anywhere">{code ? groups(code) : "…"}</code>
          </details>
        </div>
        {deviceAction(device.status, mine) === "revoke" && !revoking && <Button variant="danger" disabled={busy} onClick={() => setRevoking(true)}>{t("revoke")}</Button>}
      </div>
      {mine && <p className="ms-8 mt-1 text-12 text-faint">{t("cannotRevokeSelf")}</p>}
      {revoking && (
        <div className="mt-3 space-y-2">
          <div className="text-13 font-medium">{t("revokeConsequences")}</div>
          <ul className="list-disc space-y-1 ps-5 text-13 leading-6 text-muted">
            <li>{t("futureContent")}</li>
            <li>{t("rotateSupervised")}</li>
            <li>{t("otherSessions")}</li>
          </ul>
          <textarea className={inputCls} dir="ltr" rows={2} autoComplete="off" spellCheck={false} aria-label={t("phraseForRevocation")} placeholder={t("phrase")} value={phrase} onChange={(e) => setPhrase(e.target.value)} />
          <Err text={err} />
          <div className="flex gap-2">
            <Button variant="danger" disabled={busy || phrase.trim().split(/\s+/).length !== 24} onClick={() => run(async () => {
              const r = await revokeAndRotate(userId, device.deviceId, useStore.getState().projects, phrase);
              setPhrase(""); setRevoking(false);
              await onChanged({ kind: "revoked", rotated: r.rotated, waiting: r.notSupervisor });
            })}>{busy ? t("revoking") : t("revokeDevice")}</Button>
            <Button variant="ghost" disabled={busy} onClick={() => { setRevoking(false); setPhrase(""); }}>{t("back")}</Button>
          </div>
        </div>
      )}
    </div>
  );
}

function SecureAccount() {
  const t = useTranslations("deviceApproval");
  const ui = useTranslations("deviceManagement");
  const [passwordChanged, setPasswordChanged] = useState(false);
  const [done, setDone] = useState(false);
  const { busy, err, run } = useAction();
  return (
    <div className="space-y-3">
      <p>{t("unexpectedWarning")}</p>
      <Numbered steps={[t("secureStep1"), t("secureStep2")]} />
      <div className="flex flex-wrap gap-2">
        <Link href="/auth/set-password" target="_blank" rel="noopener" onClick={() => setPasswordChanged(true)}><Button variant="soft">{ui("changePassword")}</Button></Link>
        <Button variant="danger" disabled={busy || done} onClick={() => run(async () => {
          const { error } = await supabaseBrowser().auth.signOut({ scope: "others" });
          if (error) throw new SecurityActionError("signOutError");
          setDone(true);
        })}>{done ? ui("sessionsEnded") : busy ? ui("signingOut") : ui("signOutOthers")}</Button>
      </div>
      {!passwordChanged && !done && <p className="text-13 text-faint">{ui("passwordFirst")}</p>}
      {done && <p role="status" className="text-13 text-green">{ui("sessionsEndedHint")}</p>}
      <Err text={err} />
      <p className="text-13 text-faint">{ui("lostDeviceHint")}</p>
    </div>
  );
}

function RecoverGrants({ userId }: { userId: string }) {
  const t = useTranslations("deviceManagement");
  const [phrase, setPhrase] = useState("");
  const [note, setNote] = useState<number | null>(null);
  const { busy, err, run } = useAction();
  return (
    <div className="space-y-2">
      <div className="text-sm">{t("recoverKeysTitle")}</div>
      <textarea className={inputCls} dir="ltr" rows={2} autoComplete="off" spellCheck={false} aria-label={t("phraseForKeys")} value={phrase} onChange={(e) => setPhrase(e.target.value)} />
      <Button disabled={busy || phrase.trim().split(/\s+/).length !== 24} onClick={() => run(async () => {
        const count = await recoverProjects(userId, phrase);
        setPhrase("");
        setNote(count);
        window.dispatchEvent(new Event(RECHECK_GRANTS));
      })}>{t("recoverKeys")}</Button>
      <Err text={err} />
      {note !== null && <div role="status" className="text-13 text-muted">{t("grantsRecovered", { n: note })}</div>}
    </div>
  );
}
