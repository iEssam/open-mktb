"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui";
import { Banner } from "@/components/ui/Banner";
import { flushPendingSaves } from "@/lib/store/persistence";
import { DATA_KEYS, devicePreferences, repository } from "@/lib/data";
import { DEMO_MODE } from "@/lib/mode";
import { useStorageStatus } from "@/lib/storage";
import { useStore } from "@/lib/store";

export function StorageWarning() {
  const t = useTranslations("storageRecovery");
  const { demoSaveFailed, preferencesFailed } = useStorageStatus();
  if (!demoSaveFailed && !preferencesFailed) return null;
  const backup = () => {
    const current = useStore.getState();
    const state = Object.fromEntries(DATA_KEYS.map((key) => [key, current[key]]));
    downloadCopy(JSON.stringify({ state, version: 0 }));
  };
  return (
    <Banner role="alert" tone="warning" placement="top" className="flex-wrap">
      {t(demoSaveFailed ? "demoSaveFailed" : "preferencesFailed")}
      {DEMO_MODE && demoSaveFailed && <>
        <button type="button" className="underline" onClick={() => void flushPendingSaves()}>{t("retry")}</button>
        <button type="button" className="underline" onClick={backup}>{t("download")}</button>
      </>}
    </Banner>
  );
}

function downloadCopy(raw: string) {
  const url = URL.createObjectURL(new Blob([raw], { type: "application/json" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "office-recovery.json";
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function StorageRecovery() {
  const t = useTranslations("storageRecovery");
  const error = useStorageStatus((s) => s.error);
  const [more, setMore] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [recoveryError, setRecoveryError] = useState<"downloadError" | "resetError" | null>(null);

  const retry = () => {
    setRecoveryError(null);
    void useStore.persist.rehydrate();
  };

  const downloadBackup = async () => {
    try {
      downloadCopy(await repository.exportBackup());
      setRecoveryError(null);
    } catch {
      setRecoveryError("downloadError");
    }
  };

  const reset = async () => {
    try {
      await repository.clear();
      devicePreferences.clear();
      window.location.reload();
    } catch {
      setRecoveryError("resetError");
    }
  };

  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center px-6 py-12">
      <h1 className="display text-3xl">{t("title")}</h1>
      <p role="alert" className="mt-4 leading-7 text-muted">{error && t(error)}</p>
      <Button onClick={retry} variant="solid" className="mt-6 self-start">{t("retry")}</Button>
      {recoveryError && <p role="alert" className="mt-4 leading-7">{t(recoveryError)}</p>}
      {!more ? (
        <Button onClick={() => setMore(true)} variant="ghost" className="mt-4 self-start">{t("more")}</Button>
      ) : (
        <div className="mt-8 flex flex-col items-start gap-3 border-t border-line pt-6">
          <Button onClick={downloadBackup} variant="soft">{t("download")}</Button>
          {!DEMO_MODE && <p className="text-sm leading-6 text-muted">{t("backupWarning")}</p>}
          {confirmReset ? (
            <>
              <p className="mt-4 leading-7">
                {t(DEMO_MODE ? "confirmDemo" : "confirmAccount")}
              </p>
              <div className="flex flex-wrap gap-3">
                <Button onClick={reset} variant="solid">{t("reset")}</Button>
                <Button onClick={() => setConfirmReset(false)} variant="ghost">{t("cancel")}</Button>
              </div>
            </>
          ) : <Button onClick={() => setConfirmReset(true)} variant="ghost">{t("resetBrowser")}</Button>}
        </div>
      )}
    </main>
  );
}
