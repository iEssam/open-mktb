import { redirect } from "next/navigation";
import Link from "next/link";
import { SignOutButton } from "@/components/auth/SignOutButton";
import { ArrowRight } from "lucide-react";
import { supabaseServer } from "@/lib/supabase/server";
import { getTranslations } from "next-intl/server";
import { LocaleSwitcher } from "@/components/shell/LocaleSwitcher";

export const dynamic = "force-dynamic";
export async function generateMetadata() {
  const t = await getTranslations("admin");
  return { title: t("platformAdmin") };
}

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const supabase = await supabaseServer();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/login?next=/admin");
  const { data: me } = await supabase.from("profiles").select("full_name, email, is_super_admin, active, onboarded").eq("id", data.user.id).maybeSingle();
  if (!me || !me.active) redirect("/login");
  if (!me.onboarded) redirect("/onboarding");
  if (!me.is_super_admin) redirect("/workspaces");
  const t = await getTranslations("admin");
  const tSettings = await getTranslations("settings");

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-sticky bg-bg/80 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between gap-3 px-5">
          <div className="flex min-w-0 items-center gap-2">
            <Link href="/settings?tab=admin" className="inline-flex h-9 items-center gap-1.5 rounded-10 px-2.5 text-13 font-medium text-muted transition hover:bg-surface-2 hover:text-text">
              <ArrowRight size={15} strokeWidth={1.75} className="ltr:rotate-180" /> {tSettings("backToSettings")}
            </Link>
            <span className="h-4 w-px bg-line" aria-hidden />
            <span className="truncate px-1 text-13 font-medium">{t("platformAdmin")}</span>
            <span className="rounded-full bg-surface-2 px-2 py-0.5 text-11 font-medium text-muted">{t("superAdmin")}</span>
          </div>
          <div className="flex items-center gap-1 text-13">
            <span className="hidden px-2 text-faint md:inline" dir="ltr">{me.email}</span>
            <LocaleSwitcher />
            <SignOutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-5 py-8">{children}</main>
    </div>
  );
}
