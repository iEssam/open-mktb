import { PageScrollbar } from "@/components/ui/PageScrollbar";
import type { Metadata, Viewport } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages, getTranslations } from "next-intl/server";
import { dirOf, type AppLocale } from "@/i18n/config";
import { sans, display } from "@mktb/fonts";
import { headers } from "next/headers";
import "./globals.css";
import { SITE_URL } from "@/lib/site";
import { TooNarrow } from "@/components/marketing/TooNarrow";
import { META_THEME_COLOR } from "@/lib/design/tokens";
import { DEFAULT_THEME, THEMES } from "@/lib/design/theme";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const t = await getTranslations("common");
  const name = t("brandName");
  return {
    metadataBase: new URL(SITE_URL),
    title: { default: name, template: `%s \u00b7 ${name}` },
    description: t("brandDescription"),
    applicationName: name,
    openGraph: { type: "website", siteName: name, locale: { ar: "ar_SA", en: "en_US" }[locale] },
    twitter: { card: "summary_large_image" },
    appleWebApp: { title: name, statusBarStyle: "black-translucent" },
  };
}

export const viewport: Viewport = {
  themeColor: META_THEME_COLOR,
};

const themeScript = `try{var p=JSON.parse(localStorage.getItem('office-prefs-v1')||'null');var t=p&&p.theme;if(!t){var s=JSON.parse(localStorage.getItem('office-demo-v4')||'{}');t=s.state&&s.state.theme}if(${JSON.stringify(THEMES)}.includes(t))document.documentElement.dataset.theme=t}catch(e){}`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const locale = await getLocale() as AppLocale;
  const { common, notFound } = await getMessages();
  const t = await getTranslations("common");
  return (
    <html lang={locale} dir={dirOf(locale)} data-theme={DEFAULT_THEME} className={`${sans.variable} ${display.variable}`} suppressHydrationWarning>
      <head>
        <meta name="color-scheme" content="light dark" />
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-dvh">
        <NextIntlClientProvider locale={locale} messages={{ common, notFound }}>{children}</NextIntlClientProvider>
        <PageScrollbar />
        <TooNarrow title={t("tooNarrowTitle")} body={t("tooNarrowBody")} />
      </body>
    </html>
  );
}
