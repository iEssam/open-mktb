export const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Authorization, Content-Type, MCP-Protocol-Version, MCP-Session-Id", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Expose-Headers": "WWW-Authenticate" };
export function json(value: unknown, status = 200) { return Response.json(value, { status, headers: { ...cors, "cache-control": "no-store" } }); }
export function oauthError(status: number, error: string, description: string) { return json({ error, error_description: description }, status); }
export function options() { return new Response(null, { status: process.env.MCP_ENABLED === "1" ? 204 : 404, headers: cors }); }
export function unavailable() {
  if (process.env.MCP_ENABLED !== "1") return new Response("Not found", { status: 404, headers: cors });
  if (!process.env.MCP_DATABASE_URL) return oauthError(503, "server_error", "Not configured.");
}
