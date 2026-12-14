import type { MetadataRoute } from "next";
import { DEMO_MODE } from "@/lib/mode";
import { SELF_HOSTED, SITE_URL } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  if (DEMO_MODE || SELF_HOSTED) return [];
  const updated = new Date("2026-11-01");
  return [
    { url: `${SITE_URL}/`, lastModified: updated, changeFrequency: "monthly", priority: 1 },
    { url: `${SITE_URL}/privacy`, lastModified: updated, changeFrequency: "yearly", priority: 0.4 },
    { url: `${SITE_URL}/terms`, lastModified: updated, changeFrequency: "yearly", priority: 0.4 },
  ];
}
