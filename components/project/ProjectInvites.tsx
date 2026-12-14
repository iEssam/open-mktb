"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Avatar, Button, Card, cx, inputCls } from "@/components/ui";
import { acceptJoinCode, cancelInvitation, confirmAddedWhenReady, createInvitationCode, inviteMember, nextStep, type Invitation } from "@/lib/crypto/inviteFlow";
import { InviteSteps, CodeField, TurnChip } from "@/components/invites/parts";
import { isOpen, useInvites } from "@/lib/invites/store";
import { useSyncStatus } from "@/lib/data/supabase/status";
import { useStore } from "@/lib/store";
import type { Project } from "@/lib/types";
import { inviteFailure, inviteFailureNeedsSecurity, type InviteFailure } from "@/lib/crypto/inviteErrors";

export function ProjectInvites({ project, meId }: { project: Project; meId: string }) {
  const t = useTranslations("projectInvites");
  const flowError = useTranslations("inviteFlowErrors");
  const codeError = useTranslations("inviteCodeErrors");
  const members = useStore((s) => s.members);
  const toggleProjectMember = useStore((s) => s.toggleProjectMember);
  const projects = useStore((s) => s.projects);
  const items = useInvites((s) => s.items);
  const refresh = useInvites((s) => s.refresh);
  const [error, setError] = useState<InviteFailure | null>(null);
  const [busy, setBusy] = useState(false);
  const mine = useMemo(() => items.filter((i) => i.project_id === project.id && (isOpen(i) || i.status === "joined" || i.status === "declined")), [items, project.id]);
  const busyIds = new Set(mine.filter(isOpen).map((i) => i.invitee_id));
  const candidates = members.filter((m) => !project.memberIds.includes(m.id) && !busyIds.has(m.id));
  const nameOf = (id: string) => members.find((m) => m.id === id)?.name ?? t("member");

  useEffect(() => { void refresh(); }, [refresh]);
  const invite = async (inviteeId: string) => {
    setBusy(true); setError(null);
    try { await inviteMember(project.id, inviteeId); await refresh(); }
    catch (e) { setError(inviteFailure(e)); }
    finally { setBusy(false); }
  };

  return (
    <Card className="space-y-3 !p-4">
      <p className="text-13 leading-6 text-muted">{t("help")}</p>
      {error && <p role="alert" className="text-13 text-red">{error.kind === "code" ? codeError(error.code) : flowError(error.code)}</p>}
      {mine.map((inv) => <InviteRow key={inv.id} inv={inv} project={project} meId={meId} name={nameOf(inv.invitee_id)}
        member={members.find((m) => m.id === inv.invitee_id)} onChanged={refresh}
        addMember={() => { if (!project.memberIds.includes(inv.invitee_id)) toggleProjectMember(project.id, inv.invitee_id); }} allProjects={projects} />)}
      {candidates.length > 0 && (
        <div>
          <div className="eyebrow mb-2 text-muted">{t("choosePerson")}</div>
          <div className="flex flex-wrap gap-2">
            {candidates.map((m) => (
              <button key={m.id} type="button" disabled={busy} onClick={() => void invite(m.id)} className="flex items-center gap-2 rounded-legacy-11 bg-surface-2 py-1 ps-1 pe-3 text-13 transition hover:bg-surface-3 disabled:opacity-50">
                <Avatar member={m} size={26} /> {m.name} +
              </button>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}

function InviteRow({ inv, project, meId, name, member, onChanged, addMember, allProjects }: {
  inv: Invitation; project: Project; meId: string; name: string; member?: Parameters<typeof Avatar>[0]["member"]; onChanged: () => Promise<void>; addMember: () => void; allProjects: Project[];
}) {
  const t = useTranslations("projectInvites");
  const flowError = useTranslations("inviteFlowErrors");
  const codeError = useTranslations("inviteCodeErrors");
  const syncText = useTranslations("sync");
  const [code, setCode] = useState("");
  const [paste, setPaste] = useState("");
  const [error, setError] = useState<InviteFailure | {kind:"confirmation"; failure?: InviteFailure} | null>(null);
  const [phase, setPhase] = useState<"idle" | "verifying" | "saving">("idle");
  const running = useRef(false);
  const abort = useRef<AbortController | null>(null);
  const syncError = useSyncStatus((s) => s.error);
  const syncKind = useSyncStatus((s) => s.kind ?? "generic");
  const busy = phase !== "idle";
  const step = nextStep(inv, meId);
  useEffect(() => () => abort.current?.abort(), []);
  const needsCode = inv.status === "invited" || inv.status === "accepted";

  const makeCode = useCallback(async () => {
    setError(null);
    try { setCode(await createInvitationCode(meId, inv, project.name)); }
    catch (e) { setCode(""); setError(inviteFailure(e)); }
  }, [meId, inv, project.name]);
  useEffect(() => { if (inv.status === "invited") void makeCode(); }, [inv.status, makeCode]);

  const verify = async () => {
    if (running.current) return;
    running.current = true; setError(null); setPhase("verifying");
    const controller = abort.current = new AbortController();
    try {
      await acceptJoinCode(meId, inv, paste, allProjects);
      addMember();
      setPhase("saving");
      const result = await confirmAddedWhenReady(inv, { signal: controller.signal });
      if (result.ok) { setPaste(""); await onChanged(); }
      else if (result.reason !== "aborted") setError({kind:"confirmation", failure:result.failure});
    } catch (e) { setError(inviteFailure(e)); }
    finally { running.current = false; setPhase("idle"); }
  };

  const line =
    inv.status === "invited" ? { mine: false, text: t("waiting", {name}), hint: t("sendCodeHelp") }
    : inv.status === "accepted" && phase === "verifying" ? { mine: false, text: t("verifying"), hint: t("verifyingHelp", {name}) }
    : inv.status === "accepted" && phase === "saving" ? { mine: false, text: t("saving"), hint: t("savingHelp", {name}) }
    : inv.status === "accepted" ? { mine: true, text: t("yourTurn"), hint: t("pasteJoinHelp", {name}) }
    : inv.status === "added" ? { mine: false, text: t("waiting", {name}), hint: t("addedHelp") }
    : inv.status === "joined" ? { mine: false, text: t("complete"), hint: t("joinedHelp", {name}) }
    : { mine: false, text: t("declined"), hint: t("declinedHelp", {name}) };

  if (inv.status === "joined" || inv.status === "declined") {
    return (
      <div className="flex items-center gap-3 rounded-12 bg-surface-2/60 px-3 py-2 hairline">
        {member && <Avatar member={member} size={26} />}
        <div className="min-w-0 flex-1 truncate text-13"><span className="font-medium">{name}</span> <span className="text-muted">· {line.hint}</span></div>
        <TurnChip mine={false} text={line.text} />
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-16 bg-surface-2/60 p-3.5 hairline">
      <div className="flex items-center gap-3">
        {member && <Avatar member={member} size={34} />}
        <div className="min-w-0 flex-1">
          <div className="truncate text-15 font-medium">{name}</div>
          <div className="text-12 text-muted">{line.hint}</div>
        </div>
        <TurnChip mine={step.mine} text={line.text} />
      </div>
      <InviteSteps status={inv.status} />
      {inv.status === "invited" && (code ? <CodeField label={t("inviteCode")} code={code} /> : !error && <p className="text-12 text-muted">{t("preparingCode")}</p>)}
      {inv.status === "accepted" && (
        <div className="space-y-2">
          <textarea rows={2} dir="ltr" value={paste} readOnly={busy} onChange={(e) => setPaste(e.target.value)} placeholder={t("pasteJoin")} aria-label={t("joinCode")} className={cx(inputCls, "resize-none text-start font-mono !text-12", busy && "opacity-60")} />
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="solid" disabled={busy || !paste.trim()} onClick={() => void verify()} aria-busy={busy}>
              {t(phase === "verifying" ? "verifyingCode" : phase === "saving" ? "savingMembership" : error ? "retry" : "verifyAdd")}
            </Button>
            {phase === "saving" && syncError && <span role="status" className="text-12 leading-5 text-yellow">{syncText(syncKind)}</span>}
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="text-13 leading-6 text-red">
          {error.kind === "confirmation" ? error.failure ? t("confirmationRejected", {detail:error.failure.kind === "code" ? codeError(error.failure.code) : flowError(error.failure.code)}) : t("confirmationTimeout") : error.kind === "code" ? codeError(error.code) : flowError(error.code)}{(error.kind === "confirmation" ? error.failure && inviteFailureNeedsSecurity(error.failure) : inviteFailureNeedsSecurity(error)) && <> <Link href="/security" className="underline">{t("openSecurity")}</Link></>}
        </p>
      )}
      {needsCode && !busy && <div className="flex gap-2">
        {inv.status === "invited" && <Button variant="ghost" className="!h-8" onClick={() => void makeCode()}>{t("regenerate")}</Button>}
        <Button variant="ghost" className="!h-8 hover:!text-red" onClick={() => { void cancelInvitation(inv.id).then(onChanged).catch((e) => setError(inviteFailure(e))); }}>{t("cancelInvitation")}</Button>
      </div>}
    </div>
  );
}
