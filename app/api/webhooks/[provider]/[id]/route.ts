import { createHash } from "node:crypto";
import { json } from "@/lib/supabase/guard";
import { isUuid } from "@/lib/domain/ids";
import { providerAdapter } from "@/lib/integrations/providers";
import { integrationDatabase } from "@/lib/integrations/server/connections";
import { integrationConfigured, openIntegrationSecret } from "@/lib/integrations/server/secrets";
import type { IntegrationConnection } from "@/lib/integrations/core/types";
import { ProviderEventError } from "@/lib/integrations/core/errors";
import { codeOf } from "@/lib/errors";

export const runtime = "nodejs";
const MAX_BODY = 512 * 1024;
export async function POST(req: Request, ctx: { params: Promise<{ provider: string; id: string }> }) {
  const { provider, id } = await ctx.params;
  const adapter = providerAdapter(provider);
  if (!adapter || !isUuid(id)) return json({ error: "not-found" }, 404);
  if (!integrationConfigured()) return json({ error: "integration-not-configured" }, 503);
  if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) return json({ error: "invalid-content-type" }, 415);
  try {
    const db = integrationDatabase();
    const { data, error } = await db.rpc("integration_webhook_credentials", { p_id: id });
    if (error) return json({ error: "integration-unavailable" }, 503);
    if (!data || data.provider !== provider) return json({ error: "unauthorized" }, 401);
    const connection = data as IntegrationConnection & { ciphertext: string };
    const reader = req.body?.getReader(); if (!reader) return json({ error: "empty-body" }, 400);
    const chunks: Uint8Array[] = []; let size = 0;
    while (true) {
      const { value, done } = await reader.read(); if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY) { await reader.cancel(); return json({ error: "payload-too-large" }, 413); }
      chunks.push(value);
    }
    const body = Buffer.concat(chunks).toString("utf8");
    const secret = openIntegrationSecret(connection.ciphertext, id, provider);
    if (!adapter.verify(req.headers, body, secret, connection.auth_mode)) return json({ error: "invalid-webhook-authentication" }, 401);
    let payload: unknown;
    try { payload = JSON.parse(body); } catch { return json({ error: "invalid-json" }, 400); }
    let event;
    try { event = adapter.normalize(payload, connection, new Date().toISOString(), req.headers); }
    catch (error) {
      if (error instanceof ProviderEventError && error.reason === "repository-mismatch") return json({ ok: true, outcome: "ignored" });
      return json({ error: "invalid-provider-event" }, 400);
    }
    const { data: outcome, error: receiveError } = await db.rpc("receive_integration_event", {
      p_id: id, p_version: connection.credential_version, p_delivery: adapter.deliveryId(req.headers, body),
      p_digest: createHash("sha256").update(body).digest("hex"), p_event: event,
    });
    if (!receiveError) return json({ ok: true, outcome });
    const code = codeOf(receiveError);
    if (code === "PT409") return json({ error: "connection-changed" }, 409);
    if (code?.startsWith("22")) return json({ error: "invalid-provider-event" }, 400);
    return json({ error: "event-not-committed" }, 503);
  } catch {
    return json({ error: "integration-unavailable" }, 503);
  }
}
