import type { MetadataRoute } from "next";
import { DEMO_MODE } from "@/lib/mode";
import { SELF_HOSTED, SITE_URL } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  if (DEMO_MODE || SELF_HOSTED) return { rules: [{ userAgent: "*", disallow: "/" }] };
  return {
    rules: [{
      userAgent: "*",
      allow: ["/$", "/privacy", "/terms", "/opengraph-image.png", "/twitter-image.png", ...(process.env.MCP_ENABLED === "1" ? ["/.well-known/ard.json"] : [])],
      disallow: "/",
    }],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
