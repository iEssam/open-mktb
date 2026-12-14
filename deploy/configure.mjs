import { randomBytes, createHmac } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseEnv } from "node:util";

const { MKTB_URL, MKTB_ADMIN_EMAIL } = parseEnv(readFileSync("instance.env", "utf8"));
if (!MKTB_URL || !URL.canParse(MKTB_URL)) throw new Error("Set MKTB_URL in deploy/instance.env.");
const site = new URL(MKTB_URL);
const local = site.protocol === "http:" && site.hostname === "localhost" && Number(site.port) >= 1024;
if (site.origin !== MKTB_URL || (!local && (site.protocol !== "https:" || site.port || !/^[a-z0-9.-]+$/.test(site.hostname)))) {
  throw new Error("Use https://office.example.com or http://localhost:3480 without a path or trailing slash.");
}
if (!MKTB_ADMIN_EMAIL || !/^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]+$/i.test(MKTB_ADMIN_EMAIL) || MKTB_ADMIN_EMAIL.length > 254) {
  throw new Error("Set MKTB_ADMIN_EMAIL to your first administrator's address.");
}

const hex = n => randomBytes(n).toString("hex");
const encode = x => Buffer.from(JSON.stringify(x)).toString("base64url");
function key(secret, role) {
  const iat = Math.floor(Date.now() / 1000);
  const body = encode({ typ: "JWT", alg: "HS256" }) + "." + encode({ role, iss: "supabase", iat, exp: iat + 315360000 });
  return body + "." + createHmac("sha256", secret).update(body).digest("base64url");
}
const path = ".state/compose.env";
if (existsSync(path)) {
  const current = parseEnv(readFileSync(path, "utf8"));
  if (current.MKTB_URL !== site.origin || current.MKTB_ADMIN_EMAIL !== MKTB_ADMIN_EMAIL.toLowerCase()) {
    throw new Error("Instance URL and bootstrap email are locked after setup. Restore the original instance.env.");
  }
  for (const name of ["DB_PASS", "JWT_SECRET", "ANON_KEY", "SERVICE_KEY", "REALTIME_KEY", "REALTIME_SECRET", "RELEASE_COOKIE"]) {
    if (!current[name]) throw new Error("Incomplete instance credentials. Restore the original .state directory.");
  }
} else {
  const JWT_SECRET = hex(32);
  const config = {
    MKTB_URL: site.origin, MKTB_ADMIN_EMAIL: MKTB_ADMIN_EMAIL.toLowerCase(),
    PUBLIC_SITE: local ? "http://localhost" : site.origin,
    HTTP_BIND: local ? "127.0.0.1:" + site.port : "80",
    HTTPS_BIND: local ? "127.0.0.1::443" : "443:443",
    DB_PASS: hex(32), JWT_SECRET,
    ANON_KEY: key(JWT_SECRET, "anon"), SERVICE_KEY: key(JWT_SECRET, "service_role"),
    REALTIME_KEY: hex(8), REALTIME_SECRET: hex(64), RELEASE_COOKIE: hex(32),
  };
  writeFileSync(path, Object.entries(config).map(([k,v]) => k + "=" + v).join("\n") + "\n", { mode: 0o600, flag: "wx" });
}
