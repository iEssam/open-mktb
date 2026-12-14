"use client";

import { MotionConfig } from "motion/react";
import { useEffect, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useStore } from "@/lib/store";
import { DEMO_MODE } from "@/lib/mode";
import { demoNeedsLocalizing, localizeDemo } from "@/lib/data/demo";
import { useStorageStatus } from "@/lib/storage";
import { StorageRecovery, StorageWarning } from "./StorageRecovery";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { LoadingScreen } from "@/components/ui/LoadingFeedback";
import { supabaseBrowser } from "@/lib/supabase/client";

export function Providers({ children }: { children: ReactNode }) {
  const t = useTranslations("shell");
  const locale = useLocale();
  const theme = useStore((s) => s.theme);
  const error = useStorageStatus((s) => s.error);
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    if (DEMO_MODE) return;
    const { data } = supabaseBrowser().auth.onAuthStateChange((event, session) => {
      const current = useStore.getState().currentUserId;
      if (event === "SIGNED_OUT" || (current && session?.user.id && current !== session.user.id)) useStore.getState().signOut();
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    const unsubscribe = useStore.persist.onFinishHydration(() => setHydrated(true));
    if (useStore.persist.hasHydrated()) setHydrated(true);
    else if (DEMO_MODE) void useStore.persist.rehydrate();
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!DEMO_MODE || !hydrated) return;
    const state = useStore.getState();
    if (demoNeedsLocalizing(state, locale)) useStore.setState(localizeDemo(state, locale));
  }, [hydrated, locale]);

  useEffect(() => {
    if (hydrated) document.documentElement.dataset.theme = theme;
  }, [hydrated, theme]);

  if (DEMO_MODE) {
    if (error) return <StorageRecovery />;
    if (!hydrated) return <LoadingScreen label={t("loadingData")} />;
  }
  return <MotionConfig reducedMotion="user"><StorageWarning />{children}<ConfirmDialog /></MotionConfig>;
}
