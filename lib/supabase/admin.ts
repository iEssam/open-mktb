import { backendUrl } from "./endpoint";
import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

export class AdminNotConfigured extends Error {
  constructor() {
    super("SUPABASE_SECRET_KEY is not set");
  }
}

export function supabaseAdmin() {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) throw new AdminNotConfigured();
  return createClient<Database>(backendUrl(), key, { auth: { persistSession: false, autoRefreshToken: false } });
}
