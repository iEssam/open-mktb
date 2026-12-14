"use client";

import { AnimatePresence, motion } from "motion/react";
import { Check, ChevronDown, Settings2 } from "lucide-react";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { cx } from "@/components/ui";
import { repository } from "@/lib/data";
import { unbindSupabaseWorkspace } from "@/lib/data/supabase";
import { useSyncStatus } from "@/lib/data/supabase/status";
import { transitionWorkspace } from "@/lib/data/workspaceSwitch";
import { useStore } from "@/lib/store";
import { cancelPendingPersistence, flushPendingSaves } from "@/lib/store/persistence";
import type { Workspace } from "@/lib/workspaces";
import { LeavingCurtain, noteArrival, type Leaving } from "./WorkspaceTransition";
import { WorkspaceBadge } from "./WorkspaceBadge";
import { EASE } from "@/lib/design/tokens";
import { MENU_ITEM } from "@/components/ui/MenuItem";
import { SURFACE } from "@/components/ui/surface";

export const WorkspaceContext = createContext<{ workspace: Workspace; workspaces: Workspace[]; platformAdmin: boolean } | null>(null);
export const useWorkspaces = () => useContext(WorkspaceContext);

async function leaveWorkspace(select: () => Promise<void>, destination: string, save: boolean, onSaved?: () => void, arriving?: string) {
  document.documentElement.inert = true;
  try {
    if (save) await flushPendingSaves(5000, true);
    if (useSyncStatus.getState().deletedTaskDrafts.length) throw new Error("Unresolved task drafts");
    await transitionWorkspace({
      cancelPending: cancelPendingPersistence,
      snapshot: () => useStore.getState(),
      save: async (snapshot) => { if (save) await repository.save(snapshot); onSaved?.(); },
      select,
      detach: unbindSupabaseWorkspace,
      navigate: () => { if (arriving) noteArrival(arriving); window.location.assign(destination); },
    });
  } catch (error) {
    document.documentElement.inert = false;
    throw error;
  }
}

export function selectWorkspace(id: string, save = true, onSaved?: () => void, name?: string) {
  return leaveWorkspace(async () => {
    const response = await fetch("/api/workspaces", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ workspaceId: id }) });
    if (!response.ok) throw new Error("workspace-select-failed");
  }, "/home", save, onSaved, name);
}

export function WorkspaceMenu() {
  const router = useRouter();
  const t = useTranslations("shell");
  const ctx = useWorkspaces();
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState<Leaving>(null);
  const busy = !!leaving;
  const [error, setError] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  if (!ctx) return null;
  const { workspace, workspaces } = ctx;

  const go = async (to: Workspace, action: (onSaved: () => void) => Promise<void>) => {
    setOpen(false);
    setError(false);
    setLeaving({ from: { id: workspace.id, name: workspace.name }, to: { id: to.id, name: to.name }, phase: "saving" });
    try {
      await action(() => setLeaving((l) => (l ? { ...l, phase: "moving" } : l)));
    } catch {
      setLeaving(null);
      setError(true);
    }
  };

  return (
    <div className="relative min-w-0" ref={ref}>
      <button
        type="button"
        disabled={busy}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex h-10 w-full min-w-0 max-w-[12rem] items-center gap-1.5 rounded-10 px-2.5 text-legacy-0.8438 lg:h-9 text-muted transition hover:bg-surface-2 hover:text-text disabled:opacity-50"
      >
        <WorkspaceBadge id={workspace.id} />
        <span className="truncate font-medium text-text">{workspace.name}</span>
        <ChevronDown size={14} strokeWidth={1.75} className="shrink-0" />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16, ease: EASE.outQuint }}
            className={cx(SURFACE.menu, "absolute start-0 top-full z-dropdown mt-2 w-64")}
          >
            <div className="px-3 pt-1.5 pb-0.5 text-legacy-0.7 text-faint">{t("workspaces")}</div>
            {workspaces.map((w) => {
              const on = w.id === workspace.id;
              return (
                <button
                  key={w.id}
                  role="menuitemradio"
                  aria-checked={on}
                  onClick={() => (on ? setOpen(false) : void go(w, (saved) => selectWorkspace(w.id, true, saved, w.name)))}
                  className={cx(MENU_ITEM.workspace, on ? "font-medium text-text" : "text-muted hover:text-text")}
                >
                  <WorkspaceBadge id={w.id} />
                  <span className="flex-1 truncate text-start">{w.name}</span>
                  {on && <Check size={14} strokeWidth={2.2} className="text-blue" />}
                </button>
              );
            })}
            <div className="mx-2 my-1 h-px bg-line" />
            <button
              role="menuitem"
              onClick={() => { setOpen(false); router.push("/settings?tab=admin"); }}
              className={MENU_ITEM.link}
            >
              <Settings2 size={15} strokeWidth={1.75} /> {t("manageWorkspaces")}
            </button>
          </motion.div>
        )}
      </AnimatePresence>
      <LeavingCurtain leaving={leaving} />
      {error && (
        <p role="alert" className="absolute start-0 top-full mt-1 w-64 text-12 text-red">
          {t("workspaceSwitchError")}
        </p>
      )}
    </div>
  );
}
