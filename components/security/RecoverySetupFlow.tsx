"use client";

import { isComposingKey } from "@/lib/keyboard";

import { Check, Copy } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Button, Card, cx, inputCls } from "@/components/ui";
import { Note, useKeys, VaultSteps } from "./RecoveryVault";

function Stepper({ current }: { current: number }) {
  const t = useTranslations("recoverySetup");
  const steps = [t("stepSave"), t("stepConfirm"), t("stepPassword"), t("stepTest"), t("stepDone")];
  return (
    <div>
      <div className="mb-2 text-12 text-muted">{t("stepCount", { current: current + 1, total: steps.length })}</div>
      <ol className="flex items-center gap-1.5" aria-label={t("setupSteps")}>
        {steps.map((label, i) => (
          <li key={label} className="flex min-w-0 flex-1 items-center gap-1.5" aria-current={i === current ? "step" : undefined}>
            <span className={cx("grid size-4 shrink-0 place-items-center rounded-full text-9", i < current ? "bg-green text-white" : i === current ? "bg-blue text-white ring-4 ring-blue/20" : "bg-surface-3 text-faint")}>
              {i < current ? <Check size={10} strokeWidth={3} /> : i + 1}
            </span>
            <span className={cx("hidden truncate text-11 sm:inline", i === current ? "font-medium text-text" : "text-faint")}>{label}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function RecoverySetupFlow({ userId, phrase, onDone }: { userId: string; phrase: string; onDone: () => void }) {
  const t = useTranslations("recoverySetup");
  const keys = useKeys(userId);
  const words = useMemo(() => phrase.split(" "), [phrase]);
  const positions = useMemo(() => [...Array(words.length).keys()].sort(() => Math.random() - 0.5).slice(0, 3).sort((a, b) => a - b), [words.length]);
  const [step, setStep] = useState(0);
  const [skipped, setSkipped] = useState(false);
  const [copied, setCopied] = useState(false);
  const [typed, setTyped] = useState(["", "", ""]);
  const [attempted, setAttempted] = useState(false);
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  const correct = positions.map((p, i) => typed[i].trim().toLowerCase() === words[p]);

  const confirm = () => {
    setAttempted(true);
    const bad = correct.findIndex((ok) => !ok);
    if (bad >= 0) return inputs.current[bad]?.focus();
    setStep(2);
  };

  return (
    <Card className="space-y-5">
      <Stepper current={step} />

      {step === 0 && (
        <div className="space-y-4">
          <div>
            <h3 className="display text-18">{t("saveTitle")}</h3>
            <p className="mt-1 text-sm leading-7 text-muted">{t.rich("saveDescription", { strong: (chunks) => <b>{chunks}</b> })}</p>
          </div>
          <ol dir="ltr" className="grid grid-cols-2 gap-x-6 gap-y-1.5 rounded-14 bg-surface-2 p-4 font-mono text-14 sm:grid-cols-3">
            {words.map((w, i) => (
              <li key={i} className="flex gap-2"><span className="w-5 text-end text-faint">{i + 1}</span>{w}</li>
            ))}
          </ol>
          <Button variant="soft" onClick={() => void navigator.clipboard?.writeText(phrase).then(() => setCopied(true))}>
            {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? t("copied") : t("copyPhrase")}
          </Button>
          <div className="rounded-14 bg-surface-2 p-3 text-13 leading-6 text-muted">{t.rich("confirmHint", { strong: (chunks) => <b>{chunks}</b> })}</div>
          <Button variant="solid" onClick={() => setStep(1)}>{t("savedNext")}</Button>
        </div>
      )}

      {step === 1 && (
        <div className="space-y-4">
          <div>
            <h3 className="display text-18">{t("confirmTitle")}</h3>
            <p className="mt-1 text-sm leading-7 text-muted">{t.rich("confirmDescription", { positions: positions.map((p) => p + 1).join(" · "), strong: (chunks) => <b dir="ltr">{chunks}</b> })}</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {positions.map((p, i) => {
              const blank = !typed[i].trim(), invalid = attempted && !correct[i];
              return (
                <div key={p}>
                  <label htmlFor={`confirm-word-${p}`} className="mb-1 block text-13 font-medium">{t("wordNumber", { n: p + 1 })}</label>
                  <input id={`confirm-word-${p}`} ref={(el) => { inputs.current[i] = el; }} dir="ltr" autoComplete="off" autoCapitalize="none" spellCheck={false} aria-invalid={invalid} aria-describedby={`confirm-hint-${p}`}
                    className={cx(inputCls, "text-start", invalid && "!border-red", correct[i] && !blank && "!border-green")}
                    value={typed[i]} onChange={(e) => setTyped((t) => t.map((x, j) => (j === i ? e.target.value : x)))} onKeyDown={(e) => { if (!isComposingKey(e.nativeEvent) && e.key === "Enter") { e.preventDefault(); confirm(); } }} />
                  <div id={`confirm-hint-${p}`} className="mt-1 min-h-5 text-12">
                    {correct[i] && !blank ? <span className="text-green">{t("correct")} ✓</span> : invalid ? <span role="alert" className="text-red">{blank ? t("enterWord", { n: p + 1 }) : t("wrongWord", { n: p + 1 })}</span> : null}
                  </div>
                </div>
              );
            })}
          </div>
          {attempted && correct.some((ok) => !ok) && <Note text={t("correctCount", { n: correct.filter(Boolean).length })} />}
          <div className="flex flex-wrap gap-3">
            <Button variant="solid" onClick={confirm}>{t("confirmContinue")}</Button>
            <Button variant="ghost" onClick={() => setStep(0)}>{t("backToWords")}</Button>
          </div>
        </div>
      )}

      {(step === 2 || step === 3) && (
        <div className="space-y-3">
          <div>
            <h3 className="display text-18">{step === 2 ? t("passwordTitle") : t("testTitle")}</h3>
            <p className="mt-1 text-sm leading-7 text-muted">{step === 2 ? t("passwordDescription") : t("testDescription")}</p>
          </div>
          {keys === undefined ? <div className="text-sm text-muted">{t("loading")}</div>
            : keys === null ? <><Note text={t("keysError")} /><Button variant="solid" onClick={() => { setSkipped(true); setStep(4); }}>{t("continue")}</Button></>
            : <VaultSteps userId={userId} keys={keys} getPhrase={() => phrase} doneLabel={t("next")} onDone={() => setStep(4)} onSkip={() => { setSkipped(true); setStep(4); }} onStep={(s) => setStep(s === "password" ? 2 : 3)} />}
        </div>
      )}

      {step === 4 && (
        <div className="space-y-4">
          <div>
            <h3 className="display text-18">{t("completeTitle")}</h3>
            <p className="mt-1 text-sm leading-7 text-muted">{skipped ? t("completeSkipped") : t("completeWithFile")}</p>
          </div>
          <Button variant="solid" onClick={onDone}>{t("finish")}</Button>
        </div>
      )}
    </Card>
  );
}
