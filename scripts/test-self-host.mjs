// Integration test for a fresh disposable installation. Never use an operator's instance.
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { chromium } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

import { fixture } from "./self-host-fixture.mjs";

const { origin, email, ANON_KEY, bootstrap } = fixture();
const password = "T7!" + randomBytes(20).toString("hex");
const initial = bootstrap().split(/\r?\n/).find(x => x.startsWith(origin + "/auth/accept?"));
assert.ok(initial, "Expected a fresh instance with incomplete setup");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });

async function onboard(link, name) {
  assert.equal(new URL(link).origin, origin);
  const ctx = await browser.newContext({ baseURL: origin });
  const page = await ctx.newPage();
  await page.goto(link);
  await page.waitForLoadState("networkidle");
  await page.locator("button").last().click();
  await page.waitForURL("**/auth/set-password");
  await page.locator("input[type=password]").nth(0).fill(password);
  await page.locator("input[type=password]").nth(1).fill(password);
  await page.locator("form button[type=submit]").click();
  await page.waitForURL("**/onboarding");
  await page.locator("input[autocomplete=name]").fill(name);
  await page.locator("form button[type=submit]").click();
  await page.waitForURL("**/workspaces");
  await page.waitForLoadState("networkidle");
  return page;
}

async function checkRealtime(sb, workspace, user, privateMember, privateWorkspace) {
  const channel = sb.channel("setup-check");
  const title = "Operator " + Date.now();
  let timer;
  try {
    await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error("Realtime delivery timed out")), 30000);
      // The socket may join before the Postgres subscription is registered.
      channel.on("system", {}, async event => {
        if (event.extension !== "postgres_changes" || event.status !== "ok") return;
        const foreign = await privateMember.from("workspace_members").update({ title })
          .eq("workspace_id", privateWorkspace).select("workspace_id");
        if (foreign.error || foreign.data.length !== 1) return reject(new Error("Missing control write"));
        const { error } = await sb.from("workspace_members").update({ title })
          .eq("workspace_id", workspace).eq("user_id", user);
        if (error) reject(error);
      }).on("postgres_changes", { event: "UPDATE", schema: "public", table: "workspace_members" }, event => {
        if (event.new.workspace_id === privateWorkspace) reject(new Error("Private event leaked"));
        if (event.new.title === title && event.new.user_id === user) resolve();
      }).subscribe(status => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") reject(new Error(status));
      });
    });
  } finally {
    clearTimeout(timer);
    await sb.removeChannel(channel);
    await sb.realtime.disconnect();
  }
}

try {
  for (const path of ["/backend/auth/v1/signup", "/backend/auth/v1/admin/users", "/.well-known/apple-app-site-association", "/api/mcp", "/demo"]) {
    assert.equal((await fetch(origin + path)).status, 404, path);
  }
  const owner = await onboard(initial, "Test Operator");
  const list = async page => (await (await page.request.get("/api/workspaces")).json()).workspaces;
  const [workspace] = await list(owner);
  assert.equal(workspace.role, "owner");
  assert.equal(workspace.is_default, true);
  const response = await owner.request.post("/api/workspaces/" + workspace.id + "/invitations", {
    headers: { Origin: origin }, data: { email: "member@example.invalid", role: "member" },
  });
  assert.equal(response.status(), 200);
  const member = await onboard((await response.json()).link, "Test Member");
  assert.equal((await list(member))[0].role, "member");
  assert.equal((await member.request.get("/api/admin/people")).status(), 403);
  const repeat = bootstrap();
  assert.ok(repeat.includes("already initialized") && !repeat.includes("token_hash"));

  const sb = createClient(origin + "/backend", ANON_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  assert.ifError(error);
  const user = data.user.id;
  const bytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lJkAAAAASUVORK5CYII=", "base64");
  const key = user + "/" + createHash("sha256").update(bytes).digest("hex");
  const photos = sb.storage.from("avatars");
  for (let i = 0; i < 2; i++) {
    assert.ifError((await photos.upload(key, bytes, { contentType: "image/png", upsert: true })).error);
  }
  const file = await photos.download(key);
  assert.ifError(file.error);
  assert.deepEqual(Buffer.from(await file.data.arrayBuffer()), bytes);
  const post = (page, path, data) => page.request.post(path, { headers: { Origin: origin }, data });
  const created = await post(member, "/api/workspaces", { name: "Private office" });
  assert.equal(created.status(), 200);
  const { id } = await created.json();
  const invitations = "/api/workspaces/" + id + "/invitations";
  const other = "private@example.invalid";
  const invite = await post(member, invitations, { email: other, role: "member" });
  assert.equal(invite.status(), 200);
  const isolated = await onboard((await invite.json()).link, "Private Member");
  assert.deepEqual((await list(isolated)).map(w => w.id), [id]);
  assert.deepEqual((await list(owner)).map(w => w.id), [workspace.id]);
  assert.equal((await owner.request.patch("/api/workspaces", {
    headers: { Origin: origin }, data: { workspaceId: id },
  })).status(), 403);
  const privateMember = createClient(origin + "/backend", ANON_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
  const signedIn = await privateMember.auth.signInWithPassword({ email: other, password });
  assert.ifError(signedIn.error);
  const privateId = signedIn.data.user.id;
  const projectId = randomUUID();
  const payload = { workspaceId: id, projectId, expectedRevision: 0, memberIds: [privateId],
    supervisorIds: [privateId], patch: { name: "Private project" } };
  const result = await privateMember.rpc("commit_plain_project", { operation_id: randomUUID(), payload });
  assert.ifError(result.error);
  const visible = await privateMember.from("projects").select("id").eq("id", projectId).single();
  assert.ifError(visible.error);
  assert.equal(visible.data.id, projectId);
  const hidden = await sb.from("projects").select("id").eq("id", projectId);
  assert.ifError(hidden.error);
  assert.deepEqual(hidden.data, [], "Platform administrator cannot read a private workspace project");
  const denied = await sb.rpc("commit_plain_project", {
    operation_id: randomUUID(), payload: { ...payload, expectedRevision: 1, patch: { name: "Forbidden edit" } },
  });
  assert.equal(denied.error?.code, "42501");
  for (const [client, foreign] of [[sb, id], [privateMember, workspace.id]]) {
    const rows = await client.from("workspace_members").select("workspace_id").eq("workspace_id", foreign);
    assert.ifError(rows.error);
    assert.deepEqual(rows.data, []);
  }
  const path = "/api/avatar/" + key.replace("/", "?v=");
  assert.equal((await member.request.get(path)).status(), 200);
  assert.equal((await isolated.request.get(path)).status(), 404);
  assert.ok((await privateMember.storage.from("avatars").download(key)).error);
  assert.ok((await privateMember.storage.from("avatars").upload(key, bytes, { contentType: "image/png", upsert: true })).error);
  for (let i = 0; i < 2; i++) await checkRealtime(sb, workspace.id, user, privateMember, id);
  console.log("Passed workspace isolation, private avatar access and Realtime reconnect.");
  console.log("Passed setup, onboarding, invitations, roles, login, avatar storage and Realtime.");
} finally {
  await browser.close();
}
