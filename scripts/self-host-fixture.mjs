import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

export function fixture() {
  const env = "deploy/.state/compose.env";
  const { MKTB_URL, MKTB_ADMIN_EMAIL, ANON_KEY, SERVICE_KEY } = parseEnv(readFileSync(env, "utf8"));
  const project = process.env.MKTB_PROJECT;
  assert.match(project ?? "", /^mktb-test-[a-z0-9-]+$/);
  assert.equal(readFileSync("deploy/.state/project", "utf8").trim(), project);
  assert.match(MKTB_URL, /^http:\/\/localhost:\d+$/);
  assert.equal(MKTB_ADMIN_EMAIL, "operator@example.invalid");
  const run = (args = [], input) => {
    const result = spawnSync("docker", [
      "compose", "-p", project, "--env-file", env, "-f", "compose.yaml",
      "run", "--rm", "--no-deps", "-T", "bootstrap", ...args,
    ], { input, encoding: "utf8", windowsHide: true });
    // Never include bootstrap links, Auth responses or credentials in test output.
    assert.equal(result.status, 0, "Disposable bootstrap container failed");
    return result.stdout;
  };
  return {
    API_URL: MKTB_URL + "/backend", ANON_KEY, SERVICE_ROLE_KEY: SERVICE_KEY,
    origin: MKTB_URL, email: MKTB_ADMIN_EMAIL, bootstrap: () => run(),
    createOwner(email, password) {
      // Auth admin operations are deliberately unavailable through public Caddy routes.
      const code = `
        const {createClient} = require("@supabase/supabase-js");
        const client = createClient(process.env.SUPABASE_INTERNAL_URL, process.env.SUPABASE_SECRET_KEY);
        const user = JSON.parse(require("node:fs").readFileSync(0,"utf8"));
        client.auth.admin.createUser(user).then(({data,error}) => {
          if (error) process.exit(1);
          console.log(data.user.id);
        });`;
      const id = run(["node", "-e", code], JSON.stringify({email, password, email_confirm:true})).trim().split(/\s+/).at(-1);
      assert.match(id, /^[0-9a-f-]{36}$/);
      return {user:{id}};
    },
  };
}
