import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { verifyInputLimitMigration } from "./input-limit-migration.mjs";

verifyInputLimitMigration();
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "supabase");
const db = new PGlite();
const selfHosted = process.argv.includes("--self-hosted");

await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  grant usage on schema public, auth to anon, authenticated, service_role;
  ${selfHosted ? "" : "alter default privileges in schema public grant all on tables to anon, authenticated, service_role;"}
  ${selfHosted ? "" : "alter default privileges in schema public grant all on functions to anon, authenticated, service_role;"}
  create publication supabase_realtime;
`);

const files = readdirSync(join(root, "migrations")).filter((f) => f.endsWith(".sql")).sort();
for (const f of files) {
  await db.exec(readFileSync(join(root, "migrations", f), "utf8").replace(/^﻿/, ""));
  console.log(`applied ${f}`);
}

if (selfHosted) await db.exec(readFileSync(join(root, "../deploy/grants.sql"), "utf8"));

console.log("\nfingerprint (compare with the live project: run supabase/fingerprint.sql there)");
const fp = await db.query(readFileSync(join(root, "fingerprint.sql"), "utf8").replace(/^--.*$/gm, "").replace(/;\s*$/, ""));
for (const r of fp.rows) console.log(`${String(r.k).padEnd(13)} ${String(r.items).padStart(4)}  ${r.hash}`);

if (process.argv.includes("--acl")) {
  const acl = await db.query(`select p.oid::regprocedure::text fn, coalesce(array_to_string(p.proacl, ','), 'default') acl from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.prokind = 'f' order by 1`);
  for (const r of acl.rows) console.log(`${r.fn}  ${r.acl}`);
}

let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};
const as = async (role, uid, fn) => {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub', '${uid ?? ""}', false);`);
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
  }
};
const fails = async (sql, params) => {
  try {
    await db.query(sql, params);
    return false;
  } catch {
    return true;
  }
};

const workspace=(await db.query('select id from public.workspaces where is_default')).rows[0].id;
const id = () => crypto.randomUUID();
const [alice, bob, mallory, project] = [id(), id(), id(), id()];
check("an uninvited sign-up is refused", await fails(`insert into auth.users (id, email) values ($1,'stranger@x.test')`, [id()]));
await db.exec(`insert into public.invitations (email,workspace_id) values ('alice@x.test','${workspace}'),('bob@x.test','${workspace}'),('mallory@x.test','${workspace}')`);
await db.exec(`insert into auth.users (id, email) values ('${alice}','alice@x.test'),('${bob}','bob@x.test'),('${mallory}','mallory@x.test')`);
check("an invited sign-up creates a profile", (await db.query(`select count(*)::int n from public.profiles`)).rows[0].n === 3);
await db.exec(`update public.profiles set onboarded = true`);
await db.exec(`insert into public.workspace_members(workspace_id,user_id) select '${workspace}',id from public.profiles on conflict do nothing`);

await as("authenticated", alice, () => db.query(`insert into public.projects (id, name, created_by, encrypted,workspace_id) values ($1,'p',$2,true,$3)`, [project, alice, workspace]));
await db.exec(`insert into public.project_members (project_id, user_id) values ('${project}','${bob}')`);
const task = id();
await as("authenticated", alice, () => db.query(`insert into public.tasks (id, project_id, key, title, description) values ($1,$2,'T-1','e1.1.AAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAA','e1.1.AAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAA')`, [task, project]));
await db.exec(`insert into public.project_key_grants (project_id, key_version, recipient_user_id, recipient_device_id, wrapped_key, granted_by, signature) values ('${project}',1,'${alice}','dev','w','${alice}','s'),('${project}',1,'${bob}','dev','w','${alice}','s')`);

const count = (role, uid, table) => as(role, uid, async () => (await db.query(`select count(*)::int n from public.${table}`)).rows[0].n);
check("signed-out role cannot read tasks", await fails("select 1", []) === false && (await as("anon", null, () => fails("select * from public.tasks"))));
check("signed-out role cannot read key grants", await as("anon", null, () => fails("select * from public.project_key_grants")));
check("an outsider sees no tasks of someone else's project", (await count("authenticated", mallory, "tasks")) === 0);
check("an outsider sees no key grants", (await count("authenticated", mallory, "project_key_grants")) === 0);
check("a member sees only their own grant (not other members')", (await count("authenticated", bob, "project_key_grants")) === 1);
check("a supervisor sees the project's grants", (await count("authenticated", alice, "project_key_grants")) === 2);
check("an outsider cannot insert a grant for themselves", await as("authenticated", mallory, () => fails(`insert into public.project_key_grants values ($1,1,$2,'d','w',$2,'s')`, [project, mallory])));
check("a developer cannot grant keys to someone else", await as("authenticated", bob, () => fails(`insert into public.project_key_grants values ($1,2,$2,'d','w',$3,'s')`, [project, alice, bob])));
check("a member cannot forge the granter on a grant", await as("authenticated", alice, () => fails(`insert into public.project_key_grants values ($1,3,$2,'d','w',$3,'s')`, [project, bob, mallory])));
check("an outsider cannot delete grants", await as("authenticated", mallory, async () => { await db.query(`delete from public.project_key_grants where project_id = $1`, [project]); return (await db.query(`select count(*)::int n from public.project_key_grants`)).rows[0].n === 0; }) && (await db.query(`select count(*)::int n from public.project_key_grants`)).rows[0].n === 2);
check("plaintext task title is rejected in an encrypted project", await as("authenticated", alice, () => fails(`insert into public.tasks (project_id, key, title, description) values ($1,'T-2','plain','e1.1.AAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAA')`, [project])));
check("plaintext description is rejected", await as("authenticated", alice, () => fails(`insert into public.tasks (project_id, key, title, description) values ($1,'T-3','e1.1.AAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAA','plain')`, [project])));
check("plaintext comment is rejected", await as("authenticated", alice, () => fails(`insert into public.comments (task_id, author_id, body) values ($1,$2,'plain')`, [task, alice])));
check("plaintext subtask title is rejected", await as("authenticated", alice, () => fails(`insert into public.subtasks (task_id, title) values ($1,'plain')`, [task])));
check("plaintext link is rejected", await as("authenticated", alice, () => fails(`insert into public.task_links (task_id, label, url) values ($1,'plain','https://x')`, [task])));
check("plaintext nudge is rejected", await as("authenticated", alice, () => fails(`insert into public.nudges (task_id, from_id, to_id, message) values ($1,$2,$3,'plain')`, [task, alice, bob])));
check("plaintext activity reply is rejected", await as("authenticated", alice, () => fails(`insert into public.activity (task_id, actor_id, kind, meta) values ($1,$2,'nudge-reply','{"reply":"plain"}')`, [task, alice])));
check("free text in other activity metadata keys is rejected", await as("authenticated", alice, () => fails(`insert into public.activity (task_id, actor_id, kind, meta) values ($1,$2,'status','{"note":"secret plan"}')`, [task, alice])));
check("a normal activity row is accepted", !(await as("authenticated", alice, () => fails(`insert into public.activity (task_id, actor_id, kind, meta) values ($1,$2,'status','{"status":"done"}')`, [task, alice]))));
check("activity.synced_at is assigned by the server, not the client", await as("authenticated", alice, async () => {
  await db.query(`insert into public.activity (task_id, actor_id, kind, meta, synced_at) values ($1,$2,'status','{"status":"done"}','2001-01-01')`, [task, alice]);
  return (await db.query(`select min(synced_at) > now() - interval '1 hour' as ok from public.activity`)).rows[0].ok;
}));
check("an encrypted sprint snapshot must be a string", await as("authenticated", alice, () => fails(`insert into public.sprints (project_id, number, start_date, end_date, closed) values ($1,9,'2026-01-01','2026-01-14','{"tasks":[]}')`, [project])));
check("the encryption flag cannot be flipped", await as("authenticated", alice, () => fails(`update public.projects set encrypted = false where id = $1`, [project])));
check("the key version cannot go back", await as("authenticated", alice, async () => { await db.query(`update public.projects set key_version = 3 where id = $1`, [project]); return fails(`update public.projects set key_version = 2 where id = $1`, [project]); }));
check("a developer cannot edit the project", await as("authenticated", bob, async () => { await db.query(`update public.projects set name = 'hacked' where id = $1`, [project]); return (await db.query(`select name from public.projects where id = $1`, [project])).rows[0].name !== "hacked"; }));
check("only the operator can reserve the first administrator",
  (await db.query("select not has_function_privilege('authenticated','public.prepare_first_administrator(text)','execute') and not has_function_privilege('anon','public.prepare_first_administrator(text)','execute') and has_function_privilege('service_role','public.prepare_first_administrator(text)','execute') as ok")).rows[0].ok);
check("the fixed administrator identity is retired", (await db.query("select to_regprocedure('public.super_admin_email()') is null as ok")).rows[0].ok);
check("trigger functions are not callable through the API", await as("authenticated", alice, () => fails("select public.enforce_envelopes()")));
check("a user cannot make themselves admin", await as("authenticated", alice, () => fails(`update public.profiles set is_admin = true where id = $1`, [alice])));
check("a user cannot rewrite their own email", await as("authenticated", alice, () => fails(`update public.profiles set email = 'x@x.test' where id = $1`, [alice])));

const dev = id();
await as("authenticated", alice, async () => {
  await db.query(`insert into public.user_keys (user_id, identity_public_key, recovery_public_key) values ($1,'i','r')`, [alice]);
  await db.query(`insert into public.user_devices (device_id, user_id, public_key, status) values ($1,$2,'k','active')`, [dev, alice]);
});
check("a user's first device can be active", (await db.query(`select status from public.user_devices where device_id = $1`, [dev])).rows[0].status === "active");
const dev2 = id();
await as("authenticated", alice, () => db.query(`insert into public.user_devices (device_id, user_id, public_key, status) values ($1,$2,'k2','active')`, [dev2, alice]));
check("a second device is forced to wait for approval", (await db.query(`select status from public.user_devices where device_id = $1`, [dev2])).rows[0].status === "pending");
check("a device's public key cannot be swapped", await as("authenticated", alice, () => fails(`update public.user_devices set public_key = 'evil' where device_id = $1`, [dev2])));
check("someone else cannot edit my devices", await as("authenticated", mallory, async () => { await db.query(`update public.user_devices set status = 'active' where device_id = $1`, [dev2]); return (await db.query(`select status from public.user_devices where device_id = $1`, [dev2])).rows[0].status === "pending"; }));
check("another user cannot read my recovery blob", (await (async () => { await db.exec(`insert into public.user_recovery (user_id, wrapped_identity) values ('${alice}','w')`); return count("authenticated", mallory, "user_recovery"); })()) === 0);

console.log(failed ? `\n${failed} check(s) FAILED` : "\nall checks passed");
process.exit(failed ? 1 : 0);
