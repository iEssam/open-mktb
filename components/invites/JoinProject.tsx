"use client";
import { motion } from "motion/react";
import { Lock, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Button, Card, cx, inputCls } from "@/components/ui";
import { LoadingStatus } from "@/components/ui/LoadingFeedback";
import { acceptInvitationCode, createJoinCode, declineInvitation, nextStep, type Invitation } from "@/lib/crypto/inviteFlow";
import { inviteFailure, inviteFailureNeedsNewInvitation, inviteFailureNeedsSecurity, type InviteFailure } from "@/lib/crypto/inviteErrors";
import { inviteStore, type InviteRecord } from "@/lib/crypto/keystore";
import { finishJoinOnce, useInvites } from "@/lib/invites/store";
import { joinPhase, markJoinScreenShown, type JoinPhase } from "@/lib/invites/view";
import { useStore } from "@/lib/store";
import { CodeField, InviteSteps, TurnChip } from "./parts";

const draftKey = (id: string) => `mktb-invite-draft:${id}`;
const readDraft = (id: string) => { try { return sessionStorage.getItem(draftKey(id)) ?? ""; } catch { return ""; } };
const writeDraft = (id: string, v: string) => { try { if (v) sessionStorage.setItem(draftKey(id), v); else sessionStorage.removeItem(draftKey(id)); } catch {   } };

export function JoinProject({ inv, userId, projectUnlocked }: { inv: Invitation; userId: string; projectUnlocked: boolean }) {
  const t = useTranslations("invite");
  const codeError = useTranslations("inviteCodeErrors");
  const flowError = useTranslations("inviteFlowErrors");
  const members = useStore((s) => s.members);
  const refresh = useInvites((s) => s.refresh);
  const note = useInvites((s) => s.joinNotes[inv.id]);
  const refreshFailed = useInvites((s) => !!s.error);
  const inviter = members.find((m) => m.id === inv.inviter_id)?.name ?? t("supervisor");
  const [record, setRecord] = useState<InviteRecord | null | undefined>(undefined);
  const [code, setCode] = useState(() => readDraft(inv.id));
  const [join, setJoin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<InviteFailure | null>(null);

  const loadRecord = useCallback(async () => {
    try { setRecord(await inviteStore.load(userId, inv.id)); } catch { setRecord(null); }
  }, [userId, inv.id]);
  useEffect(() => { void loadRecord(); }, [loadRecord, inv.status]);
  useEffect(() => {
    markJoinScreenShown({ workspaceId: inv.workspace_id, userId, inviteId: inv.id });
    useInvites.getState().markOpened(inv.id);
  }, [inv.workspace_id, userId, inv.id]);

  const phase: JoinPhase | "loading" = record === undefined && inv.status !== "invited" ? "loading" : joinPhase(inv, { hasRecord: !!record, note, projectUnlocked });

  useEffect(() => {
    if (phase !== "send-join") return;
    let live = true;
    createJoinCode(userId, inv).then((c) => live && (setJoin(c), setError(null))).catch((e) => live && setError(inviteFailure(e)));
    return () => { live = false; };
  }, [phase, inv, userId, t]);

  const accept = async () => {
    setBusy(true); setError(null);
    try {
      await acceptInvitationCode(userId, inv, code);
      setCode(""); writeDraft(inv.id, "");
      await loadRecord(); await refresh();
    } catch (e) {
      setError(inviteFailure(e));
    } finally { setBusy(false); }
  };
  const decline = async () => {
    setBusy(true);
    try { await declineInvitation(inv.id); writeDraft(inv.id, ""); await refresh(); }
    catch (e) { setError(inviteFailure(e)); }
    finally { setBusy(false); }
  };
  const retry = async () => {
    setBusy(true); setError(null);
    try { await finishJoinOnce(userId, inv, t("joinedToast")); } finally { setBusy(false); }
  };

  const name = record?.name || t("encryptedProject");
  const step = nextStep(inv, userId);
  const turn = phase === "gone" || phase === "loading" ? null
    : phase === "paste" || phase === "failed" ? { mine: true, text: t("yourTurn") }
    : phase === "send-join" ? { mine: step.mine, text: t("waitingFor", {name: inviter}) }
    : { mine: false, text: t("openingProject") };
  const action: Record<JoinPhase | "loading", string> = {
    loading: t("loading"),
    paste: inv.status === "invited"
      ? t("pasteFirst", {name: inviter})
      : t("pasteAgain", {name: inviter}),
    "send-join": t("sendJoin", {name: inviter}),
    opening: t("opening", {name: inviter}),
    failed: t("failed"),
    ready: t("ready"),
    gone: t("goneHelp"),
  };
  const failure = error || (phase === "failed" ? note : null);
  const shownError = failure ? failure.kind === "code" ? codeError(failure.code) : flowError(failure.code) : "";

  return (
    <div className="mx-auto max-w-2xl space-y-4 pt-4">
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="relative overflow-hidden rounded-32 bg-surface-2 px-6 pt-6 pb-5 sm:px-8">
        <LockedIllustration />
        <div className="relative flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="eyebrow text-muted">{phase === "gone" ? t("gone") : t("invitedBy", {name: inviter})}</div>
            <h1 className="display mt-1 flex items-center gap-3 text-32 sm:text-38">
              <span className="grid size-11 shrink-0 place-items-center rounded-14 bg-blue/15 text-blue"><Lock size={22} strokeWidth={1.8} /></span>
              <span className="truncate">{name}</span>
            </h1>
          </div>
          {turn && <TurnChip mine={turn.mine} text={turn.text} />}
        </div>
        {phase !== "gone" && <div className="relative mt-5"><InviteSteps status={inv.status} /></div>}
      </motion.div>

      <Card className="space-y-3.5">
        <p className="text-15 leading-7" aria-live="polite">{action[phase]}</p>

        {phase === "paste" && (
          <div className="space-y-2">
            <textarea rows={3} dir="ltr" value={code} onChange={(e) => { setCode(e.target.value); writeDraft(inv.id, e.target.value); }} placeholder={t("pasteCode")} aria-label={t("inviteCode")}
              className={cx(inputCls, "resize-none text-start font-mono !text-12", error?.kind === "code" && "!border-red/60")} />
            <div className="flex gap-2">
              <Button variant="solid" disabled={busy || !code.trim()} onClick={() => void accept()}>{t(busy ? "verifying" : "verifyAccept")}</Button>
              {inv.status === "invited" && <Button variant="ghost" disabled={busy} onClick={() => void decline()}>{t("decline")}</Button>}
            </div>
          </div>
        )}

        {phase === "send-join" && (join ? <CodeField label={t("joinCode")} code={join} /> : !error && <p className="text-13 text-muted">{t("preparingCode")}</p>)}

        {(phase === "opening" || phase === "loading") && (
          <div className="text-13 text-muted"><LoadingStatus label={t("autoChecking")} /></div>
        )}

        {shownError && (
          <div role="alert" className="space-y-2 rounded-12 bg-red/10 px-3.5 py-2.5 text-13 leading-6 text-red">
            <p>{shownError}{error?.kind === "code" && ` ${t("retryCodeHelp", {name: inviter})}`}</p>
            <div className="flex flex-wrap gap-2">
              {failure && inviteFailureNeedsSecurity(failure) && <Link href="/security"><Button variant="soft">{t("openSecurity")}</Button></Link>}
              {phase === "failed" && <Button variant="soft" disabled={busy} aria-label={busy ? t("retrying") : undefined} onClick={() => void retry()}>{busy ? <LoadingStatus label={t("retrying")} /> : <><RefreshCw size={14} aria-hidden /> {t("retry")}</>}</Button>}
              {phase === "failed" && failure && inviteFailureNeedsNewInvitation(failure) && <Button variant="ghost" disabled={busy} onClick={() => void decline()}>{t("declineInvitation")}</Button>}
            </div>
          </div>
        )}

        {refreshFailed && phase !== "gone" && (
          <p className="text-12 text-muted">{t("refreshFailed")}</p>
        )}
        {phase === "gone" && <Link href="/home"><Button variant="soft">{t("backHome")}</Button></Link>}
      </Card>
    </div>
  );
}

function LockedIllustration() {
  return (
    <div aria-hidden className="mk-cipher pointer-events-none absolute inset-0 overflow-hidden font-mono text-11 leading-5 tracking-[0.3em] text-faint/40 select-none" dir="ltr">
      {Array.from({ length: 8 }, (_, i) => <div key={i} className="whitespace-nowrap">{"a3F9+e1/0Cd7=B2f#8E4%".repeat(4).slice(i * 3)}</div>)}
    </div>
  );
}
