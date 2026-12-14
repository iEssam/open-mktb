"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslations, useLocale } from "next-intl";
import { useStore } from "@/lib/store";
import { useStorageStatus } from "@/lib/storage";
import Link from "next/link";
import { useIdentityAlerts } from "@/lib/crypto/runtime";
import { repository } from "@/lib/data";
import { loadRetryDelay, useLoadState } from "@/lib/data/loadState";
import type { RemoteHost } from "@/lib/data/repository";
import { flushPendingSaves } from "@/lib/store/persistence";
import { WorkspaceContext } from "./WorkspaceSwitcher";
import type { Workspace } from "@/lib/workspaces";
import { bindWorkspace } from "@/lib/data/account";
import { bindSupabaseWorkspace } from "@/lib/data/supabase";
import { SAVE_SESSION_REQUIRED, useSyncStatus } from "@/lib/data/supabase/status";
import type { Member } from "@/lib/types";
import { StorageRecovery } from "./StorageRecovery";
import { ArrivalCurtain } from "./WorkspaceTransition";
import { ShellPreview } from "./ShellPreview";
import { Banner } from "@/components/ui/Banner";

export function WorkspaceProvider({ children, userId, members, isAdmin, workspace, workspaces, platformAdmin = false, hour = 9 }: { children: ReactNode; userId: string; members: Member[]; isAdmin: boolean; workspace: Workspace; workspaces: Workspace[]; platformAdmin?: boolean; hour?: number }) {
  const t = useTranslations("sync");
  const [ready, setReady] = useState(false);
  const [retrying,setRetrying]=useState(false);
  const currentUserId = useStore((s) => s.currentUserId);
  const error = useStorageStatus((s) => s.error);
  const syncError = useSyncStatus((s) => s.saveSessionBlocked ? SAVE_SESSION_REQUIRED : s.error);
  const syncKind = useSyncStatus((s) => s.saveSessionBlocked ? "sessionRequired" : s.kind ?? "generic");
  const deletedTaskDrafts = useSyncStatus((s) => s.deletedTaskDrafts);
  const sprintConflict = useSyncStatus((s) => s.sprintConflict);
  const overlaps = useSyncStatus((s) => s.overlaps);
  const locale = useLocale();
  const identityAlerts = useIdentityAlerts((s) => s.userIds.length);
  const latest = useRef({ members, isAdmin });
  const retryLoad = useRef<(() => void) | null>(null);
  latest.current = { members, isAdmin };

  useEffect(() => {
    setReady(false);
    useLoadState.getState().set("idle");
    performance.mark("office:workspace-start");
    bindSupabaseWorkspace(userId, workspace.id, workspace.is_default);
    bindWorkspace(userId);
    const unsubscribe = useStore.persist.onFinishHydration(() => {
      useStore.getState().attachAccount(userId, latest.current.members, latest.current.isAdmin);
      performance.mark("office:workspace-ready");
      setReady(true);
    });
    void useStore.persist.rehydrate();
    return unsubscribe;
  }, [userId, workspace.id, workspace.is_default]);

  useEffect(() => {
    if (!ready) return;
    const host: RemoteHost = { getLocal: () => useStore.getState(), apply: (patch) => useStore.setState(patch) };
    let cancelled = false, running = false, attempt = 0;
    let detach: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    useLoadState.getState().set("core");
    const run = async () => {
      if (cancelled || running || detach) return;
      if (timer) { clearTimeout(timer); timer = undefined; }
      running = true;
      try {
        if (repository.loadRest) await repository.loadRest(host);
        else useLoadState.getState().set("full");
      } catch (e) {
        running = false;
        if (cancelled) return;
        console.warn("[sync] Failed to finish loading data", e);
        timer = setTimeout(() => void run(), loadRetryDelay(attempt++));
        return;
      }
      running = false;
      if (!cancelled) { detach = repository.subscribe?.(host); retryLoad.current = null; }
    };
    retryLoad.current = () => void run();
    const online = () => void run();
    window.addEventListener("online", online);
    void run();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      window.removeEventListener("online", online);
      retryLoad.current = null;
      detach?.();
    };
  }, [ready, userId, workspace.id]);

  const workspaceContext = useMemo(() => ({ workspace, workspaces, platformAdmin }), [workspace, workspaces, platformAdmin]);

  const membersKey = useMemo(() => JSON.stringify(members), [members]);
  useEffect(() => {
    if (ready) useStore.setState({ members: latest.current.members, isAdmin: latest.current.isAdmin });
  }, [ready, membersKey, isAdmin]);

  useEffect(() => {
    if (!deletedTaskDrafts.length) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [deletedTaskDrafts.length]);

  if (error) return <StorageRecovery />;
  const shown = ready && currentUserId === userId;
  const arrival = <ArrivalCurtain ready={shown} workspaceId={workspace.id} />;
  if (!shown) return <>{arrival}<ShellPreview name={members.find((m) => m.id === userId)?.name ?? ""} hour={hour} /></>;
  const downloadDrafts = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(deletedTaskDrafts, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "mktb-task-drafts.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <>
      {arrival}
      {syncError && (
        <Banner role="alert" tone="danger" placement="top">
          <span>{t(syncKind)}</span>
          {syncError && <button type="button" className="underline" disabled={retrying} onClick={async()=>{
            setRetrying(true);
            retryLoad.current?.();
            // Send the queued edits through the save queue, so a successful retry also clears it.
            try {await flushPendingSaves(5000, true);}
            catch { /* The sync banner keeps the error and the unsaved edits stay queued. */ }
            finally {setRetrying(false);}
          }}>{t(retrying ? "saving" : "retrySave")}</button>}
          {syncError && (identityAlerts>0 || syncKind === "verification") && <Link href={identityAlerts>0 ? "/security" : "/projects"} className="underline">{t(identityAlerts>0 ? "reviewFingerprint" : "openProject")}</Link>}
        </Banner>
      )}
      {(sprintConflict || overlaps.length > 0) && (
        <Banner role="status" tone="warning" placement="inline">
          {sprintConflict && <span>{t("sprintConflict")}</span>}
          {overlaps.length > 0 && <span>{t("overlappingEdits", { count: overlaps.length, tasks: new Intl.ListFormat(locale, { style: "short", type: "conjunction" }).format(overlaps) })}</span>}
          <button type="button" className="underline" onClick={() => useSyncStatus.getState().dismissOverlaps()}>{t("dismissOverlaps")}</button>
        </Banner>
      )}
      {deletedTaskDrafts.length > 0 && (
        <Banner role="alert" tone="warning" placement="inline">
          <span>{t("deletedDrafts", { count: deletedTaskDrafts.length })}</span>
          <button type="button" className="underline" onClick={downloadDrafts}>{t("downloadDrafts")}</button>
          <button type="button" className="underline" onClick={() => useSyncStatus.getState().dismissDeletedTaskDrafts()}>{t("dismissDrafts")}</button>
        </Banner>
      )}
      {identityAlerts > 0 && !syncError && (
        <Banner role="alert" tone="warning" placement="top">
          <span>{t("identityChanged")}</span>
          <Link href="/security" className="underline">
            {t("reviewFingerprint")}
          </Link>
        </Banner>
      )}
      <WorkspaceContext.Provider value={workspaceContext}>{children}</WorkspaceContext.Provider>
    </>
  );
}
