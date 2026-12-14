import { redirect, notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Logo } from "@/components/ui";
import { supabaseServer } from "@/lib/supabase/server";
import { consent } from "@/lib/mcp/oauth/consent";
import { headers } from "next/headers";
import { decide } from "./actions";
import { ConsentButtons } from "./ConsentButtons";

export const dynamic = "force-dynamic";
export async function generateMetadata() {
  const t = await getTranslations("mcp");
  return { title: t("consentTitle"), robots: { index: false } };
}

export default async function ConsentPage({ searchParams }: { searchParams: Promise<{ request?: string; error?: string }> }) {
  if (process.env.MCP_ENABLED !== "1") notFound();
  const { request: id, error } = await searchParams;
  const t = await getTranslations("mcp");
  const invalid = () => <main className="grid min-h-dvh place-items-center px-4"><p role="alert">{t("invalidRequest")}</p></main>;
  if (!id || !/^[A-Za-z0-9_-]{43}$/.test(id)) return invalid();
  const sb = await supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/oauth/consent?request=${id}`)}`);
  const { data: profile } = await sb.from("profiles").select("active").eq("id", user.id).single();
  if (!profile?.active) return invalid();
  let details;
  try { details = await consent().pending(id, (await headers()).get("cookie") ?? ""); }
  catch { return invalid(); }
  if (!details) return invalid();
  return (
    <main className="grid min-h-dvh place-items-center px-4 py-10">
      <form action={decide} className="w-full max-w-md rounded-24 border-[0.5px] border-line-strong bg-surface p-6 shadow-card">
        <Logo size={24} />
        <h1 className="display mt-5 text-24 leading-tight">{t("consentHeading", { name: details.name ?? "" })}</h1>
        <p className="mt-2 text-14 leading-6 text-muted">{t("consentBody", { email: user.email ?? "" })}</p>
        <p className="mt-2 text-13 text-muted">{t("redirectHost", { host: new URL(details.redirect_uri).host })}</p>
        <p className="mt-2 text-13 text-muted">{t("unverifiedApp")}</p>
        <ul className="mt-4 list-disc space-y-1 ps-5 text-13 leading-6 text-muted">
          <li>{t("canRead")}</li>
          <li>{t("notEncrypted")}</li>
        </ul>
        <label className="mt-5 flex items-start gap-3 rounded-14 bg-surface-2 p-3 text-14">
          <input type="checkbox" name="allow_write" className="mt-1 size-4" />
          <span><span className="block font-medium">{t("allowWrite")}</span><span className="block text-12 leading-5 text-muted">{t("allowWriteHelp")}</span></span>
        </label>
        {error && <p role="alert" className="mt-3 text-13 text-red">{t("consentError")}</p>}
        <input type="hidden" name="request" value={id} />
        <ConsentButtons approve={t("approve")} deny={t("deny")} working={t("working")} />
        <p className="mt-4 text-12 text-faint">{t("revokeHint")}</p>
      </form>
    </main>
  );
}
