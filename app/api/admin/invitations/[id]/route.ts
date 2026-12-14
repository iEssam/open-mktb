import { json } from "@/lib/supabase/guard";

export function DELETE() {
  return json({ error: "use-workspace-management" }, 410);
}
