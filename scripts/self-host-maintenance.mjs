// Exercise the real CLI on a fresh project with the original localhost origin.
// Only synthetic credentials and a throwaway SQL migration are used.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { copyFileSync, existsSync, globSync, mkdirSync, mkdtempSync, readFileSync,
  rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { fixture } from "./self-host-fixture.mjs";

function cloneRelease(root) {
  const inputs = readFileSync(".dockerignore", "utf8").split(/\r?\n/)
    .filter(line => line.startsWith("!")).map(line => line.slice(1));
  for (const file of globSync([...inputs, "compose.yaml", "Dockerfile", ".dockerignore", "deploy/Caddyfile", "mktb"])) {
    if (!statSync(file).isFile()) continue;
    mkdirSync(dirname(join(root, file)), { recursive: true });
    copyFileSync(file, join(root, file));
  }
  mkdirSync(join(root, "deploy/.state"));
  mkdirSync(join(root, "backups"));
}

function cli(cwd, project, command, archive, expectedError) {
  const result = spawnSync(process.env.MKTB_TEST_SHELL || "sh", ["./mktb", command, ...(archive ? [archive] : [])], {
    cwd, encoding: "utf8", windowsHide: true, env: { ...process.env, MKTB_PROJECT: project },
    timeout: 900000, maxBuffer: 8 * 1024 * 1024,
  });
  const output = result.stdout + result.stderr;
  if (expectedError) {
    assert.ok(result.status !== 0 && expectedError.test(output), "Expected refusal for " + command);
  } else {
    if (result.status !== 0) {
      mkdirSync(join(cwd,"test-results"), {recursive:true});
      writeFileSync(join(cwd, "test-results/maintenance-error.log"), output, {mode:0o600});
      throw new Error("Failure running " + command + " in " + cwd);
    }
    console.log("PASS", command, project);
  }
  return output;
}

export async function rehearse({ page, email, password, userId, projectId, title }) {
  const config = fixture();
  const project = process.env.MKTB_PROJECT;
  const temporary = "mktb-test-restore-" + randomUUID().slice(0, 12);
  const login = async () => {
    const sb = createClient(config.API_URL, config.ANON_KEY, {auth:{persistSession:false,autoRefreshToken:false}});
    const result = await sb.auth.signInWithPassword({email,password});
    assert.equal(result.data.user?.id, userId);
    return sb;
  };
  const sb = await login();
  const avatar = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lJkAAAAASUVORK5CYII=", "base64");
  const key = userId + "/" + createHash("sha256").update(avatar).digest("hex");
  assert.ifError((await sb.storage.from("avatars").upload(key, avatar, {contentType:"image/png"})).error);
  async function fingerprint(client) {
    const records = [];
    for (const table of ["project_key_grants", "tasks", "project_members", "user_devices", "user_keys", "projects"]) {
      const query = client.from(table).select("*");
      const column = table.startsWith("user_") ? "user_id" : table === "projects" ? "id" : "project_id";
      const { data,error } = await query.eq(column, column === "user_id" ? userId : projectId);
      assert.ifError(error);
      assert.ok(data.length, "Missing " + table);
      records.push(data.map(row=>JSON.stringify(row)).sort());
    }
    return createHash("sha256").update(JSON.stringify(records)).digest("hex");
  }
  const before = await fingerprint(sb);
  async function verify() {
    const client = await login();
    assert.equal(await fingerprint(client), before);
    const result = await client.storage.from("avatars").download(key);
    assert.ifError(result.error);
    assert.deepEqual(Buffer.from(await result.data.arrayBuffer()), avatar);
    await page.goto(config.origin + "/projects/" + projectId + "/planning");
    await page.getByText(title,{exact:true}).waitFor();
    await page.goto("about:blank");
    console.log("PASS account, signed records, grants, avatar and browser decryption");
  }
  await page.goto("about:blank");
  const root = resolve("test-results");
  mkdirSync(root,{recursive:true});
  const copy = mkdtempSync(join(root,"maintenance-"));
  cloneRelease(copy);
  const source = process.cwd();
  const output = cli(source,project,"backup");
  const name = output.match(/Verified backup backups\/([\w-]+\.mktb)/)?.[1];
  assert.ok(name);
  cli(source,project,"restore",name,/clean checkout/);
  const archive = join(copy,"backups",name);
  const keyFile = join(copy,"deploy/.state/backup.key");
  copyFileSync(join("backups",name),archive);
  writeFileSync(keyFile,randomBytes(32),{mode:0o600});
  cli(copy,temporary,"restore",name,/authenticate/);
  copyFileSync("deploy/.state/backup.key",keyFile);
  const bytes = readFileSync(archive);
  bytes[bytes.length-1] ^= 1;
  writeFileSync(join(copy,"backups/broken.mktb"),bytes);
  cli(copy,temporary,"restore","broken.mktb",/authenticate/);
  const sql = join(copy,"supabase/migrations/20991231000000_rehearsal.sql");
  writeFileSync(sql,"select 1;\n");
  cli(copy,temporary,"restore",name,/requires original release/);
  unlinkSync(sql);
  assert.ok(!existsSync(join(copy,"deploy/.state/compose.env")));
  console.log("PASS wrong key, corrupt archive, wrong release and nonempty destination refused");
  cli(source,project,"stop");
  try {
    cli(copy,temporary,"restore",name);
    await verify();
    writeFileSync(sql,"create table mktb_deploy.rehearsal (id integer primary key);\n");
    cli(copy,temporary,"setup",undefined,/Release changed/);
    const previous = readFileSync(join(copy,"deploy/.state/release"),"utf8").trim();
    const update = cli(copy,temporary,"update");
    assert.ok(/Applied 1\b/.test(update));
    assert.ok(/Applied 0\b/.test(cli(copy,temporary,"doctor")));
    const rollback = update.match(/Verified backup backups\/([\w-]+\.mktb)/)?.[1];
    assert.ok(rollback && rollback !== name);
    assert.ok(cli(copy,temporary,"verify-backup",rollback).includes(previous));
    await verify();
    writeFileSync(sql,"select 1;\n");
    cli(copy,temporary,"update",undefined,/Migration history differs/);
    assert.ok(existsSync(join(copy,"deploy/.state/incomplete")));
    cli(copy,temporary,"start",undefined,/Incomplete maintenance/);
    console.log("PASS changed migration refused and restart blocked");
  } finally {
    if (existsSync(join(copy,"deploy/.state/compose.env"))) {
      const stopped = spawnSync("docker",["compose","-p",temporary,"--env-file","deploy/.state/compose.env",
        "-f","compose.yaml","down","--volumes","--rmi","local"], {cwd:copy,windowsHide:true});
      assert.equal(stopped.status,0,"Could not remove the temporary rehearsal stack");
      spawnSync("docker", ["image", "rm", temporary + "-operator"], {windowsHide:true});
    }
    cli(source,project,"start");
  }
  await verify();
  rmSync(copy,{recursive:true});
}
