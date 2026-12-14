import "server-only";
import { cookies } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseServer } from "./server";
import { listWorkspaces, WORKSPACE_COOKIE } from "../workspaces";

export async function workspaceSession() {
  const sb = await supabaseServer() as unknown as SupabaseClient;
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return null;
  const { data: profile, error } = await sb.from("profiles").select("*").eq("id", user.id).single();
  if (error || !profile?.active) return null;
  const workspaces = await listWorkspaces(sb, user.id);
  const requested = (await cookies()).get(WORKSPACE_COOKIE)?.value;
  const selected = workspaces.find(w => w.id === requested) ?? workspaces[0] ?? null;
  return { sb, user, profile, workspaces, selected };
}
