"use server";

import { redirect, notFound } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import { consent } from "@/lib/mcp/oauth/consent";
import { headers } from "next/headers";

export async function decide(formData: FormData) {
  if (process.env.MCP_ENABLED !== "1") notFound();
  const id = String(formData.get("request") ?? "");
  if (!/^[A-Za-z0-9_-]{43}$/.test(id)) redirect("/oauth/consent?error=1");
  const sb = await supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/oauth/consent?request=${id}`)}`);
  const { data: profile } = await sb.from("profiles").select("active").eq("id", user.id).single();
  if (!profile?.active) redirect(`/oauth/consent?request=${id}&error=1`);
  let target: string | null = null;
  try {
    target = await consent().decide(id, (await headers()).get("cookie") ?? "", user.id, formData.get("allow_write") === "on" ? "write" : "read", formData.get("decision") === "approve");
  } catch {   }
  redirect(target ?? `/oauth/consent?request=${id}&error=1`);
}
