import type { SupabaseClient } from "@supabase/supabase-js";
import { isUuid } from "../domain/ids";

export async function claimsUserId(supabase: SupabaseClient): Promise<string | null> {
  const { data, error } = await supabase.auth.getClaims();
  const sub = data?.claims?.sub;
  return error || !isUuid(sub) ? null : sub;
}
