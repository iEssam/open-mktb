"use client";

import { Check, Copy, Download, Eye, EyeOff, FileKey2, FlaskConical, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Button, Card, inputCls } from "@/components/ui";
import { checkPhraseForAccount, createVault, openVault, passwordProblem, PhraseCheckError, suggestPassphrase, VaultError, vaultHint, recoveryHint } from "@/lib/crypto/vault";
import { supabaseKeyServer } from "@/lib/crypto/supabase-server";
import type { UserKeys } from "@/lib/crypto/devices";


const isWindows = () => typeof navigator !== "undefined" && /Windows/.test(navigator.userAgent);
const today = () => new Date().toISOString().slice(0, 10);
const vaultError = (error: unknown): Error => error instanceof VaultError || error instanceof PhraseCheckError ? error : new Error();

function download(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function useVaultMessage() {
  const t = useTranslations("recoveryVault");
  return (e: unknown) => {
    if (e instanceof PhraseCheckError) return t(`phraseError.${e.code}`, { n: e.wordIndex ?? e.wordCount ?? 0 });
    if (e instanceof VaultError) {
      if (e.code === "password" && e.reason) return t(`passwordProblem.${e.reason}`);
      return t(`vaultError.${e.code}`);
    }
    return t("operationError");
  };
}

export function useKeys(userId: string) {
  const [keys, setKeys] = useState<UserKeys | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void supabaseKeyServer().getUserKeys(userId).then((k) => live && setKeys(k), () => live && setKeys(null));
    return () => {
      live = false;
    };
  }, [userId]);
  return keys;
}

export const Note = ({ text, tone = "red" }: { text: string | null; tone?: "red" | "muted" }) =>
  text ? <div role="alert" className={`rounded-12 px-3.5 py-2.5 text-13 ${tone === "red" ? "bg-red/10 text-red" : "bg-surface-2 text-muted"}`}>{text}</div> : null;

function CopyLine({ text }: { text: string }) {
  const t = useTranslations("recoveryVault");
  const [done, setDone] = useState(false);
  return (
    <div className="flex items-center gap-2 rounded-12 bg-surface-2 px-3 py-2">
      <code dir="ltr" className="min-w-0 flex-1 select-all break-all text-start font-mono text-13">{text}</code>
      <button type="button" aria-label={t("copyCommand")} className="shrink-0 text-muted hover:text-ink" onClick={() => void navigator.clipboard?.writeText(text).then(() => setDone(true))}>
        {done ? <Check size={15} /> : <Copy size={15} />}
      </button>
    </div>
  );
}

export function PasswordStep({ busy, error, onSubmit, onBack, onSkip }: { busy: boolean; error: string | null; onSubmit: (password: string) => void; onBack?: () => void; onSkip?: () => void }) {
  const t = useTranslations("recoveryVault");
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [show, setShow] = useState(false);
  const [confirmSkip, setConfirmSkip] = useState(false);
  useEffect(() => () => { setA(""); setB(""); }, []);
  const problem = a ? passwordProblem(a) : null;
  const strength = a ? Math.min(4, Math.floor(a.length / 6)) : -1;
  const mismatch = b.length > 0 && a !== b;
  const ready = !passwordProblem(a) && a === b && !busy;
  const field = (id: string, label: string, value: string, set: (v: string) => void, toggle: boolean) => (
    <div>
      <label htmlFor={id} className="mb-1 block text-13 font-medium">{label}</label>
      <div dir="ltr" className="relative">
        <input id={id} type={show ? "text" : "password"} autoComplete="new-password" spellCheck={false} className={`${inputCls} pe-11 text-start`} value={value} onChange={(e) => set(e.target.value)} />
        {toggle && (
          <button type="button" aria-label={show ? t("hidePassword") : t("showPassword")} aria-pressed={show} className="absolute inset-y-0 end-0 grid w-11 place-items-center rounded-e-12 text-muted transition hover:text-text" onClick={() => setShow((v) => !v)}>
            {show ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        )}
      </div>
    </div>
  );
  return (
    <div className="space-y-4">
      <div className="rounded-14 bg-surface-2 p-3.5 text-14 leading-7">
        {t.rich("passwordIntro", { strong: (chunks) => <b>{chunks}</b> })}
      </div>
      {field("vault-pass", t("filePassword"), a, setA, true)}
      {a && (
        <div className="flex items-center gap-2" aria-live="polite">
          <div className="flex flex-1 gap-1" aria-hidden>{[0, 1, 2, 3].map((i) => <span key={i} className={`h-1 flex-1 rounded-full ${i < strength ? "bg-green" : "bg-surface-2"}`} />)}</div>
          <span className="text-12 text-muted">{t(`strength.${Math.max(0, strength) as 0 | 1 | 2 | 3 | 4}`)}</span>
        </div>
      )}
      {field("vault-pass-2", t("repeatPassword"), b, setB, false)}
      <button type="button" className="text-13 text-blue" onClick={() => { const p = suggestPassphrase(); setA(p); setB(p); setShow(true); }}>
        {t("suggestPassword")}
      </button>
      <Note text={(problem ? t(`passwordProblem.${problem}`) : null) ?? (mismatch ? t("passwordMismatch") : null) ?? error} />
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="solid" disabled={!ready} onClick={() => onSubmit(a)}>{busy ? t("encrypting") : t("createNext")}</Button>
        {onBack && <Button variant="ghost" onClick={onBack}>{t("back")}</Button>}
        {!ready && !busy && <span className="text-12 text-muted">{!a ? t("enterPasswordHint") : problem ? t("passwordRulesHint") : t("repeatPasswordHint")}</span>}
      </div>
      {onSkip && (confirmSkip ? (
        <div className="space-y-2 rounded-14 bg-surface-2 p-3 text-sm">
          <p className="leading-7 text-muted">{t("skipWarning")}</p>
          <div className="flex gap-3">
            <Button variant="soft" onClick={onSkip}>{t("confirmSaved")}</Button>
            <Button variant="ghost" onClick={() => setConfirmSkip(false)}>{t("back")}</Button>
          </div>
        </div>
      ) : (
        <div><button type="button" className="text-13 text-muted underline" onClick={() => setConfirmSkip(true)}>{t("skipFile")}</button></div>
      ))}
    </div>
  );
}

export function DownloadTestStep({ userId, keys, fileName, fileText, onDone, doneLabel, tested, onTested }: { userId: string; keys: UserKeys; fileName: string; fileText: string; onDone: () => void; doneLabel: string; tested: boolean; onTested: () => void }) {
  const t = useTranslations("recoveryVault");
  const [downloaded, setDownloaded] = useState(true);
  const [testing, setTesting] = useState(false);
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <ShieldCheck size={22} className="text-green" />
        <div>
          <div className="font-medium">{t("downloaded")}</div>
          <div dir="ltr" className="text-start text-12 text-faint">{fileName}</div>
        </div>
      </div>
      <dl className="space-y-3 rounded-14 bg-surface-2 p-4 text-14 leading-7">
        <div><dt className="font-medium">{t("whatFile")}</dt><dd className="text-muted">{t.rich("whatFileAnswer", { strong: (chunks) => <b>{chunks}</b>, extension: (chunks) => <bdi dir="ltr">{chunks}</bdi> })}</dd></div>
        <div><dt className="font-medium">{t("whereSave")}</dt><dd className="text-muted">{t("whereSaveAnswer")}</dd></div>
        <div><dt className="font-medium">{t("howRestore")}</dt><dd className="text-muted">{t("howRestoreAnswer")}</dd></div>
      </dl>
      <div className="flex flex-wrap gap-3">
        <Button variant="soft" onClick={() => { download(fileText, fileName); setDownloaded(true); }}><Download size={15} /> {t("downloadAgain")}</Button>
        {!testing && !tested && <Button variant="solid" onClick={() => setTesting(true)}><FlaskConical size={15} /> {t("testNow")}</Button>}
      </div>
      {tested && <Note tone="muted" text={t("testPassed")} />}
      {testing && !tested && <VerifyFile userId={userId} keys={keys} initialText={fileText} initialName={fileName} onVerified={() => { onTested(); setTesting(false); }} onClose={() => setTesting(false)} closeLabel={t("cancel")} />}
      {!tested && !testing && <p className="text-13 leading-6 text-muted">{t("testRecommended")}</p>}
      <Button variant={tested ? "solid" : "soft"} disabled={!downloaded} onClick={onDone}>{doneLabel}</Button>
    </div>
  );
}

export function VaultSteps({ userId, keys, getPhrase, onDone, onSkip, doneLabel, onStep }: { userId: string; keys: UserKeys; getPhrase: () => string | null; onDone: () => void; onSkip?: () => void; doneLabel: string; onStep?: (step: "password" | "test") => void }) {
  const message = useVaultMessage();
  const [step, setStep] = useState<"password" | "test">("password");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [tested, setTested] = useState(false);
  useEffect(() => onStep?.(step), [step, onStep]);

  const create = useCallback(async (password: string) => {
    setBusy(true);
    setError(null);
    try {
      const phrase = getPhrase();
      if (!phrase) throw new VaultError("session", "Recovery session expired");
      const text = await createVault({ phrase, userId, recoveryPublicKey: keys.recoveryPublicKey, password });
      const name = `almaktab-vault-${today()}.vault`;
      download(text, name);
      setFile({ name, text });
      setStep("test");
    } catch (e) {
      setError(vaultError(e));
    } finally {
      setBusy(false);
    }
  }, [getPhrase, userId, keys.recoveryPublicKey]);

  if (step === "test" && file) return <DownloadTestStep userId={userId} keys={keys} fileName={file.name} fileText={file.text} onDone={onDone} doneLabel={doneLabel} tested={tested} onTested={() => setTested(true)} />;
  return <PasswordStep busy={busy} error={error === null ? null : message(error)} onSubmit={(p) => void create(p)} onSkip={onSkip} />;
}

function ExistingFlow({ userId, keys, onClose }: { userId: string; keys: UserKeys; onClose: () => void }) {
  const t = useTranslations("recoveryVault");
  const message = useVaultMessage();
  const field = useRef<HTMLTextAreaElement>(null);
  const phraseRef = useRef<string | null>(null);
  const [verified, setVerified] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const wipe = useCallback(() => {
    phraseRef.current = null;
    if (field.current) field.current.value = "";
  }, []);
  useEffect(() => wipe, [wipe]);

  const verify = async () => {
    const value = field.current?.value ?? "";
    setBusy(true);
    setError(null);
    try {
      await checkPhraseForAccount(value, userId, keys);
      phraseRef.current = value.trim().toLowerCase().split(/\s+/).join(" ");
      if (field.current) field.current.value = "";
      setVerified(true);
    } catch (e) {
      setError(vaultError(e));
    } finally {
      setBusy(false);
    }
  };

  if (verified) {
    return (
      <VaultSteps userId={userId} keys={keys} getPhrase={() => phraseRef.current} onDone={() => { wipe(); onClose(); }} doneLabel={t("finish")} />
    );
  }
  return (
    <div className="space-y-3">
      <p className="text-sm leading-7 text-muted">{t("existingPhraseHint")}</p>
      <textarea ref={field} dir="ltr" rows={3} autoComplete="off" spellCheck={false} aria-label={t("savedPhrase")} placeholder={t("phrasePlaceholder")} className={inputCls} />
      <Note text={error === null ? null : message(error)} />
      <div className="flex gap-3">
        <Button variant="solid" disabled={busy} onClick={() => void verify()}>{busy ? t("checking") : t("verifyContinue")}</Button>
        <Button variant="ghost" onClick={() => { wipe(); onClose(); }}>{t("cancel")}</Button>
      </div>
    </div>
  );
}

function VerifyFile({ userId, keys, onClose, initialText, initialName, onVerified, closeLabel }: { userId: string; keys: UserKeys; onClose: () => void; initialText?: string; initialName?: string; onVerified?: () => void; closeLabel?: string }) {
  const t = useTranslations("recoveryVault");
  const message = useVaultMessage();
  const [text, setText] = useState<string | null>(initialText ?? null);
  const [name, setName] = useState(initialName ?? "");
  const [other, setOther] = useState(!initialText);
  const password = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<{ kind: "verified"; date: string } | { kind: "different" } | { kind: "error"; error: Error } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => () => { if (password.current) password.current.value = ""; }, []);
  const run = async () => {
    if (!text) return;
    setBusy(true);
    setState(null);
    try {
      const hint = vaultHint(text);
      if (hint && hint.rk !== (await recoveryHint(keys.recoveryPublicKey))) {
        setState({ kind: "different" });
        return;
      }
      const opened = await openVault(text, password.current?.value ?? "");
      if (opened.userId !== userId) throw new VaultError("account", "Recovery file belongs to another account");
      await checkPhraseForAccount(opened.phrase, userId, keys);
      setState({ kind: "verified", date: hint?.created ?? "" });
      onVerified?.();
    } catch (e) {
      setState({ kind: "error", error: vaultError(e) });
    } finally {
      if (password.current) password.current.value = "";
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3">
      {other ? (
        <label className="block text-sm text-muted">
          {t("chooseFile")}
          <input type="file" accept=".vault,application/json" className={`${inputCls} mt-1`} onChange={async (e) => { const f = e.target.files?.[0]; setName(f?.name ?? ""); setText(f ? await f.text() : null); setState(null); }} />
        </label>
      ) : (
        <p className="text-13 leading-6 text-muted">{t("testDownloaded")} <button type="button" className="text-blue underline" onClick={() => { setOther(true); setText(null); setName(""); }}>{t("testOther")}</button></p>
      )}
      <div>
        <label htmlFor="verify-pass" className="mb-1 block text-13 font-medium">{t("filePassword")}</label>
        <input id="verify-pass" ref={password} dir="ltr" type="password" autoComplete="off" className={`${inputCls} text-start`} />
      </div>
      {state && <Note text={state.kind === "verified" ? t("verifiedFile", { date: state.date }) : state.kind === "different" ? t("differentRecovery") : message(state.error)} tone={state.kind === "verified" ? "muted" : "red"} />}
      <div className="flex gap-3">
        <Button variant="solid" disabled={!text || busy} onClick={() => void run()}>{busy ? t("opening") : t("verify")}</Button>
        <Button variant="ghost" onClick={onClose}>{closeLabel ?? t("close")}</Button>
      </div>
      {name && <div className="text-12 text-faint" dir="ltr">{name}</div>}
    </div>
  );
}

function WindowsHelper() {
  const t = useTranslations("recoveryVault");
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-14 bg-surface-2 p-3">
      <button type="button" className="w-full text-start text-sm font-medium" aria-expanded={open} onClick={() => setOpen((o) => !o)}>{t("windowsTitle")}</button>
      {open && (
        <div className="mt-3 space-y-2.5 text-sm leading-7 text-muted">
          <p>{t("windowsInstructions")}</p>
          <a className="text-blue underline" href="/tools/AlMaktabVault.psm1" download>{t("downloadModule")}</a>
          <CopyLine text="Unblock-File .\AlMaktabVault.psm1; Import-Module .\AlMaktabVault.psm1" />
          <CopyLine text={t("importCommand")} />
          <p>{t("afterwards")}</p>
          <CopyLine text="Show-AlMaktabPhrase" />
          <p className="text-13">{t("windowsWarning")}</p>
        </div>
      )}
    </div>
  );
}

export function BackupCard({ userId, bare }: { userId: string; bare?: boolean }) {
  const t = useTranslations("recoveryVault");
  const keys = useKeys(userId);
  const [mode, setMode] = useState<"none" | "create" | "verify">("none");
  const Frame = bare ? "div" : Card;
  return (
    <Frame className="space-y-3">
      {!bare && <div className="flex items-center gap-3">
        <FileKey2 size={20} strokeWidth={1.6} />
        <h3 className="display text-17">{t("backupTitle")}</h3>
      </div>}
      {mode === "none" && (
        <>
          <p className="text-sm leading-7 text-muted">{t("backupDescription")}</p>
          <div className="flex flex-wrap gap-3">
            <Button variant="soft" disabled={!keys} onClick={() => setMode("create")}>{t("createFromSaved")}</Button>
            <Button variant="ghost" disabled={!keys} onClick={() => setMode("verify")}>{t("verifyCopy")}</Button>
          </div>
        </>
      )}
      {mode === "none" && isWindows() && <WindowsHelper />}
      {keys && mode === "create" && <ExistingFlow userId={userId} keys={keys} onClose={() => setMode("none")} />}
      {keys && mode === "verify" && <VerifyFile userId={userId} keys={keys} onClose={() => setMode("none")} />}
    </Frame>
  );
}

export function RestoreFromVault({ onPhrase }: { onPhrase: (phrase: string) => void }) {
  const t = useTranslations("recoveryVault");
  const message = useVaultMessage();
  const [text, setText] = useState<string | null>(null);
  const password = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => () => { if (password.current) password.current.value = ""; }, []);
  const open = async () => {
    if (!text) return;
    setBusy(true);
    setError(null);
    try {
      const opened = await openVault(text, password.current?.value ?? "");
      onPhrase(opened.phrase);
      setText(null);
    } catch (e) {
      setError(vaultError(e));
    } finally {
      if (password.current) password.current.value = "";
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2">
      <label className="block text-sm text-muted">
        {t("orOpenFile")}
        <input type="file" aria-label={t("backupFile")} accept=".vault,application/json" className={`${inputCls} mt-1`} onChange={async (e) => { const f = e.target.files?.[0]; setText(f ? await f.text() : null); setError(null); }} />
      </label>
      {text && (
        <>
          <input ref={password} dir="ltr" type="password" autoComplete="off" aria-label={t("backupPassword")} placeholder={t("backupPassword")} className={inputCls} />
          <Button variant="soft" disabled={busy} onClick={() => void open()}>{busy ? t("opening") : t("openCopy")}</Button>
        </>
      )}
      <Note text={error === null ? null : message(error)} />
    </div>
  );
}
