import { IncomingMessage, type ServerResponse } from "node:http";
import { Socket } from "node:net";
import type Provider from "oidc-provider";
import { getProvider } from "./provider";
import { storage } from "./adapter";
import { oauthStore } from "./store";
import { cors } from "./errors";
import { SCOPES } from "./config";

export function withPublicClientDefault(body: Buffer): Buffer {
  let metadata: unknown;
  try { metadata = JSON.parse(body.toString("utf8")); } catch { return body; }
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata) || "token_endpoint_auth_method" in metadata) return body;
  return Buffer.from(JSON.stringify({ ...metadata, token_endpoint_auth_method: "none" }));
}

export function providerHandler(provider: Provider, backend = storage) {
  const store = oauthStore(backend);
  provider.use(async (ctx, next) => {
    await backend.transaction(async () => {
      await next();
      if (ctx.status >= 500) throw new Error("OAuth request failed");
    });
  });
  const callback = provider.callback();
  return async (req: IncomingMessage, res: ServerResponse) => {
    const send = (status: number, error: string, description: string) => {
      res.statusCode = status; res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ error, error_description: description }));
    };
    for (const [key, value] of Object.entries(cors)) res.setHeader(key, value);
    res.setHeader("Cache-Control", "no-store");
    if (process.env.MCP_ENABLED !== "1") return send(404, "not_found", "Not found");
    if (req.method === "OPTIONS") { res.statusCode = 204; res.end(); return; }
    try {
      const url = new URL(req.url ?? "/", provider.issuer);
      if (!/^\/api\/oauth\/(?:register|token|revoke|authorize(?:\/[A-Za-z0-9_-]{43})?)$/.test(url.pathname)) return send(404, "not_found", "Not found");
      const ip = String(req.headers["x-real-ip"] || req.headers["x-forwarded-for"] || "unknown").split(",")[0].trim().slice(0, 200);
      if (url.pathname.endsWith("/register") && !await store.take(`reg:${ip}`, 20, 3600)) return send(429, "slow_down", "Too many requests.");
      if (url.pathname.endsWith("/token") && !await store.take(`tok:${ip}`, 60, 60)) return send(429, "slow_down", "Too many requests.");
      if (url.pathname === "/api/oauth/authorize" && req.method === "GET" && !url.searchParams.has("scope")) url.searchParams.set("scope", SCOPES.join(" "));
      let body: Buffer | undefined;
      if (req.method === "POST") {
        const chunks: Buffer[] = []; let size = 0;
        for await (const chunk of req.iterator({ destroyOnReturn: false })) {
          size += chunk.length;
          if (size > 8192) return send(413, "invalid_request", "Body exceeds 8 KB.");
          chunks.push(Buffer.from(chunk));
        }
        body = Buffer.concat(chunks);
        if (url.pathname.endsWith("/register")) body = withPublicClientDefault(body);
      }
      const input = new IncomingMessage(new Socket());
      input.headers = { ...req.headers }; input.rawHeaders = req.rawHeaders; input.method = req.method;
      if (body) {
        input.headers["content-length"] = String(body.length);
        delete input.headers["transfer-encoding"];
        input.rawHeaders = req.rawHeaders.flatMap((v, i, all) => i % 2 ? [] : /^(content-length|transfer-encoding)$/i.test(v) ? [] : [v, all[i + 1]]);
      }
      input.headers["x-forwarded-proto"] = new URL(provider.issuer).protocol.slice(0, -1);
      input.complete = true;
      input.url = url.pathname + url.search; input.httpVersion = req.httpVersion;
      if (body) input.push(body);
      input.push(null);
      await callback(input, res);
      if (url.pathname.endsWith("/token")) await store.cleanup().catch(() => console.error("MCP OAuth cleanup failed"));
    } catch {
      if (!res.headersSent) send(503, "server_error", "The request could not be completed.");
      else if (!res.writableEnded) res.end();
    }
  };
}
let handler: ReturnType<typeof providerHandler> | undefined;
export async function oauthHttp(req: IncomingMessage, res: ServerResponse) {
  if (process.env.MCP_ENABLED !== "1" || !process.env.MCP_DATABASE_URL || !process.env.MCP_OAUTH_SECRET) {
    for (const [key, value] of Object.entries(cors)) res.setHeader(key, value);
    res.setHeader("Cache-Control", "no-store");
    res.statusCode = process.env.MCP_ENABLED !== "1" ? 404 : 503;
    res.end(process.env.MCP_ENABLED !== "1" ? "Not found" : "Not configured."); return;
  }
  try { handler ??= providerHandler(getProvider()); }
  catch { res.statusCode = 503; res.end("Not configured."); return; }
  return handler(req, res);
}
