import { supabaseAdmin } from "@/lib/supabase/admin";
import { failure, json, rejectCrossSite, requireSuperAdmin } from "@/lib/supabase/guard";
import { codedError, reasonOf } from "@/lib/errors";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: Request) {
  const blocked = rejectCrossSite(req);
  if (blocked) return blocked;
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;
  try {
    const body = (await req.json().catch(() => null)) as { userId?: unknown } | null;
    if (!body || typeof body.userId !== "string" || !UUID.test(body.userId)) return json({ error: "invalid-request" }, 400);
    if (body.userId === guard.userId) return json({ error: "cannot-approve-self" }, 403);
    const { data, error } = await supabaseAdmin().rpc("approve_identity_reset" as never, { p_approver: guard.userId, p_target: body.userId } as never);
    if (error) {
      if (reasonOf(error) === "no_encryption_account") return json({ error: "no-encryption-account" }, 409);
      throw codedError(error);
    }
    return json({ expiresAt: data });
  } catch (e) {
    return failure(e);
  }
}
