import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { authenticate } from "@/lib/mcp/auth";
import { buildServer } from "@/lib/mcp/server";
import { DbRateLimiter } from "@/lib/mcp/limit";
import { cors } from "@/lib/mcp/oauth/errors";
export { options as OPTIONS } from "@/lib/mcp/oauth/errors";
import { SITE_URL } from "@/lib/site";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const challenge = (error: string, description: string) =>
  `Bearer error="${error}", error_description="${description.replace(/"/g, "'")}", scope="mcp:read", resource_metadata="${SITE_URL}/.well-known/oauth-protected-resource"`;

export async function POST(request: Request) {
  if (process.env.MCP_ENABLED !== "1") return new Response("Not found", { status: 404, headers: cors });
  const auth = await authenticate(request);
  if (!auth.ok) {
    const { status, error, description } = auth.failure;
    return Response.json({ error, error_description: description }, { status, headers: { ...cors, "www-authenticate": challenge(error, description), "cache-control": "no-store" } });
  }
  const { caller } = auth;
  const server = buildServer({ tx: caller.tx, userId: caller.userId, access: caller.access }, caller.audit, { reads: new DbRateLimiter(120, "r"), writes: new DbRateLimiter(30, "w") });
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    const response = await transport.handleRequest(request);
    for (const [key, value] of Object.entries(cors)) response.headers.set(key, value);
    return response;
  } finally {
    void server.close();
  }
}

const notAllowed = async (request: Request) => {
  if (process.env.MCP_ENABLED !== "1") return new Response("Not found", { status: 404, headers: cors });
  const auth = await authenticate(request);
  if (!auth.ok) return Response.json({ error: auth.failure.error }, { status: auth.failure.status, headers: { ...cors, "www-authenticate": challenge(auth.failure.error, auth.failure.description), "cache-control": "no-store" } });
  return new Response("Method not allowed", { status: 405, headers: { ...cors, allow: "POST, OPTIONS" } });
};
export const GET = notAllowed;
export const DELETE = notAllowed;
