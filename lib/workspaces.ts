import type { SupabaseClient } from "@supabase/supabase-js";
import { profileToMember } from "./domain/profiles";
import { parseOverride, parseSchedule } from "./presence";
import type { Member } from "./types";

export type WorkspaceRole = "owner" | "admin" | "member";
export type Workspace = { id: string; name: string; is_default: boolean; role: WorkspaceRole };
export type WorkspaceMembership = { workspace_id: string; user_id: string; role: WorkspaceRole; status: "active" | "removed"; title: string; capacity: number; work_status: string };

export const WORKSPACE_COOKIE = "mktb-workspace";

export const canAdministerWorkspace = (role: WorkspaceRole | undefined) => role === "owner" || role === "admin";

export async function listWorkspaces(sb: SupabaseClient, userId: string): Promise<Workspace[]> {
  const [{ data: workspaces, error }, { data: memberships, error: memberError }] = await Promise.all([
    sb.from("workspaces").select("id,name,is_default").order("created_at").order("id"),
    sb.from("workspace_members").select("workspace_id,role").eq("user_id", userId).eq("status", "active"),
  ]);
  if (error || memberError) throw new Error("Unable to load workspaces");
  const roles = new Map((memberships ?? []).map((m) => [m.workspace_id as string, m.role as WorkspaceRole]));
  return (workspaces ?? []).flatMap((w) => {
    const role = roles.get(w.id);
    return role ? [{ ...w, role } as Workspace] : [];
  });
}

const MEMBER_PROFILE_COLUMNS = "id, full_name, bio, cover, avatar, capacity, work_status, title, active, onboarded";

export async function loadWorkspaceMembers(sb: SupabaseClient, workspaceId: string): Promise<Member[]> {
  const { data: memberships, error } = await sb.from("workspace_members").select("user_id,title,capacity,work_status,work_schedule,status_override,status_override_until").eq("workspace_id", workspaceId).eq("status", "active");
  if (error) throw new Error("Unable to load workspace members");
  const byUser = new Map((memberships ?? []).map((m) => [m.user_id as string, m]));
  if (!byUser.size) return [];
  const { data: profiles, error: profileError } = await sb.from("profiles").select(MEMBER_PROFILE_COLUMNS).in("id", [...byUser.keys()]);
  if (profileError) throw new Error("Unable to load workspace profiles");
  return (profiles ?? [])
    .filter((p) => p.active && p.onboarded)
    .map((p) => {
      const m = byUser.get(p.id)!;
      return { ...profileToMember({ ...p, title: m.title, capacity: m.capacity, work_status: m.work_status }), schedule: parseSchedule(m.work_schedule), override: parseOverride(m.status_override, m.status_override_until) };
    });
}
