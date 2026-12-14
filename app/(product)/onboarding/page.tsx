"use client";
import type { SupabaseClient } from "@supabase/supabase-js";

import { Check, Minus, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { AuthShell, Field, FormError } from "@/components/auth/AuthShell";
import { Button, cx, inputCls, Skeleton } from "@/components/ui";
import { BRAND, BRAND_COLORS, WORK_STATUS } from "@/lib/labels";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { BrandColor, WorkStatus } from "@/lib/types";
import { useTextLimit } from "@/components/ui/useTextLimit";

export default function OnboardingPage() {
  const t = useTranslations("auth");
  const statusLabel = useTranslations("labels.workStatus");
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const [name, setName] = useState("");
  const [title, setTitle] = useState("");
  const [bio, setBio] = useState("");
  const [initial, setInitial] = useState({ name: "", bio: "", title: "" });
  const [textError, setTextError] = useState("");
  const limits = useTextLimit(setTextError);
  const [capacity, setCapacity] = useState(8);
  const [cover, setCover] = useState<BrandColor>("blue");
  const [status, setStatus] = useState<WorkStatus>("available");
  const [error, setError] = useState<"nameRequired" | "profileSaveError" | "workSaveError" | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    const supabase = supabaseBrowser();
    const load = async () => {
      const { data: u, error: sessionError } = await supabase.auth.getUser();
      if (!active) return;
      if (sessionError && sessionError.name !== "AuthSessionMissingError" && sessionError.status !== 401) throw sessionError;
      if (!u.user) return router.replace("/login");
      const { data: p, error: profileError } = await supabase.from("profiles").select("*").eq("id", u.user.id).maybeSingle();
      if (!active) return;
      if (profileError) throw profileError;
      if (!p) return router.replace("/login");
      if (p.onboarded) return router.replace("/home");
      const { data: memberships, error: membershipsError } = await (supabase as unknown as SupabaseClient).from("workspace_members")
        .select("title").eq("user_id", u.user.id).eq("status", "active").order("created_at").limit(1);
      if (!active) return;
      if (membershipsError) throw membershipsError;
      const workTitle = memberships?.[0]?.title ?? "";
      setInitial({ name: p.full_name, bio: p.bio, title: workTitle });
      setName(p.full_name);
      setTitle(workTitle || p.title);
      setBio(p.bio);
      setCapacity(p.capacity);
      setCover((BRAND_COLORS as string[]).includes(p.cover) ? (p.cover as BrandColor) : "blue");
      setReady(true);
    };
    void load().catch(() => { if (active) setLoadFailed(true); });
    return () => { active = false; };
  }, [router, revision]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) return setError("nameRequired");
    const nextName = name === initial.name ? initial.name : name.trim();
    const nextBio = bio === initial.bio ? initial.bio : bio.trim();
    const nextTitle = title === initial.title ? initial.title : title.trim();
    setTextError("");
    if (limits.reject("profileName", nextName, initial.name)
      || limits.reject("profileBio", nextBio, initial.bio)
      || limits.reject("profileTitle", nextTitle, initial.title)) return;
    setBusy(true);
    setError(null);
    const supabase = supabaseBrowser();
    const { data: u } = await supabase.auth.getUser();
    const { error: err } = await supabase
      .from("profiles")
      .update({
        ...(nextName !== initial.name ? { full_name: nextName } : {}),
        ...(nextBio !== initial.bio ? { bio: nextBio } : {}),
        cover,
        avatar: { kind: "blob", seed: u.user!.id, color: cover },
        onboarded: true,
      })
      .eq("id", u.user!.id);
    if (err) {
      setError("profileSaveError");
      setBusy(false);
      return;
    }
    const sb = supabase as unknown as SupabaseClient;
    const { data: memberships } = await sb.from("workspace_members").select("workspace_id").eq("user_id", u.user!.id).eq("status", "active").order("created_at").limit(1);
    if (memberships?.[0]) {
      const { error: workErr } = await sb.from("workspace_members").update({ ...(nextTitle !== initial.title ? { title: nextTitle } : {}), capacity, work_status: status }).eq("workspace_id", memberships[0].workspace_id).eq("user_id", u.user!.id);
      if (workErr) {
        setError("workSaveError");
        setBusy(false);
        return;
      }
    }
    router.replace("/workspaces");
    router.refresh();
  };

  if (!ready) return (
    <AuthShell title={t("onboardingTitle")}>
      {loadFailed ? (
        <div className="space-y-3">
          <FormError>{t("onboardingLoadError")}</FormError>
          <Button type="button" onClick={() => { setLoadFailed(false); setRevision((current) => current + 1); }}>{t("retryOnboarding")}</Button>
        </div>
      ) : (
        <div role="progressbar" aria-label={t("loadingOnboarding")} className="space-y-5">
          {[0, 1, 2].map((field) => (
            <div key={field} className="space-y-2"><Skeleton className="h-4 w-24" /><Skeleton className={field === 2 ? "h-20" : "h-11"} /></div>
          ))}
        </div>
      )}
    </AuthShell>
  );

  return (
    <AuthShell title={t("onboardingTitle")} subtitle={t("onboardingSubtitle")}>
      <form onSubmit={submit} className="space-y-5">
        <Field label={t("fullName")}>
          <input required dir="auto" {...limits.bind("profileName")} value={name} onChange={(e) => { setName(e.target.value); setTextError(""); }} className={inputCls} placeholder={t("nameExample")} autoComplete="name" />
        </Field>
        <Field label={t("jobTitle")}>
          <input dir="auto" {...limits.bind("profileTitle")} value={title} onChange={(e) => { setTitle(e.target.value); setTextError(""); }} className={inputCls} placeholder={t("jobExample")} />
        </Field>
        <Field label={t("bio")} hint={t("bioHint")}>
          <input dir="auto" {...limits.bind("profileBio")} value={bio} onChange={(e) => { setBio(e.target.value); setTextError(""); }} className={inputCls} />
        </Field>

        <Field label={t("color")} hint={t("colorHint")}>
          <div className="flex gap-2.5">
            {BRAND_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCover(c)}
                aria-label={c}
                aria-pressed={cover === c}
                className="flex h-9 w-9 items-center justify-center rounded-full transition active:scale-90"
                style={{ background: BRAND[c].bg, boxShadow: cover === c ? "0 0 0 2px var(--bg), 0 0 0 4px var(--text)" : "inset 0 0 0 0.5px var(--line-strong)" }}
              >
                {cover === c && <Check size={16} strokeWidth={2.6} style={{ color: BRAND[c].fg }} />}
              </button>
            ))}
          </div>
        </Field>

        <Field label={t("capacity")} hint={t("capacityHint")}>
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => setCapacity((c) => Math.max(0, c - 1))} aria-label={t("decrease")} className="flex h-10 w-10 items-center justify-center rounded-full bg-surface shadow-card active:scale-90">
              <Minus size={16} />
            </button>
            <span className="num w-12 text-center text-32 leading-none font-light">{capacity}</span>
            <button type="button" onClick={() => setCapacity((c) => Math.min(60, c + 1))} aria-label={t("increase")} className="flex h-10 w-10 items-center justify-center rounded-full bg-surface shadow-card active:scale-90">
              <Plus size={16} />
            </button>
          </div>
        </Field>

        <Field label={t("currentStatus")}>
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(WORK_STATUS) as WorkStatus[]).map((k) => {
              const S = WORK_STATUS[k];
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => setStatus(k)}
                  aria-pressed={status === k}
                  className={cx("inline-flex items-center gap-1.5 rounded-10 px-3 py-1.5 text-13 font-medium transition", status === k ? "bg-text text-bg" : "bg-surface-2 text-muted hover:text-text")}
                >
                  <S.icon size={14} strokeWidth={1.8} /> {statusLabel(k)}
                </button>
              );
            })}
          </div>
        </Field>

        {error && <FormError>{t(error)}</FormError>}
        {textError && <FormError>{textError}</FormError>}
        <Button type="submit" variant="solid" disabled={busy} className="w-full !h-11">
          {busy ? t("working") : t("start")}
        </Button>
      </form>
    </AuthShell>
  );
}
