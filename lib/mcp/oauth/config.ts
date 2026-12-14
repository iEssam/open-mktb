import { SITE_URL } from "../../site";
export const ISSUER = SITE_URL;
export const RESOURCE = `${ISSUER}/api/mcp`;
export const REQUEST_SECONDS = 900, CODE_SECONDS = 120, ACCESS_SECONDS = 3600, REFRESH_SECONDS = 30 * 86400;
export const SCOPES = ["mcp:read", "mcp:write"];
export const metadata = {
  issuer: ISSUER, authorization_endpoint: `${ISSUER}/api/oauth/authorize`, token_endpoint: `${ISSUER}/api/oauth/token`,
  registration_endpoint: `${ISSUER}/api/oauth/register`, revocation_endpoint: `${ISSUER}/api/oauth/revoke`,
  response_types_supported: ["code"], grant_types_supported: ["authorization_code", "refresh_token"],
  code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
  scopes_supported: SCOPES, authorization_response_iss_parameter_supported: true,
};
export const resourceMetadata = { resource: RESOURCE, authorization_servers: [ISSUER], scopes_supported: SCOPES, bearer_methods_supported: ["header"], resource_name: "MKTB" };
