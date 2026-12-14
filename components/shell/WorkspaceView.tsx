"use client";

import { ArrowRight, Check, Copy, Plus, UserMinus } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { useUI } from "@/lib/ui";
import { useTranslations } from "next-intl";
import { Avatar, Button, Card, cx, IconButton, inputCls, Logo, Segmented, Skeleton } from "@/components/ui";
import { LoadingStatus } from "@/components/ui/LoadingFeedback";
import { Select } from "@/components/ui/Select";
import type { Avatar as AvatarShape } from "@/lib/types";
import { canAdministerWorkspace, type Workspace, type WorkspaceMembership, type WorkspaceRole } from "@/lib/workspaces";
import { useTextLimit } from "@/components/ui/useTextLimit";
import { PlacesSettings } from "./PlacesSettings";
import { LocaleSwitcher } from "./LocaleSwitcher";

export type Person = WorkspaceMembership & { name: string; avatar?: AvatarShape };
export type Invite = { id: string; email: string; role: WorkspaceRole; expires_at: string };
export type WorkspaceAction = "opening" | "creating" | "inviting" | "saving";
type Tab = "members" | "places" | "settings";

const mark = (name: string) => [...name.trim()][0]?.toUpperCase() ?? "؟";

export function WorkspaceView(props: {
  workspaces: Workspace[]; active: string; selected: string | null; userId: string; people: Person[]; invites: Invite[];
  pending: WorkspaceAction | null; error: string; link: string;
  onRetryLoad?: () => void;
  onSwitch: (id: string) => void; onOpen: () => void; onCreate: (name: string) => void; onRename: (name: string) => void;
  embedded?: boolean;
  loading?: boolean;
  onInvite: (email: string, role: WorkspaceRole) => void; onMember: (userId: string, patch: { role?: WorkspaceRole; remove?: boolean }) => void; onRevoke: (id: string) => void;
}) {
  const t = useTranslations("workspaces");
  const limits = useTextLimit();
  const { workspaces, active, selected, userId, people, pending, error } = props;
  const busy = pending !== null;
  const workspace = workspaces.find((w) => w.id === active);
  const role = workspace?.role;
  const admin = canAdministerWorkspace(role);
  const owner = role === "owner";
  const [tab, setTab] = useState<Tab>("members");
  const [creating, setCreating] = useState(false);
  const shown = tab === "settings" && !admin ? "members" : tab;
  const Root = props.embedded ? "div" : "main";

  return (
    <Root className={props.embedded ? "space-y-6" : "mx-auto max-w-3xl space-y-8 px-5 py-8"}>
      {!props.embedded && (
        <>
          <header className="flex items-center justify-between">
            <Logo size={22} />
            <div className="flex items-center gap-2"><LocaleSwitcher />{selected && (
              <Link href="/home" className="flex items-center gap-1.5 rounded-legacy-9 px-3 py-1.5 text-13 text-muted transition hover:bg-surface-2 hover:text-text">
                <ArrowRight size={14} strokeWidth={1.75} className="ltr:rotate-180" /> {t("back")}
              </Link>
            )}</div>
          </header>
          <div>
            <div className="eyebrow text-muted">{t("account")}</div>
            <h1 className="display text-36">{t("title")}</h1>
          </div>
        </>
      )}
      {error && <div className="flex flex-wrap items-center gap-2 rounded-12 bg-red/10 px-3.5 py-2.5 text-13 font-medium text-red">
        <span role="alert">{error}</span>
        {props.onRetryLoad && <Button type="button" variant="ghost" disabled={busy} onClick={props.onRetryLoad}>{t("retryLoad")}</Button>}
      </div>}
      {pending === "saving" && <div className="text-sm text-muted"><LoadingStatus label={t("saving")} /></div>}

      <section aria-label={t("yourWorkspaces")}>
        <Card className="!p-1.5">
          {workspaces.length === 0 && <p className="px-3 py-4 text-14 text-muted">{t("empty")}</p>}
          {workspaces.map((w) => (
            <button key={w.id} type="button" disabled={busy} aria-current={w.id === active} onClick={() => props.onSwitch(w.id)}
              className={cx("flex w-full items-center gap-3 rounded-14 px-3 py-2.5 text-start transition", w.id === active ? "bg-surface-2" : "hover:bg-surface-2/60")}>
              <span className="display flex h-9 w-9 shrink-0 items-center justify-center rounded-legacy-11 bg-surface-3 text-16">{mark(w.name)}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-15 font-medium">{w.name}</span>
                <span className="block text-12 text-muted">{t(`roles.${w.role}`)}</span>
              </span>
              {w.id === active && <Check size={16} strokeWidth={2.2} className="text-blue" aria-label={t("selected")} />}
            </button>
          ))}
          <div className={cx(workspaces.length > 0 && "mt-1 border-t-[0.5px] border-line pt-1")}>
            {creating ? (
              <form className="flex gap-2 p-1.5" onSubmit={(e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const name = String(new FormData(e.currentTarget).get("name") ?? "").trim(); if (name && !limits.reject("workspaceName", name)) props.onCreate(name); }}>
                <input name="name" autoFocus dir="auto" aria-label={t("newName")} placeholder={t("workspaceName")} required {...limits.bind("workspaceName")} className={cx(inputCls, "flex-1")} />
                <Button type="submit" variant="solid" disabled={busy} aria-label={pending === "creating" ? t("creating") : undefined}>{pending === "creating" ? <LoadingStatus label={t("creating")} /> : t("create")}</Button>
                <Button type="button" variant="ghost" disabled={busy} onClick={() => setCreating(false)}>{t("cancel")}</Button>
              </form>
            ) : (
              <button type="button" onClick={() => setCreating(true)} className="flex w-full items-center gap-2 rounded-12 px-3 py-2.5 text-14 text-muted transition hover:bg-surface-2/60 hover:text-text">
                <Plus size={16} strokeWidth={1.8} /> {t("newWorkspace")}
              </button>
            )}
          </div>
        </Card>
      </section>

      {workspace && (
        <section aria-label={workspace.name} className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0">
              <div className="eyebrow text-muted">{t(`roles.${workspace.role}`)}</div>
              <h2 className="display truncate text-26">{workspace.name}</h2>
            </div>
            {active !== selected && <Button variant="solid" disabled={busy} aria-label={pending === "opening" ? t("opening") : undefined} onClick={props.onOpen}>{pending === "opening" ? <LoadingStatus label={t("opening")} /> : t("open")}</Button>}
          </div>
          <Segmented label={t("sections")} value={shown} onChange={setTab} options={[
            { value: "members" as Tab, label: t("members"), count: people.length || undefined },
            { value: "places" as Tab, label: t("places") },
            ...(admin ? [{ value: "settings" as Tab, label: t("settings") }] : []),
          ]} />

          {shown === "members" && <MembersCard {...props} admin={admin} owner={owner} role={role!} userId={userId} />}
          {shown === "places" && <Card><PlacesSettings key={active} workspaceId={active} /></Card>}
          {shown === "settings" && admin && <SettingsCard key={workspace.id} name={workspace.name} busy={busy} onRename={props.onRename} />}
        </section>
      )}
    </Root>
  );
}

function MembersCard({ people, invites, pending, link, loading, admin, owner, role, userId, onInvite, onMember, onRevoke }: Parameters<typeof WorkspaceView>[0] & { admin: boolean; owner: boolean; role: WorkspaceRole }) {
  const t = useTranslations("workspaces");
  const busy = pending !== null;
  const tc = useTranslations("confirm");
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<WorkspaceRole>("member");
  const [copied, setCopied] = useState(false);
  useEffect(() => { if (link) { setCopied(false); setEmail(""); } }, [link]);
  return (
    <Card className="space-y-5">
      {admin && (
        <div className="space-y-3">
          <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); onInvite(email, inviteRole); }}>
            <input type="email" dir="ltr" aria-label={t("inviteEmail")} placeholder="name@example.com" value={email} onChange={(e) => setEmail(e.target.value)} required className={cx(inputCls, "min-w-0 flex-1 basis-56 text-start")} />
            {owner && (
              <div className="w-32"><Select aria-label={t("inviteRole")} value={inviteRole} onChange={(v) => setInviteRole(v as WorkspaceRole)} options={(["member", "admin"] as WorkspaceRole[]).map((r) => ({ value: r, label: t(`roles.${r}`) }))} /></div>
            )}
            <Button type="submit" variant="solid" disabled={busy || !email} aria-label={pending === "inviting" ? t("inviting") : undefined}>{pending === "inviting" ? <LoadingStatus label={t("inviting")} /> : t("invite")}</Button>
          </form>
          {link && (
            <div className="space-y-2 rounded-14 bg-surface-2 p-3">
              <div className="flex gap-2">
                <input readOnly aria-label={t("inviteLink")} value={link} dir="ltr" onFocus={(e) => e.currentTarget.select()} className={cx(inputCls, "min-w-0 flex-1 !text-12")} />
                <Button onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true))}>
                  {copied ? <Check size={15} strokeWidth={2} /> : <Copy size={15} strokeWidth={1.75} />} {copied ? t("copied") : t("copy")}
                </Button>
              </div>
              <p className="text-12 text-muted">{t("inviteHint")}</p>
            </div>
          )}
        </div>
      )}
      <ul className={cx("divide-y-[0.5px] divide-line", admin && "border-t-[0.5px] border-line pt-1")}>
        {loading && [0, 1, 2].map((i) => (
          <li key={i} role={i === 0 ? "status" : undefined} aria-label={i === 0 ? t("loading") : undefined} className="flex items-center gap-3 py-2.5">
            <Skeleton className="size-[34px] rounded-full" /><Skeleton className="h-3.5 w-36" /><span className="flex-1" /><Skeleton className="h-9 w-32" />
          </li>
        ))}
        {people.map((p) => {
          const canRemove = owner || (role === "admin" && p.role === "member" && p.user_id !== userId);
          return (
            <li key={p.user_id} className="flex items-center gap-3 py-2.5">
              <Avatar member={{ name: p.name, avatar: p.avatar ?? { kind: "monogram", pattern: "plain", color: "blue", seed: p.user_id, photo: null } }} size={34} />
              <span className="flex min-w-0 flex-1 items-baseline gap-2"><span className="truncate text-15 leading-8">{p.name}</span>{p.user_id === userId && <span className="shrink-0 text-12 text-faint">{t("you")}</span>}</span>
              {owner ? (
                <div className={cx("w-32", busy && "pointer-events-none opacity-60")}><Select aria-label={t("memberRole", { name: p.name })} className="!h-9 !py-0 !text-13" value={p.role} onChange={(v) => onMember(p.user_id, { role: v as WorkspaceRole })} options={(["owner", "admin", "member"] as WorkspaceRole[]).map((r) => ({ value: r, label: t(`roles.${r}`) }))} /></div>
              ) : <span className="text-13 text-muted">{t(`roles.${p.role}`)}</span>}
              {canRemove ? (
                <IconButton aria-label={t("removeMember", { name: p.name })} disabled={busy} className="hover:!bg-red/10 hover:!text-red" onClick={() => {
                  useUI.getState().ask({ title: tc("removeMemberTitle"), body: t("removeConfirm"), confirmLabel: tc("remove"), danger: true, onConfirm: () => onMember(p.user_id, { remove: true }) });
                }}><UserMinus size={16} strokeWidth={1.75} /></IconButton>
              ) : <span className="w-9 shrink-0" />}
            </li>
          );
        })}
      </ul>
      {admin && invites.length > 0 && (
        <div>
          <div className="eyebrow mb-1 text-muted">{t("pendingInvites")}</div>
          <ul className="divide-y-[0.5px] divide-line">
            {invites.map((i) => (
              <li key={i.id} className="flex items-center gap-3 py-2.5">
                <span className="min-w-0 flex-1 truncate text-14"><bdi dir="ltr">{i.email}</bdi></span>
                <span className="text-13 text-muted">{t(`roles.${i.role}`)}</span>
                <Button variant="ghost" className="!h-8" disabled={busy || (i.role === "admin" && !owner)} onClick={() => onRevoke(i.id)}>{t("cancel")}</Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

function SettingsCard({ name, busy, onRename }: { name: string; busy: boolean; onRename: (name: string) => void }) {
  const t = useTranslations("workspaces");
  const limits = useTextLimit();
  const [value, setValue] = useState(name);
  return (
    <Card>
      <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (!limits.reject("workspaceName", value.trim())) onRename(value); }}>
        <label htmlFor="workspace-name" className="text-13 font-medium">{t("workspaceName")}</label>
        <div className="flex gap-2">
          <input id="workspace-name" dir="auto" value={value} onChange={(e) => setValue(e.target.value)} required {...limits.bind("workspaceName")} className={cx(inputCls, "flex-1")} />
          <Button type="submit" variant="solid" disabled={busy || !value.trim() || value.trim() === name}>{t("save")}</Button>
        </div>
      </form>
    </Card>
  );
}
