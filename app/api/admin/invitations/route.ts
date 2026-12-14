import { json } from "@/lib/supabase/guard";

export function POST() {
  return json({ error: "use-workspace-management" }, 410);
}
