import "server-only";
import { verifyDirectorySignature, type DeviceDirectory } from "@/lib/crypto/deviceAuthority";
import { recoveryMessage, rootTransitionMessage, verifyText } from "@/lib/crypto/identity";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { failure, json } from "@/lib/supabase/guard";
import { isDefinitiveRejection } from "@/lib/crypto/operationErrors";
import { reasonOf } from "@/lib/errors";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isText = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length < 4096;
const invalid = () => json({ error: { message: "invalid-request", code: "22023" } }, 400);
export async function commitDirectoryRequest(req: Request, userId: string) {
  try {
    const body = (await req.json().catch(() => null)) as { operationId?: unknown; expectedRoot?: unknown; expectedDirectory?: unknown; payload?: any } | null;
    const p = body?.payload;
    if (!body || typeof body.operationId !== "string" || !UUID.test(body.operationId) || !p || typeof p !== "object") return invalid();
    if ((body.expectedRoot !== null && !isText(body.expectedRoot)) || (body.expectedDirectory !== null && !isText(body.expectedDirectory))) return invalid();
    if (!isText(p.root) || !isText(p.recoveryPublic) || !isText(p.recoverySignature) || !isText(p.wrappedRecovery) || !p.directory) return invalid();

    const reject = (message: string) => json({ error: { message, code: "P0001" } }, 400);
    try {
      verifyDirectorySignature(p.directory as DeviceDirectory, userId, p.root);
    } catch {
      return reject("Invalid directory signature");
    }
    if (!verifyText(p.root, recoveryMessage(userId, p.recoveryPublic), p.recoverySignature)) return reject("Invalid recovery key signature");

    const { data: prior } = await (supabaseAdmin() as unknown as SupabaseClient).from("user_keys").select("identity_public_key, directory").eq("user_id", userId).maybeSingle();
    if (prior && prior.identity_public_key !== p.root && !prior.directory) {
      if (!isText(p.rootTransition) || !verifyText(prior.identity_public_key, rootTransitionMessage(userId, prior.identity_public_key, p.root), p.rootTransition)) return reject("Replacing the identity requires proof of the current identity");
    }

    const { data: result, error } = await supabaseAdmin().rpc("commit_device_directory_verified" as never, {
      acting_user: userId, operation_id: body.operationId, expected_root: body.expectedRoot, expected_directory: body.expectedDirectory, payload: p,
    } as never);
    if (error) {
      const status = !isDefinitiveRejection(error) ? 502 : error.code === "PT409" ? 409 : 400;
      return json({ error: { message: error.message, code: error.code, ...(reasonOf(error) ? { reason: reasonOf(error) } : {}) } }, status);
    }
    return json({ result });
  } catch (e) {
    return failure(e);
  }
}
