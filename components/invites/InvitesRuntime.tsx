"use client";
import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { finishJoinOnce, useInvites } from "@/lib/invites/store";
import { resetInvitationCache } from "@/lib/crypto/inviteFlow";
import { isOpen } from "@/lib/invites/view";
import { useMe } from "@/lib/store";

const ACTIVE_POLL_MS = 5000, IDLE_POLL_MS = 30_000;

export function InvitesRuntime() {
  const me = useMe();
  const openedMessage = useTranslations("invite")("joinedToast");
  useEffect(() => {
    if (!me) return;
    let stopped = false, running = false;
    const tick = async () => {
      if (running || document.visibilityState !== "visible") return;
      running = true;
      try {
        await useInvites.getState().refresh();
        for (const inv of useInvites.getState().items) {
          if (stopped) break;
          if (inv.invitee_id !== me.id || (inv.status !== "accepted" && inv.status !== "added")) continue;
          await finishJoinOnce(me.id, inv, openedMessage);
        }
      } finally { running = false; }
    };
    // Poll fast only while an invitation is in flight; otherwise check rarely (tab focus also refreshes).
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      if (stopped) return;
      const active = useInvites.getState().items.some(isOpen);
      timer = setTimeout(() => void tick().finally(schedule), active ? ACTIVE_POLL_MS : IDLE_POLL_MS);
    };
    void tick().finally(schedule);
    const wake = () => void tick();
    document.addEventListener("visibilitychange", wake);
    return () => { stopped = true; clearTimeout(timer); resetInvitationCache(); document.removeEventListener("visibilitychange", wake); };
  }, [me, openedMessage]);
  return null;
}
