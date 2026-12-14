"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useTranslations } from "next-intl";
import { setLocale } from "@/i18n/actions";
import { englishEnabled } from "@/i18n/config";
import { pickedKey } from "@/components/shell/LocaleSwitcher";
import { AuthShell, Field, FormError } from "@/components/auth/AuthShell";
import { Button, inputCls } from "@/components/ui";
import { supabaseBrowser } from "@/lib/supabase/client";
import { safeAppRedirect } from "@/lib/security/redirect";
import { authFailure } from "@/lib/auth/errors";

function LoginForm() {
  const t = useTranslations("auth");
  const router = useRouter();
  const next = useSearchParams()!.get("next");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<"invalidCredentials" | "accountDisabled" | "emailNotConfirmed" | "tooManyAttempts" | "serviceUnavailable" | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const supabase = supabaseBrowser();
    const { data, error: err } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    if (err || !data.user) {
      const failure = err ? authFailure(err) : "invalidCredentials";
      setError(failure === "accountDisabled" || failure === "emailNotConfirmed" || failure === "tooManyAttempts" || failure === "serviceUnavailable" ? failure : "invalidCredentials");
      setBusy(false);
      return;
    }
    const { data: profile, error: profileError } = await supabase.from("profiles").select("onboarded, active").eq("id", data.user.id).maybeSingle();
    if (profileError) {
      await supabase.auth.signOut().catch(() => undefined);
      setError("serviceUnavailable");
      setBusy(false);
      return;
    }
    if (!profile?.active) {
      await supabase.auth.signOut();
      setError("accountDisabled");
      setBusy(false);
      return;
    }
    if (englishEnabled()) {
      let picked: string | null = null;
      try { picked = sessionStorage.getItem(pickedKey); sessionStorage.removeItem(pickedKey); } catch {   }
      if (picked) await setLocale(picked).catch(() => undefined);
    }
    const safeNext = safeAppRedirect(next);
    if (profile.onboarded && safeNext?.startsWith("/api/push/open?")) {
      window.location.assign(safeNext);
      return;
    }
    router.replace(!profile.onboarded ? "/onboarding" : (safeNext ?? "/home"));
    router.refresh();
  };

  return (
    <AuthShell title={t("loginTitle")} subtitle={t("loginSubtitle")}>
      <form onSubmit={submit} className="space-y-4">
        <Field label={t("email")}>
          <input type="email" required autoComplete="email" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} placeholder="name@company.com" />
        </Field>
        <Field label={t("password")}>
          <input type="password" required autoComplete="current-password" dir="ltr" value={password} onChange={(e) => setPassword(e.target.value)} className={inputCls} />
        </Field>
        {error && <FormError>{t(error)}</FormError>}
        <Button type="submit" variant="solid" disabled={busy || !email || !password} className="w-full !h-11">
          {busy ? t("signingIn") : t("signIn")}
        </Button>
        <p className="text-center text-12 text-faint">{t("forgotPassword")}</p>
      </form>
    </AuthShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
