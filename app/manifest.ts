import type { MetadataRoute } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { dirOf } from "@/i18n/config";
import { META_THEME_COLOR } from "@/lib/design/tokens";

export const dynamic = "force-dynamic";

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const locale = await getLocale();
  const t = await getTranslations("common");
  return {
    name: t("brandName"),
    short_name: t("brandName"),
    description: t("brandDescription"),
    lang: locale,
    dir: dirOf(locale),
    start_url: "/home",
    display: "standalone",
    background_color: META_THEME_COLOR,
    theme_color: META_THEME_COLOR,
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
