"use client";

import { Lock, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Button, Empty } from "@/components/ui";
import { LoadingStatus } from "@/components/ui/LoadingFeedback";
import { useCrypto } from "@/lib/crypto/useCrypto";
import { projectLockReason, type LockReason } from "@/lib/crypto/setupFlow";
import { RECHECK_GRANTS, REFRESH_DATA } from "@/lib/data/supabase";
import { useStore } from "@/lib/store";
import type { Project } from "@/lib/types";

export function LockedProject({ project }: { project?: Pick<Project, "id" | "rotationRequired" | "supervisorIds"> }) {
  const t = useTranslations("lockedProject");
  const cryptoError = useTranslations("cryptoErrors");
  const status = useCrypto((s) => s.status);
  const refresh = useCrypto((s) => s.refresh);
  const userId = useStore((s) => s.currentUserId);
  const [reason, setReason] = useState<LockReason | null>(null);
  const [checking, setChecking] = useState(false);

  const check = useCallback(async () => {
    if (!userId || !project) return;
    setChecking(true);
    try {
      const next = await projectLockReason(userId, project.id, !!project.rotationRequired, useCrypto.getState().status === "ready");
      setReason(next);
      if (next.kind === "loading") window.dispatchEvent(new Event(REFRESH_DATA));
    }
    catch { setReason(null); }
    finally { setChecking(false); }
  }, [userId, project]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    if (status === "loading") return;
    void check();
    const t = setInterval(() => void check(), reason?.kind === "loading" ? 3000 : 15000);
    return () => clearInterval(t);
  }, [status, check, reason?.kind]);

  const supervisor = !!userId && !!project?.supervisorIds.includes(userId);
  const kind = status !== "ready" ? "device" : reason?.kind;
  const copy: Record<string, { text: string; action?: "security" | "retry" }> = {
    device: { text: t("device"), action: "security" },
    "project-code": { text: t("projectCode"), action: "security" },
    rotation: { text: supervisor ? t("rotationSupervisor") : t("rotationMember"), action: supervisor ? "security" : "retry" },
    "grant-rejected": { text: t("grantRejected", { reason: reason?.kind === "grant-rejected" ? reason.reasonCode ? cryptoError(reason.reasonCode) : reason.reason : "" }), action: "security" },
    loading: { text: t("opening") },
    "no-key": { text: t("noKey"), action: "retry" },
  };
  const state = kind ? copy[kind] : { text: t("checkingDevice") };

  return (
    <div className="space-y-4 pt-2">
      <Empty icon={Lock} title={t("title")} text={state.text} />
      <div className="flex justify-center gap-2">
        {state.action === "security" && (
          <Link href="/security"><Button variant="solid">{t("openSecurity")}</Button></Link>
        )}
        {state.action === "retry" && (
          <Button variant="soft" disabled={checking} aria-label={checking ? t("checking") : undefined} onClick={() => { window.dispatchEvent(new Event(RECHECK_GRANTS)); void check(); }}>
            {checking ? <LoadingStatus label={t("checking")} /> : <><RefreshCw size={15} aria-hidden /> {t("checkNow")}</>}
          </Button>
        )}
      </div>
    </div>
  );
}
