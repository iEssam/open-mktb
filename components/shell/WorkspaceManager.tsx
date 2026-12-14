"use client";

import { WorkspaceView } from "./WorkspaceView";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useEffect, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { supabaseBrowser } from "@/lib/supabase/client";
import { canAdministerWorkspace, type Workspace, type WorkspaceMembership, type WorkspaceRole } from "@/lib/workspaces";
import { selectWorkspace } from "./WorkspaceSwitcher";

import type { Invite, Person, WorkspaceAction } from "./WorkspaceView";
import { AVATAR_COLUMNS, profileAvatar, type AvatarSource } from "@/lib/domain/profiles";
import { CodedError, reasonOf } from "@/lib/errors";

async function post<T = { ok: true }>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) {
    const data = await r.json().catch(() => ({})) as { error?: unknown };
    throw new CodedError("request failed", null, typeof data.error === "string" ? data.error : null, r.status);
  }
  return r.json() as Promise<T>;
}

async function loadWorkspace(workspaceId: string, admin: boolean): Promise<{ people: Person[]; invites: Invite[] }> {
  const sb = supabaseBrowser() as unknown as SupabaseClient;
  const { data: members, error } = await sb.from("workspace_members").select("*").eq("workspace_id", workspaceId).eq("status", "active");
  if (error) throw error;
  const ids = (members ?? []).map((m) => m.user_id as string);
  const { data: profiles, error: profileError } = ids.length ? await sb.from("profiles").select(AVATAR_COLUMNS).in("id", ids) : { data: [], error: null };
  if (profileError) throw profileError;
  const byId = new Map((profiles ?? []).map((p) => [p.id as string, p as AvatarSource]));
  const invitations = admin ? await sb.rpc("list_workspace_invitations", { w: workspaceId }) : { data: [], error: null };
  if (invitations.error) throw invitations.error;
  return {
    people: (members ?? []).map((m) => { const p = byId.get(m.user_id); return { ...(m as WorkspaceMembership), name: p?.full_name || m.user_id, avatar: p ? profileAvatar(p) : undefined }; }),
    invites: (invitations.data ?? []) as Invite[],
  };
}

export function WorkspaceManager({ workspaces, selected, userId, embedded }: { workspaces: Workspace[]; selected: string | null; userId: string; embedded?: boolean }) {
  const t = useTranslations("workspaces");
  const [active, setActive] = useState(selected ?? workspaces[0]?.id ?? "");
  const workspace = workspaces.find((w) => w.id === active);
  const role = workspace?.role;
  const admin = canAdministerWorkspace(role);
  const owner = role === "owner";

  const [people, setPeople] = useState<Person[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [link, setLink] = useState("");
  const [pending, setPending] = useState<WorkspaceAction | null>(null);
  const [error, setError] = useState<"" | "loadError" | "requestError" | "lastOwner" | "unavailableError">("");
  const [revision, setRevision] = useState(0);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let stopped = false;
    if (!active) return;
    loadWorkspace(active, admin)
      .then((data) => {
        if (stopped) return;
        setPeople(data.people);
        setInvites(data.invites);
        setLoaded(true);
      })
      .catch(() => !stopped && setError("loadError"));
    return () => {
      stopped = true;
    };
  }, [active, revision, admin]);

  async function run(kind: WorkspaceAction, action: () => Promise<unknown>, navigates = false) {
    if (pending) return;
    setPending(kind);
    setError("");
    try {
      await action();
      if (navigates) return;
      setRevision((n) => n + 1);
    } catch (e) {
      const reason = reasonOf(e);
      setError(reason === "last-owner" ? "lastOwner" : reason === "operation-failed" ? "unavailableError" : "requestError");
    }
    setPending(null);
  }

  const api = `/api/workspaces/${active}`;
  return (
    <WorkspaceView
      embedded={embedded}
      loading={!loaded && !error}
      workspaces={workspaces} active={active} selected={selected} userId={userId} people={people} invites={invites} pending={pending} error={error ? t(error) : ""} link={link}
      onRetryLoad={error === "loadError" ? () => { setError(""); setRevision((n) => n + 1); } : undefined}
      onSwitch={(id) => { if (id === active) return; setActive(id); setPeople([]); setInvites([]); setLoaded(false); setLink(""); setError(""); }}
      onOpen={() => void run("opening", () => selectWorkspace(active, false, undefined, workspace?.name), true)}
      onCreate={(name) => void run("creating", async () => { const created = await post<{ id: string }>("/api/workspaces", { name }); await selectWorkspace(created.id, false, undefined, name); }, true)}
      onRename={(name) => void run("saving", async () => { await post(api, { action: "rename", name }); window.location.reload(); }, true)}
      onInvite={(email, inviteRole) => void run("inviting", async () => { const r = await post<{ link: string }>(`${api}/invitations`, { email, role: owner ? inviteRole : "member" }); setLink(r.link); })}
      onMember={(target, patch: { role?: WorkspaceRole; remove?: boolean }) => void run("saving", async () => {
        await post(api, { action: "member", userId: target, ...patch });
        if (target === userId) window.location.reload();
      }, target === userId)}
      onRevoke={(id) => void run("saving", () => post(api, { action: "revoke", invitationId: id }))}
    />
  );
}
