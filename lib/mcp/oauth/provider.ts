import { createPrivateKey, hkdfSync } from "node:crypto";
import { EventEmitter } from "node:events";
import Provider, { errors, interactionPolicy, type Configuration } from "oidc-provider";
import { storage, oauthKey } from "./adapter";
import { randomToken, secretMatches } from "./crypto";
import { validRedirectUri } from "./redirects";
import { ISSUER, RESOURCE, SCOPES, REQUEST_SECONDS, CODE_SECONDS, ACCESS_SECONDS, REFRESH_SECONDS } from "./config";

export function createProvider(backend = storage, cookieKey = process.env.MCP_OAUTH_SECRET, issuer = ISSUER) {
  if (!cookieKey || !/^[A-Za-z0-9_-]{43}$/.test(cookieKey)) throw new Error("MCP_OAUTH_SECRET is not configured.");
  const seed = Buffer.from(hkdfSync("sha256", Buffer.from(cookieKey, "base64url"), "mktb-oauth", "signing", 32));
  const signingKey = createPrivateKey({ key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), seed]), format: "der", type: "pkcs8" }).export({ format: "jwk" });
  const policy = interactionPolicy.base();
  policy.get("consent")!.checks.add(new interactionPolicy.Check("mktb_consent", "Consent is required", ctx => !ctx.oidc.result?.consent));
  const config: Configuration = {
    adapter: backend.adapter,
    jwks: { keys: [{ ...signingKey, alg: "EdDSA", use: "sig" }] },
    scopes: SCOPES,
    extraParams: {
      scope: (_ctx, value) => { if (value?.split(" ").some(s => !SCOPES.includes(s))) throw new errors.InvalidScope("Only MCP scopes are supported", value); },
      state: (_ctx, value) => { if (value && value.length > 1000) throw new errors.InvalidRequest("state is too long"); },
    },
    claims: {},
    responseTypes: ["code"],
    clientAuthMethods: ["none", "client_secret_basic", "client_secret_post"],
    clientDefaults: { token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], id_token_signed_response_alg: "EdDSA" },
    enabledJWA: { idTokenSigningAlgValues: ["EdDSA"] },
    allowOmittingSingleRegisteredRedirectUri: false,
    pkce: { required: () => true },
    formats: { bitsOfOpaqueRandomness: 256 },
    cookies: { keys: [cookieKey], names: { session: "mktb_oauth_session", interaction: "mktb_oauth_interaction", resume: "mktb_oauth_resume" }, long: { signed: true, httpOnly: true, sameSite: "lax", secure: issuer.startsWith("https:") }, short: { signed: true, httpOnly: true, sameSite: "lax", secure: issuer.startsWith("https:") } },
    routes: { authorization: "/api/oauth/authorize", token: "/api/oauth/token", registration: "/api/oauth/register", revocation: "/api/oauth/revoke", jwks: "/api/oauth/jwks" },
    interactions: { policy, url: (_ctx, interaction) => `${issuer}/oauth/consent?request=${interaction.uid}` },
    features: {
      devInteractions: { enabled: false }, userinfo: { enabled: false }, rpInitiatedLogout: { enabled: false },
      dPoP: { enabled: false }, pushedAuthorizationRequests: { enabled: false },
      requestObjects: { enabled: false }, registrationManagement: { enabled: false },
      registration: { enabled: true, issueRegistrationAccessToken: false, idFactory: () => `mcpc_${randomToken().slice(0, 22)}`, secretFactory: () => randomToken("mcpcs_") },
      revocation: { enabled: true, allowedPolicy: (_ctx, client, token) => client.clientId === token.clientId },
      resourceIndicators: { enabled: true, defaultResource: () => RESOURCE, useGrantedResource: () => true, getResourceServerInfo: (_ctx, resource) => {
        if (resource !== RESOURCE) throw new errors.InvalidTarget();
        return { scope: SCOPES.join(" "), audience: RESOURCE, accessTokenFormat: "opaque", accessTokenTTL: ACCESS_SECONDS };
      } },
    },
    ttl: { AuthorizationCode: CODE_SECONDS, AccessToken: ACCESS_SECONDS, RefreshToken: REFRESH_SECONDS, Grant: REFRESH_SECONDS + ACCESS_SECONDS, Interaction: REQUEST_SECONDS, Session: REQUEST_SECONDS },
    issueRefreshToken: (_ctx, client) => client.grantTypeAllowed("refresh_token"),
    rotateRefreshToken: true,
    expiresWithSession: () => false,
    revokeGrantPolicy: () => true,
    findAccount: (_ctx, accountId) => ({ accountId, claims: async () => ({ sub: accountId }) }),
    clientBasedCORS: () => true,
    extraClientMetadata: { properties: ["mktb_policy"], validator: (_ctx, _key, _value, metadata) => {
      if (!metadata.redirect_uris?.length || metadata.redirect_uris.length > 10 || !metadata.redirect_uris.every(uri => uri.length <= 2048 && validRedirectUri(uri))) throw new errors.InvalidClientMetadata("Invalid redirect URI");
      if (metadata.client_uri && (!validRedirectUri(metadata.client_uri) || !metadata.client_uri.startsWith("https://") || metadata.client_uri.length > 500)) throw new errors.InvalidClientMetadata("client_uri must be HTTPS");
      metadata.client_name = metadata.client_name?.trim().slice(0, 100) || "Unnamed app";
      if (metadata.jwks_uri || metadata.jwks || metadata.request_uris || metadata.scope?.split(" ").some(s => !SCOPES.includes(s))) throw new errors.InvalidClientMetadata("Unsupported metadata");
    } },
    renderError: (ctx, out) => { ctx.type = "application/json"; ctx.body = out; },
  };
  const provider = new Provider(issuer, config);
  provider.proxy = true;
  provider.Client.prototype.compareClientSecret = async function(actual) {
    return backend.transaction(async tx => {
      const [row] = await tx.unsafe("select secret_hash from mcp.clients where id=$1", [this.clientId]);
      return !!row?.secret_hash && secretMatches(actual, row.secret_hash as Uint8Array);
    });
  };
  provider.on("server_error", () => { console.error("MCP OAuth provider error"); });
  EventEmitter.prototype.on.call(provider, "error", () => { console.error("MCP OAuth request failed"); });
  return provider;
}
let instance: Provider | undefined;
export function getProvider() { oauthKey(); return instance ??= createProvider(); }
