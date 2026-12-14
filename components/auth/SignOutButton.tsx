"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { LoadingStatus } from "@/components/ui/LoadingFeedback";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStore } from "@/lib/store";
import { flushPendingSaves } from "@/lib/store/persistence";
import { useSyncStatus } from "@/lib/data/supabase/status";
import { disableDevicePush } from "@/lib/push/client";
import { useUI } from "@/lib/ui";

export function SignOutButton() {
  const t = useTranslations("shell");
  const tc = useTranslations("confirm");
  const sync = useTranslations("sync");
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <div className="relative">
      <button type="button" disabled={pending} aria-label={pending ? tc("signingOut") : undefined}
        onClick={async () => {
          if (useSyncStatus.getState().deletedTaskDrafts.length) {
            useUI.getState().say(sync("draftsLeaveBlocked"));
            return;
          }
          setPending(true);
          setFailed(false);
          try {
            await flushPendingSaves(5000, true);
            await disableDevicePush().catch(() => undefined);
            const { error } = await supabaseBrowser().auth.signOut();
            if (error) throw error;
            useStore.getState().signOut();
            router.replace("/login");
            router.refresh();
          } catch {
            setFailed(true);
            setPending(false);
          }
        }}
        className="rounded-legacy-9 px-3 py-1.5 text-muted transition enabled:hover:bg-surface-2 enabled:hover:text-text"
      >
        {pending ? <LoadingStatus label={tc("signingOut")} /> : t("signOut")}
      </button>
      {failed && <p role="alert" className="absolute end-0 top-full z-raised w-56 rounded-12 bg-surface p-3 text-sm text-red shadow-card">{tc("signOutError")}</p>}
    </div>
  );
}
