import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { SELF_HOSTED, SITE_URL } from "./lib/site";
import { backendUrl, sessionOptions } from "./lib/supabase/endpoint";
import { DEMO_MODE } from "./lib/mode";
import { claimsUserId } from "./lib/supabase/claims";
import { safeAppRedirect } from "./lib/security/redirect";

const ALWAYS_GUARDED = [/^\/oauth\/consent$/, /^\/admin(\/|$)/, /^\/workspaces$/, /^\/onboarding$/, /^\/auth\/set-password$/];
const ALWAYS_OPEN = [/^\/\.well-known\/oauth-authorization-server$/, /^\/\.well-known\/ard\.json$/, /^\/$/, /^\/privacy$/, /^\/terms$/, /^\/(robots\.txt|sitemap\.xml|manifest\.webmanifest)$/, /^\/login$/, /^\/auth\/accept$/, /^\/api(\/|$)/, /^\/\.well-known\/apple-app-site-association$/, /^\/\.well-known\/oauth-protected-resource(\/.*)?$/];

const BACKEND = !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const DEMO_ONLY = DEMO_MODE && !BACKEND;
const DEMO_CLOSED = [/^\/api(\/|$)/, /^\/\.well-known\/oauth-/, /^\/oauth(\/|$)/, /^\/auth(\/|$)/, /^\/admin(\/|$)/, /^\/login$/, /^\/workspaces$/, /^\/onboarding$/];

const requireForApp = process.env.REQUIRE_AUTH ? process.env.REQUIRE_AUTH === "1" : !DEMO_MODE;

function contentSecurityPolicy(nonce: string): string {
  const dev = process.env.NODE_ENV === "development";
  const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL) : null;
  const connect = ["'self'", ...(supabase ? [supabase.origin, supabase.origin.replace(/^http/, "ws")] : []), ...(dev ? ["ws://localhost:*", "ws://127.0.0.1:*"] : [])];
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src ${connect.join(" ")}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(dev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

export async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  if (SELF_HOSTED) {
    if (path === "/") return NextResponse.redirect(new URL("/login", SITE_URL));
    if (["/terms", "/privacy", "/demo"].includes(path)) return new NextResponse(null, { status: 404 });
  }
  const nonce = btoa(crypto.randomUUID());
  const csp = contentSecurityPolicy(nonce);
  const proceed = (signedIn = false) => {
    const headers = new Headers(req.headers);
    headers.set("x-nonce", nonce);
    headers.delete("x-mktb-signed-in");
    if (signedIn) headers.set("x-mktb-signed-in", "1");
    headers.delete("x-locale");
    const locale = req.cookies.get("mktb-locale")?.value;
    if (locale === "ar" || locale === "en") headers.set("x-locale", locale);
    headers.set("content-security-policy", csp);
    const res = NextResponse.next({ request: { headers } });
    res.headers.set("Content-Security-Policy", csp);
    if (path === "/" && !DEMO_MODE && process.env.MCP_ENABLED === "1") {
      res.headers.append("Link", '</.well-known/ard.json>; rel="ard"');
    }
    return res;
  };

  if (path === "/sw.js") return proceed();

  if (DEMO_ONLY && DEMO_CLOSED.some((r) => r.test(path))) {
    if (/^\/(api|oauth|\.well-known)(\/|$)/.test(path)) return new NextResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });
    return NextResponse.redirect(new URL("/demo", req.nextUrl.origin));
  }

  if ((path === "/" || path === "/login") && !DEMO_MODE && process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
    const refreshed: { name: string; value: string; options: Parameters<NextResponse["cookies"]["set"]>[2] }[] = [];
    const supabase = createServerClient(backendUrl(), process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
      ...sessionOptions,
      cookies: {
        getAll: () => req.cookies.getAll(),
        setAll: (list) => {
          list.forEach(({ name, value }) => req.cookies.set(name, value));
          refreshed.splice(0, refreshed.length, ...list);
        },
      },
    });
    const userId = await claimsUserId(supabase).catch(() => null);
    const out = userId && path === "/login"
      ? NextResponse.redirect(new URL(safeAppRedirect(req.nextUrl.searchParams.get("next")) ?? "/home", SELF_HOSTED ? SITE_URL : req.nextUrl.origin))
      : proceed(!!userId);
    refreshed.forEach(({ name, value, options }) => out.cookies.set(name, value, options));
    return out;
  }

  if (ALWAYS_OPEN.some((r) => r.test(path))) return proceed();
  if (!ALWAYS_GUARDED.some((r) => r.test(path)) && !requireForApp) return proceed();

  let res = proceed();
  const supabase = createServerClient(backendUrl(), process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    ...sessionOptions,
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => req.cookies.set(name, value));
        res = proceed();
        list.forEach(({ name, value, options }) => res.cookies.set(name, value, options));
      },
    },
  });

  const userId = await claimsUserId(supabase);

  if (!userId) {
    const url = SELF_HOSTED ? new URL(SITE_URL) : req.nextUrl.clone();
    url.pathname = "/login";
    url.search = `?next=${encodeURIComponent(path + req.nextUrl.search)}`;
    return NextResponse.redirect(url);
  }
  return res;
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico|samples/|.*\\.(?:png|jpg|jpeg|svg|gif|webp|ico|woff2?|txt|xml)$).*)"] };
