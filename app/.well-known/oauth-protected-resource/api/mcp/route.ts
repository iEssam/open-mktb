import { resourceMetadata } from "@/lib/mcp/oauth/config";
import { cors } from "@/lib/mcp/oauth/errors";
export { options as OPTIONS } from "@/lib/mcp/oauth/errors";
export const dynamic = "force-dynamic";
export function GET() {
  if (process.env.MCP_ENABLED !== "1") return new Response("Not found", { status: 404, headers: cors });
  return Response.json(resourceMetadata, { headers: { ...cors, "cache-control": "public, max-age=300" } });
}
