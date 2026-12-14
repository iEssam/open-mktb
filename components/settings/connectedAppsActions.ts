"use server";

import { supabaseServer } from "@/lib/supabase/server";
import { store } from "@/lib/mcp/oauth/store";

async function identity() {
  if (process.env.MCP_ENABLED !== "1") throw new Error("Not found");
  const sb = await supabaseServer();
  const { data: { user }, error } = await sb.auth.getUser();
  if (error || !user) throw new Error("Sign in is required.");
  return user.id;
}
export async function listConnectedApps() { return store.apps(await identity()); }
export async function setAppAccess(clientId: string, access: "read" | "write") {
  if (typeof clientId !== "string" || !["read", "write"].includes(access)) throw new Error("Invalid access");
  await store.setAccess(await identity(), clientId, access);
}
export async function disconnectApp(clientId: string) {
  if (typeof clientId !== "string") throw new Error("Invalid client");
  await store.disconnect(await identity(), clientId);
}
