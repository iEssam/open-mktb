import createNextIntlPlugin from "next-intl/plugin";
import type { NextConfig } from "next";

const baseHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
];
const noindex = [{ key: "X-Robots-Tag", value: "noindex, nofollow" }];
const indexable = [{ key: "X-Robots-Tag", value: "index, follow" }];

const demoMode = process.env.NEXT_PUBLIC_DEMO_MODE ?? (process.env.NODE_ENV === "development" ? "1" : "0");

if (process.env.NEXT_PUBLIC_SELF_HOSTED === "1" && (
  demoMode !== "0" || process.env.REQUIRE_AUTH !== "1" || !process.env.NEXT_PUBLIC_SITE_URL ||
  !process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
)) throw new Error("Self-hosted builds require signed-in mode, the site URL and public Supabase configuration.");

const nextConfig: NextConfig = {
  ...(process.env.NEXT_PUBLIC_SELF_HOSTED === "1" ? { output: "standalone" } : {}),
  serverExternalPackages: ["oidc-provider"],
  reactStrictMode: true,
  // Lighthouse and most crawlers use a regular browser user agent, which Next.js would stream metadata to
  // (emitting <title> and <meta name="description"> inside <body>). Always send metadata in <head>.
  htmlLimitedBots: /.*/,
  typescript: { tsconfigPath: process.env.OFFICE_TEST_TSCONFIG ?? "tsconfig.json" },
  env: { NEXT_PUBLIC_DEMO_MODE: demoMode },
  distDir: process.env.OFFICE_TEST_DIST_DIR ?? (process.env.NODE_ENV === "development" || process.env.VERCEL ? ".next" : ".next-build"),
  outputFileTracingRoot: process.cwd(),
  async redirects() {
    return demoMode === "1" ? [{ source: "/", destination: "/demo", permanent: false }] : [];
  },
  async headers() {
    return [
      { source: "/:path*", headers: baseHeaders },
      { source: "/landing/:file*.webp", headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }] },
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }, { key: "Service-Worker-Allowed", value: "/" }] },
      { source: "/manifest.webmanifest", headers: [{ key: "Cache-Control", value: "private, no-store" }] },
      { source: "/:path+", headers: noindex },
      { source: "/(privacy|terms|opengraph-image.png|twitter-image.png)", headers: indexable },
      { source: "/oauth/:path*", headers: [{ key: "Referrer-Policy", value: "no-referrer" }, { key: "Cache-Control", value: "no-store" }] },
      { source: "/auth/:path*", headers: [{ key: "Referrer-Policy", value: "no-referrer" }, { key: "Cache-Control", value: "no-store" }] },
      { source: "/(login|onboarding|admin)/:path*", headers: [{ key: "Cache-Control", value: "no-store" }] },
    ];
  },
};

export default createNextIntlPlugin("./i18n/request.ts")(nextConfig);
