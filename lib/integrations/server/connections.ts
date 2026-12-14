import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { json } from "@/lib/supabase/guard";
import { isUuid } from "@/lib/domain/ids";
import { externalId, repositoryLocation } from "../core/validation";
import type { IntegrationConnection } from "../core/types";
import { integrationConfigured, sealIntegrationSecret } from "./secrets";

export const integrationDatabase = () => supabaseAdmin() as unknown as SupabaseClient;

export async function saveConnection(sb: SupabaseClient, body: Record<string, unknown>, existing?: IntegrationConnection) {
  if (!integrationConfigured()) return json({ error: "integration-key-not-configured" }, 503);
  const projectId = existing?.project_id ?? body.projectId;
  const location = existing ? { baseUrl: existing.base_url, path: existing.repository_path } : repositoryLocation(body.repositoryUrl);
  const repositoryId = existing?.repository_id ?? externalId(body.repositoryId);
  const provider = existing?.provider ?? body.provider ?? "gitlab";
  const mode = provider === "github" ? "signing" : body.authMode ?? existing?.auth_mode ?? "signing";
  if (!isUuid(projectId) || !location || !repositoryId || !["gitlab", "github"].includes(String(provider)) || !["signing", "secret"].includes(String(mode))) return json({ error: "invalid-connection" }, 400);
  if (body.expectedVersion !== undefined && body.expectedVersion !== existing?.credential_version) return json({ error: "connection-changed" }, 409);
  const token = body.token;
  if (token !== undefined && token !== "" && (typeof token !== "string" || token.length > 512 ||
    (provider === "github" ? !/^[\x21-\x7e]{32,512}$/.test(token) : mode === "signing" ? !/^whsec_[A-Za-z0-9+/]{40,}={0,2}$/.test(token) : !/^[A-Za-z0-9_+/=.\-]{32,512}$/.test(token)))) return json({ error: "invalid-webhook-token" }, 400);
  const id = existing?.id ?? randomUUID();
  const ciphertext = typeof token === "string" && token ? sealIntegrationSecret(token, id, String(provider)) : null;
  const { data, error } = await sb.rpc("configure_integration", {
    p_id: id, p_project: projectId, p_provider: provider, p_base: location.baseUrl, p_repository: repositoryId,
    p_path: location.path, p_mode: mode, p_secret: ciphertext, p_version: existing?.credential_version ?? 0,
    p_enabled: typeof body.enabled === "boolean" ? body.enabled : existing?.enabled ?? true,
    p_review: typeof body.autoReview === "boolean" ? body.autoReview : existing?.auto_review ?? true,
    p_done: typeof body.autoDone === "boolean" ? body.autoDone : existing?.auto_done ?? true,
  });
  if (error) {
    if (error.code === "23505") return json({ error: "repository-already-connected" }, 400);
    if (error.code === "PT409") return json({ error: "connection-changed" }, 409);
    if (error.code === "42501") return json({ error: "forbidden" }, 403);
    return json({ error: "connection-save-failed" }, error.code?.startsWith("22") ? 400 : 503);
  }
  return json({ connection: data });
}
