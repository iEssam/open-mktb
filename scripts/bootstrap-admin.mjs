import { createClient } from "@supabase/supabase-js";

const local = process.env.NEXT_PUBLIC_SELF_HOSTED === "1";
const url = (local && process.env.SUPABASE_INTERNAL_URL) || process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
const site = (process.argv[3] || process.env.NEXT_PUBLIC_SITE_URL || (local ? "" : "http://localhost:3000")).replace(/\/$/, "");
const email = (process.argv[2] || process.env.MKTB_ADMIN_EMAIL || "").trim().toLowerCase();

function stop(message) {
  console.error(message);
  process.exit(1);
}
if (!url || !key || !site || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  stop("A site URL, Supabase URL, server key and administrator email are required.");
}
const origin = new URL(site);
if (origin.origin !== site || !(origin.protocol === "https:" ||
  (origin.protocol === "http:" && ["localhost", "127.0.0.1"].includes(origin.hostname)))) {
  stop("Expected an HTTPS site origin or local development URL.");
}
const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const profile = () => admin.from("profiles").select("id, is_super_admin, active, onboarded").eq("email", email).maybeSingle();
const { data: existing, error } = await profile();
if (error) stop("Could not check administrator profile: " + error.message);
if (existing && (!existing.is_super_admin || !existing.active)) stop("Refusing to change an existing account.");

if (!existing) {
  const prepared = await admin.rpc("prepare_first_administrator", { operator_email: email });
  if (prepared.error || !prepared.data) stop("Bootstrap refused: " + (prepared.error?.message ?? "no reservation"));
  const created = await admin.auth.admin.createUser({ id: prepared.data, email, email_confirm: true });
  if (created.error || created.data.user?.id !== prepared.data) stop("Could not provision administrator: " + (created.error?.message ?? "unexpected ID"));
} else if (local) {
  const { data, error } = await admin.auth.admin.getUserById(existing.id);
  if (error || !data?.user) stop("Could not verify existing administrator.");
  if (existing.onboarded || data.user.last_sign_in_at) {
    console.log("Instance ready. Administrator already initialized.", site);
    process.exit(0);
  }
}

// Recover an interrupted first invitation without changing any account privileges.
const type = "recovery";
const generated = await admin.auth.admin.generateLink({ type, email });
const token = generated.data?.properties?.hashed_token;
if (generated.error || !token) stop("Could not create the one-time link: " + (generated.error?.message ?? "no token"));
if (local || !existing) {
  const { data: owner } = await profile();
  if (!owner?.is_super_admin || owner.id !== generated.data.user.id) stop("Administrator verification failed.");
  const membership = await admin.from("workspace_members").select("role, workspaces!inner(is_default)")
    .eq("user_id", owner.id).eq("workspaces.is_default", true).eq("role", "owner").eq("status", "active").maybeSingle();
  if (!membership.data) stop("Default workspace ownership verification failed.");
}
console.log("Private one-time link. Open it now and set your password. Do not share it.");
console.log(site + "/auth/accept?token_hash=" + encodeURIComponent(token) + "&type=" + type);
