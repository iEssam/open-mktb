"use client";

import { KeyRound, MoreHorizontal, ShieldAlert, ShieldCheck, UserCheck, UserMinus } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Avatar, Card, cx } from "@/components/ui";
import { LoadingStatus } from "@/components/ui/LoadingFeedback";
import { profileAvatar } from "@/lib/domain/profiles";
import type { ProfileRow } from "@/lib/supabase/database.types";
import { MENU_ITEM, MENU_TONE } from "@/components/ui/MenuItem";
import { SURFACE } from "@/components/ui/surface";

export type Account = Pick<ProfileRow, "id" | "email" | "full_name" | "cover" | "avatar" | "active" | "onboarded" | "is_super_admin" | "created_at">;
type Action = "recover" | "reset" | "deactivate" | "reactivate";

const stateOf = (p: Account) =>
  !p.active ? { key: "disabled", color: "var(--red)" } as const : !p.onboarded ? { key: "pending", color: "var(--yellow)" } as const : { key: "active", color: "var(--green)" } as const;

export function AccountsList({ people, meId, busy, onAction }: { people: Account[]; meId: string | null; busy: string | null; onAction: (account: Account, action: Action) => void }) {
  const t = useTranslations("admin");
  if (people.length === 0) return <p className="py-10 text-center text-14 text-muted">{t("empty")}</p>;
  return (
    <Card className="!p-1.5">
      <ul className="divide-y-[0.5px] divide-line">
        {people.map((p) => {
          const state = stateOf(p);
          const manageable = p.id !== meId && !p.is_super_admin;
          return (
            <li key={p.id} className="flex items-center gap-3 px-3 py-3">
              <Avatar member={{ name: p.full_name || p.email, avatar: profileAvatar(p) }} size={40} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="truncate text-15 font-medium">{p.full_name || t("notOnboarded")}</span>
                  {p.id === meId && <span className="text-12 text-faint">{t("you")}</span>}
                  {p.is_super_admin && (
                    <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-11 font-medium" style={{ background: "color-mix(in oklab, var(--blue) 14%, transparent)", color: "var(--blue)" }}>
                      <ShieldCheck size={12} /> {t("superAdmin")}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 text-13 text-muted">
                  <span dir="ltr" className="truncate">{p.email}</span>
                  <span className="inline-flex shrink-0 items-center gap-1.5 text-12" style={{ color: state.color }}>
                    <span className="h-1.5 w-1.5 rounded-full" style={{ background: state.color }} /> {t(state.key)}
                  </span>
                </div>
              </div>
              {manageable && <RowMenu account={p} busy={busy} onAction={onAction} />}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function RowMenu({ account: p, busy, onAction }: { account: Account; busy: string | null; onAction: (account: Account, action: Action) => void }) {
  const t = useTranslations("admin");
  const [open, setOpen] = useState(false);
  const [armed, setArmed] = useState<Action | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) { setOpen(false); setArmed(null); } };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  const live = p.active && p.onboarded;
  const working = busy?.endsWith(`:${p.id}`);
  const item = (action: Action, icon: ReactNode, label: string, danger?: boolean, confirm?: boolean) => (
    <button type="button" key={action} role="menuitem" disabled={busy !== null}
      onClick={() => {
        if (confirm && armed !== action) return setArmed(action);
        setOpen(false); setArmed(null); onAction(p, action);
      }}
      className={cx(MENU_ITEM.admin, danger || armed === action ? MENU_TONE.danger : MENU_TONE.muted)}>
      {icon} {armed === action ? t("confirm") : label}
    </button>
  );
  return (
    <div className="relative shrink-0" ref={ref}>
      <button type="button" disabled={busy !== null} aria-label={working ? t("working") : t("actions", { name: p.full_name || p.email })} aria-haspopup="menu" aria-expanded={open && !busy} onClick={() => setOpen((o) => !o)}
        className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-10 px-1.5 text-xs text-muted transition enabled:hover:bg-surface-2 enabled:hover:text-text">
        {working ? <LoadingStatus label={t("working")} /> : <MoreHorizontal size={18} strokeWidth={1.8} />}
      </button>
      {open && !busy && (
        <div role="menu" className={cx(SURFACE.menu, "absolute end-0 top-full z-raised mt-1 w-60")}>
          {live && item("recover", <KeyRound size={15} strokeWidth={1.75} />, t("recoveryLink"))}
          {live && item("reset", <ShieldAlert size={15} strokeWidth={1.75} />, t("approveReset"), true, true)}
          {p.active
            ? item("deactivate", <UserMinus size={15} strokeWidth={1.75} />, t("deactivate"), true, true)
            : item("reactivate", <UserCheck size={15} strokeWidth={1.75} />, t("reactivate"))}
        </div>
      )}
    </div>
  );
}
