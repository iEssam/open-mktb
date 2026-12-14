"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useTranslations } from "next-intl";
import { AuthShell, FormError } from "@/components/auth/AuthShell";
import { Button } from "@/components/ui";
import { supabaseBrowser } from "@/lib/supabase/client";
import { authFailure } from "@/lib/auth/errors";

function Accept() {
  const t = useTranslations("auth");
  const router = useRouter();
  const params = useSearchParams()!;
  const tokenHash = params.get("token_hash");
  const type = params.get("type");
  const workspaceToken = params.get("workspace_token");
  const otp = tokenHash && (type === "invite" || type === "recovery") ? { tokenHash, type } : null;
  const valid = !!workspaceToken || !!otp;
  const mode = otp?.type === "recovery" ? "recovery" : otp ? "invite" : "join";
  type AcceptError = "expiredLink" | "acceptFailed" | "legacyAcceptFailed" | "tooManyAttempts" | "serviceUnavailable";
  const [error, setError] = useState<AcceptError | null>(null);
  const [busy, setBusy] = useState(false);
  const [verified, setVerified] = useState(false);

  const fail = (code: AcceptError) => {
    setError(code);
    setBusy(false);
  };

  const proceed = async () => {
    if (!valid) return;
    setBusy(true);
    setError(null);
    const sb = supabaseBrowser() as unknown as SupabaseClient;
    if (otp && !verified) {
      const { error: err } = await sb.auth.verifyOtp({ token_hash: otp.tokenHash, type: otp.type });
      if (err) {
        const failure = authFailure(err);
        return fail(failure === "tooManyAttempts" || failure === "serviceUnavailable" ? failure : "expiredLink");
      }
      setVerified(true);
    }
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return router.replace(`/login?next=${encodeURIComponent(`/auth/accept?${params.toString()}`)}`);
    let joined: string | null = null;
    if (workspaceToken) {
      const { data, error: err } = await sb.rpc("accept_workspace_invitation", { token: workspaceToken });
      if (err) return fail("acceptFailed");
      joined = data as string;
    } else if (otp?.type === "invite") {
      const { error: err } = await sb.rpc("accept_legacy_workspace_invitation");
      if (err) return fail("legacyAcceptFailed");
    }
    if (otp) return router.replace("/auth/set-password");
    if (joined) await fetch("/api/workspaces", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ workspaceId: joined }) }).catch(() => undefined);
    window.location.assign(joined ? "/home" : "/workspaces");
  };

  if (!valid)
    return (
      <AuthShell title={t("invalidLinkTitle")} subtitle={t("invalidLinkSubtitle")}>
        <Button variant="soft" onClick={() => router.replace("/login")}>
          {t("loginTitle")}
        </Button>
      </AuthShell>
    );

  return (
    <AuthShell
      title={mode === "recovery" ? t("recoverTitle") : t("welcome")}
      subtitle={
        mode === "invite"
          ? t("inviteSubtitle")
          : mode === "join"
            ? t("joinSubtitle")
            : t("recoverSubtitle")
      }
    >
      <div className="space-y-4">
        {error && <FormError>{t(error)}</FormError>}
        <Button variant="solid" onClick={proceed} disabled={busy} className="w-full !h-11">
          {busy ? t("working") : t("continue")}
        </Button>
        <p className="text-12 leading-6 text-faint">{t("privateLink")}</p>
      </div>
    </AuthShell>
  );
}

export default function AcceptPage() {
  return (
    <Suspense>
      <Accept />
    </Suspense>
  );
}
