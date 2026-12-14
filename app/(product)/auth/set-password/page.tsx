"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { AuthShell, Field, FormError } from "@/components/auth/AuthShell";
import { Button, inputCls } from "@/components/ui";
import { supabaseBrowser } from "@/lib/supabase/client";
import { authFailure } from "@/lib/auth/errors";

const MIN = 10;

export default function SetPasswordPage() {
  const t = useTranslations("auth");
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<"passwordMinimum" | "passwordMismatch" | "passwordWeak" | "passwordSame" | "sessionExpired" | "tooManyAttempts" | "serviceUnavailable" | "saveFailed" | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < MIN) return setError("passwordMinimum");
    if (password !== confirm) return setError("passwordMismatch");
    setBusy(true);
    setError(null);
    const supabase = supabaseBrowser();
    const { error: err } = await supabase.auth.updateUser({ password });
    if (err) {
      const failure = authFailure(err);
      setError(failure === "passwordWeak" || failure === "passwordSame" || failure === "sessionExpired" || failure === "tooManyAttempts" || failure === "serviceUnavailable" ? failure : "saveFailed");
      setBusy(false);
      return;
    }
    const { data: u } = await supabase.auth.getUser();
    const { data: profile } = await supabase.from("profiles").select("onboarded").eq("id", u.user!.id).maybeSingle();
    router.replace(!profile?.onboarded ? "/onboarding" : "/home");
    router.refresh();
  };

  return (
    <AuthShell title={t("choosePassword")} subtitle={t("choosePasswordSubtitle")}>
      <form onSubmit={submit} className="space-y-4">
        <Field label={t("password")} hint={t("passwordHint", { n: MIN })}>
          <input type="password" required minLength={MIN} autoComplete="new-password" dir="ltr" value={password} onChange={(e) => setPassword(e.target.value)} className={inputCls} />
        </Field>
        <Field label={t("confirmPassword")}>
          <input type="password" required autoComplete="new-password" dir="ltr" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={inputCls} />
        </Field>
        {error && <FormError>{error === "passwordMinimum" ? t(error, { n: MIN }) : t(error)}</FormError>}
        <Button type="submit" variant="solid" disabled={busy} className="w-full !h-11">
          {busy ? t("working") : t("saveContinue")}
        </Button>
      </form>
    </AuthShell>
  );
}
