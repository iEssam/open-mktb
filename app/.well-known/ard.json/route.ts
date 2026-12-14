import { RESOURCE } from "@/lib/mcp/oauth/config";
import { SERVER_INFO } from "@/lib/mcp/info";
import { DEMO_MODE } from "@/lib/mode";
import { SITE_URL } from "@/lib/site";

export const dynamic = "force-dynamic";

export function GET() {
  if (DEMO_MODE || process.env.MCP_ENABLED !== "1") {
    return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  const domain = new URL(SITE_URL).hostname;
  const description = "Find authorized, unencrypted MKTB projects and tasks. OAuth is required.";
  return Response.json({
    entries: [{
      identifier: `urn:air:${domain}:server:mktb`,
      displayName: SERVER_INFO.title,
      type: "application/mcp-server-card+json",
      description,
      representativeQueries: [
        "Find my open tasks in MKTB",
        "Show the tasks in my project's current sprint",
      ],
      data: {
        $schema: "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
        ...SERVER_INFO,
        name: `${domain.split(".").reverse().join(".")}/${SERVER_INFO.name}`,
        description,
        remotes: [{ type: "streamable-http", url: RESOURCE }],
      },
    }],
  }, { headers: { "Cache-Control": "public, max-age=300" } });
}
