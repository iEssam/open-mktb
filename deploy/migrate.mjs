import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import postgres from "postgres";

const checkOnly = process.argv.includes("--check");
const db = postgres({
  host: "db", port: 5432, username: "supabase_admin", password: process.env.DB_PASS,
  database: "postgres", max: 1, connect_timeout: 10, onnotice() {},
});
const dir = "supabase/migrations/";
const files = readdirSync(dir).filter(f => f.endsWith(".sql")).sort().map(name => {
  const source = readFileSync(dir + name, "utf8").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  return { name, source, sha: createHash("sha256").update(source).digest("hex") };
});
function requireState(condition, message) {
  if (!condition) throw new Error(message);
}

async function validate(sql) {
  const [state] = await sql`
    select
      exists(select from storage.buckets where id='avatars' and not public and file_size_limit=102400
        and allowed_mime_types @> array['image/webp','image/png','image/jpeg']
        and cardinality(allowed_mime_types)=3) as bucket,
      (select count(distinct cmd) from pg_policies where schemaname='storage' and tablename='objects'
        and policyname like 'avatars: %' and cmd in ('SELECT','UPDATE','INSERT','DELETE')) = 4 as policies,
      exists(select from pg_publication where pubname='supabase_realtime' and pubinsert and pubupdate
        and not pubdelete and not pubtruncate) as realtime,
      (select array_agg(tablename::text order by tablename) from pg_publication_tables
        where pubname='supabase_realtime' and schemaname='public') =
        array['activity','comments','content_tombstones','meeting_participants','meetings','nudges','poker_sessions',
          'project_key_grants','project_members','projects','sprint_capacity','sprints','subtasks','task_links',
          'tasks','user_devices','user_keys','workspace_deletions','workspace_members'] as stream,
      not exists(select from pg_class where relnamespace='public'::regnamespace and relkind='r'
        and (not relrowsecurity or has_table_privilege('anon',oid,'SELECT'))) as isolation,
      has_table_privilege('authenticated','public.tasks','SELECT')
        and has_table_privilege('service_role','public.profiles','SELECT')
        and not has_column_privilege('authenticated','public.profiles','is_super_admin','UPDATE')
        and not has_function_privilege('authenticated','public.prepare_first_administrator(text)','execute') as access,
      (select count(*) from public.workspaces where is_default)=1 as workspace
  `;
  for (const [name, ok] of Object.entries(state)) requireState(ok, "Readiness check failed: " + name);
}

let current = "database prerequisites";
try {
  // One transaction also serializes first initialization and rolls back the ledger with the SQL.
  const applied = await db.begin(async sql => {
    await sql`select pg_advisory_xact_lock(723913244)`;
    const [ready] = await sql`select to_regclass('auth.users') as users,
      to_regclass('storage.objects') as objects, to_regclass('storage.buckets') as buckets,
      to_regclass('mktb_deploy.history') as ledger, to_regclass('public.profiles') as profiles`;
    requireState(ready.users && ready.objects && ready.buckets, "Auth and Storage must be initialized.");
    if (!ready.ledger) {
      requireState(!checkOnly && !ready.profiles, "Missing migration ledger. Refusing to adopt an existing database.");
      await sql`create schema mktb_deploy`;
      await sql`revoke all on schema mktb_deploy from public, anon, authenticated, service_role`;
      await sql`create table mktb_deploy.history (
        name text primary key, sha text not null, applied_at timestamptz not null default now())`;
    }
    const history = await sql`select name, sha from mktb_deploy.history order by name`;
    history.forEach(({name,sha},i) => {
      requireState(files[i]?.name === name && files[i]?.sha === sha, "Migration history differs at " + name);
    });
    const pending = files.slice(history.length);
    requireState(!checkOnly || !pending.length, "Pending migrations. Run ./mktb update.");
    for (const file of pending) {
      current = file.name;
      await sql.unsafe(file.source).simple();
      await sql`insert into mktb_deploy.history(name,sha) values(${file.name},${file.sha})`;
    }
    current = "permissions and readiness";
    if (!checkOnly) {
      await sql.unsafe(readFileSync("deploy/grants.sql","utf8")).simple();
      await sql`notify pgrst, 'reload schema'`;
    }
    await validate(sql);
    return pending.length;
  });
  console.log("Verified", files.length, "migrations. Applied", applied);
} catch (err) {
  console.error("Migration stopped at", current, err.code ?? "", err.message);
  process.exitCode = 1;
} finally {
  await db.end();
}
