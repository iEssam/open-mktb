import { getRequestConfig } from "next-intl/server";
import { cookies, headers } from "next/headers";
import { defaultLocale, englishEnabled, isLocale, localeCookie, resolveLocale } from "./config";

export default getRequestConfig(async () => {
  const enabled = englishEnabled();
  const store = await cookies();
  const cookie = store.get(localeCookie)?.value;
  let profile: unknown;
  if (enabled && process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
    const { supabaseServer } = await import("@/lib/supabase/server");
    const client = await supabaseServer();
    const { data: { user } } = await client.auth.getUser();
    if (user) {
      const { data } = await client.from("profiles").select("locale").eq("id", user.id).maybeSingle();
      profile = data?.locale;
    }
  }
  const locale = resolveLocale(isLocale(profile) ? null : cookie, profile, (await headers()).get("accept-language"), enabled) ?? defaultLocale;
  return { locale, messages: (await import(`../messages/${locale}.json`)).default };
});
