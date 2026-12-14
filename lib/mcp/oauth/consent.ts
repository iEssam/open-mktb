import "server-only";
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import type Provider from "oidc-provider";
import { getProvider } from "./provider";
import { storage } from "./adapter";
import { RESOURCE, SCOPES } from "./config";
import { sha256 } from "./crypto";
import type { Access } from "./store";

function requestContext(cookie: string, issuer: string) {
  const req = new IncomingMessage(new Socket());
  req.method = "POST"; req.url = "/oauth/consent";
  req.headers = { cookie, host: new URL(issuer).host, "x-forwarded-proto": new URL(issuer).protocol.slice(0, -1) };
  return { req, res: new ServerResponse(req) };
}
export function consentService(provider: Provider, backend = storage) {
  async function details(id: string, cookie: string) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(id)) throw new Error("Invalid interaction");
    const { req, res } = requestContext(cookie, provider.issuer);
    const interaction = await provider.interactionDetails(req, res);
    if (interaction.uid !== id || interaction.result) throw new Error("Invalid interaction");
    return interaction;
  }
  return {
    async pending(id: string, cookie: string) {
      return backend.transaction(async () => {
        const interaction = await details(id, cookie);
        const client = await provider.Client.find(String(interaction.params.client_id));
        return { name: client?.clientName ?? "", redirect_uri: String(interaction.params.redirect_uri) };
      });
    },
    async decide(id: string, cookie: string, userId: string, access: Access, approve: boolean) {
      return backend.transaction(async tx => {
        await tx.unsafe("select hash from mcp.provider_records where model='Interaction' and hash=$1 for update", [sha256(id)]);
        const interaction = await details(id, cookie);
        const { req, res } = requestContext(cookie, provider.issuer);
        if (!approve) return provider.interactionResult(req, res, { error: "access_denied", error_description: "The person denied access." }, { mergeWithLastSubmission: false });
        const clientId = String(interaction.params.client_id);
        await tx.unsafe("insert into mcp.grants(user_id,client_id,access) values($1,$2,$3) on conflict(user_id,client_id) do update set access=excluded.access,updated_at=now()", [userId, clientId, access]);
        const grant = new provider.Grant({ accountId: userId, clientId });
        grant.addOIDCScope(access === "write" ? SCOPES : ["mcp:read"]);
        grant.addResourceScope(RESOURCE, access === "write" ? SCOPES : ["mcp:read"]);
        if (access === "read") { grant.rejectResourceScope(RESOURCE, "mcp:write"); grant.rejectOIDCScope("mcp:write"); }
        const grantId = await grant.save();
        return provider.interactionResult(req, res, { login: { accountId: userId, remember: false }, consent: { grantId } }, { mergeWithLastSubmission: false });
      });
    },
  };
}
export const consent = () => consentService(getProvider());
