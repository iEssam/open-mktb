"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { DEMO_MODE } from "@/lib/mode";
import { useMe, useStore } from "@/lib/store";
import { flushPendingSaves } from "@/lib/store/persistence";
import { useSyncStatus } from "@/lib/data/supabase/status";
import { supabaseBrowser } from "@/lib/supabase/client";
import { browserDeviceStore } from "@/lib/crypto/keystore";
import { disableDevicePush } from "@/lib/push/client";
import { useUI } from "@/lib/ui";

export function useAccountActions() {
  const t = useTranslations("shell");
  const tc = useTranslations("confirm");
  const sync = useTranslations("sync");
  const me = useMe()!;
  const router = useRouter();
  const signOutLocal = useStore((s) => s.signOut);

  const signOutNow = async () => {
    if (DEMO_MODE) { signOutLocal(); return router.replace("/"); }
    await flushPendingSaves(5000, true);
    await disableDevicePush().catch(() => undefined);
    const { error } = await supabaseBrowser().auth.signOut();
    if (error) throw error;
    signOutLocal();
    router.replace("/login");
    router.refresh();
  };

  const draftsBlockLeaving = () => {
    if (!useSyncStatus.getState().deletedTaskDrafts.length) return false;
    useUI.getState().say(sync("draftsLeaveBlocked"));
    return true;
  };

  const signOut = () => !draftsBlockLeaving() && useUI.getState().ask({
    title: tc(DEMO_MODE ? "switchAccountTitle" : "signOutTitle"),
    confirmLabel: t(DEMO_MODE ? "switchAccount" : "signOut"),
    pendingLabel: DEMO_MODE ? undefined : tc("signingOut"),
    errorLabel: tc("signOutError"),
    onConfirm: signOutNow,
  });

  const forgetDevice = () => !draftsBlockLeaving() && useUI.getState().ask({
    title: tc("forgetTitle"), body: t("forgetConfirm"), confirmLabel: tc("forget"), danger: true,
    pendingLabel: tc("forgetting"), errorLabel: tc("forgetError"), onConfirm: forgetNow,
  });

  const forgetNow = async () => {
    await flushPendingSaves(5000, true);
    await browserDeviceStore.clear(me.id);
    await disableDevicePush().catch(() => undefined);
    const { error } = await supabaseBrowser().auth.signOut();
    if (error) throw error;
    signOutLocal();
    router.replace("/login");
    router.refresh();
  };

  return { signOut, forgetDevice };
}
