"use client";
import { Lock } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { cx } from "@/components/ui";
import { IntentLink } from "@/components/ui/IntentLink";
import type { Invitation } from "@/lib/crypto/inviteFlow";
import { inviteStore } from "@/lib/crypto/keystore";
import { useInvites } from "@/lib/invites/store";
import { inviteBadge, invitationOpened } from "@/lib/invites/view";

export function useInviteName(inv: Pick<Invitation, "id" | "status">, userId: string | null | undefined): string | null {
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    if (!userId || inv.status === "invited") { setName(null); return; }
    let live = true;
    void inviteStore.load(userId, inv.id).then((r) => live && setName(r?.name || null)).catch(() => live && setName(null));
    return () => { live = false; };
  }, [inv.id, inv.status, userId]);
  return name;
}

export function InviteEntry({ inv, userId, active, className }: { inv: Invitation; userId: string; active?: boolean; className?: string }) {
  const t = useTranslations("invite");
  const name = useInviteName(inv, userId);
  const openedHere = useInvites((s) => !!s.opened[inv.id]);
  const [openedBefore, setOpenedBefore] = useState(false);
  useEffect(() => { setOpenedBefore(invitationOpened({ workspaceId: inv.workspace_id, userId, inviteId: inv.id })); }, [inv.workspace_id, inv.id, userId]);
  const badge = inviteBadge(inv, openedHere || openedBefore || !!active);
  return (
    <IntentLink
      href={`/projects/${inv.project_id}`}
      aria-label={`${name ?? t("encryptedProject")} — ${t(badge.key)}`}
      className={cx(
        "flex items-center gap-3 rounded-10 px-2.5 py-1.5 text-14 transition",
        active ? "bg-surface-2 text-text" : "text-muted hover:text-text",
        badge.glow && "invite-glow",
        className,
      )}
    >
      <span className="grid size-[22px] shrink-0 place-items-center rounded-legacy-7 bg-blue/15 text-blue"><Lock size={12} strokeWidth={2} /></span>
      <span className="min-w-0 flex-1 truncate">{name ?? t("encryptedProject")}</span>
      <span className={cx("shrink-0 rounded-full px-1.5 py-px text-10 font-medium", badge.glow ? "bg-blue/15 text-blue" : "bg-surface-2 text-muted")}>{t(badge.key)}</span>
    </IntentLink>
  );
}
