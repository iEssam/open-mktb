// Run only inside the offline maintenance container. No Docker socket or network.
import { spawn } from "node:child_process";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { appendFileSync, chownSync, copyFileSync, createReadStream, createWriteStream,
  existsSync, globSync, lstatSync, openSync, closeSync, readFileSync, readSync, renameSync,
  statSync, unlinkSync, writeFileSync } from "node:fs";
import { Writable } from "node:stream";
import { pipeline } from "node:stream/promises";

const [action, name, uid, gid] = process.argv.slice(2);
const volumes = ["db-data", "db-config", "objects", "certificates"];
const keyPath = "/data/config/.state/backup.key";
const releasePath = "/data/config/.state/release";
const magic = Buffer.from("MKTB001\n");
const headerSize = magic.length + 64 + 12;
const tagSize = 16;
const tarOptions = ["--numeric-owner", "--xattrs", "--acls"];
function check(ok, message) {
  if (!ok) throw new Error(message);
}

// Hash the actual build inputs (including SQL), not the mutable name of a Git branch.
function release() {
  process.chdir("/source");
  const hash = createHash("sha256").update(process.arch);
  const patterns = readFileSync(".dockerignore", "utf8").split(/\r?\n/)
    .filter(line => line.startsWith("!")).map(line => line.slice(1));
  for (const path of globSync([...patterns, "compose.yaml", "Dockerfile", ".dockerignore", "deploy/Caddyfile"]).sort()) {
    const stat = lstatSync(path);
    if (stat.isDirectory()) continue;
    check(stat.isFile(), "Unsupported release input: " + path);
    let bytes = readFileSync(path);
    if (/\.(sql|ts|tsx|js|jsx|mjs|json|yaml|css|md|svg|txt)$|Dockerfile$|Caddyfile$|dockerignore$/.test(path)) {
      bytes = Buffer.from(bytes.toString("utf8").replace(/\r\n/g, "\n"));
    }
    hash.update(JSON.stringify([path, bytes.length])).update(bytes);
  }
  return hash.digest("hex");
}

function key() {
  const bytes = readFileSync(keyPath);
  check(bytes.length === 32, "Invalid backup key");
  return bytes;
}

function tar(args, extract = false) {
  const child = spawn("tar", [...tarOptions, ...args], {
    cwd: "/data", stdio: extract ? ["pipe", "ignore", "inherit"] : ["ignore", "pipe", "inherit"],
  });
  const done = new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", code => code === 0 ? resolve() : reject(new Error("Archive operation failed")));
  });
  return { stream: extract ? child.stdin : child.stdout, done };
}

async function decrypt(path, extract = false) {
  const end = statSync(path).size - tagSize;
  check(end > headerSize, "Truncated backup");
  const header = Buffer.alloc(headerSize), tag = Buffer.alloc(tagSize);
  const fd = openSync(path, "r");
  try {
    check(readSync(fd, header, 0, header.length, 0) === headerSize &&
      readSync(fd, tag, 0, tagSize, end) === tagSize &&
      header.subarray(0, magic.length).equals(magic), "Invalid backup format");
  } finally { closeSync(fd); }
  const decipher = createDecipheriv("aes-256-gcm", key(), header.subarray(-12));
  decipher.setAAD(header);
  decipher.setAuthTag(tag);
  const sink = extract ? tar(["--keep-old-files", "-xzf", "-"], true)
    : { stream: new Writable({ write(_chunk, _encoding, done) { done(); } }) };
  await Promise.all([pipeline(createReadStream(path, { start: headerSize, end: end - 1 }), decipher, sink.stream), sink.done]);
  return header.toString("ascii", magic.length, headerSize - 12);
}

async function backup(path) {
  check(!existsSync("/data/db-data/postmaster.pid") && existsSync("/data/db-data/PG_VERSION"),
    "Database missing or not cleanly stopped");
  const version = readFileSync(releasePath, "utf8").trim();
  check(/^[0-9a-f]{64}$/.test(version), "Missing installed release fingerprint");
  const iv = randomBytes(12);
  const header = Buffer.concat([magic, Buffer.from(version), iv]);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(header);
  const inputs = [...volumes, "config/instance.env", "config/.state/compose.env", "config/.state/release"];
  if (existsSync("/data/config/optional.env")) inputs.push("config/optional.env");
  for (const file of inputs.slice(volumes.length)) check(lstatSync("/data/" + file).isFile(), "Invalid config file");
  const temp = path + ".partial";
  check(!existsSync(path), "Backup already exists");
  writeFileSync(temp, header, { flag: "wx", mode: 0o600 });
  try {
    const archive = tar(["-czf", "-", ...inputs]);
    await Promise.all([pipeline(archive.stream, cipher, createWriteStream(temp, { flags: "a" })), archive.done]);
    appendFileSync(temp, cipher.getAuthTag(), { flush: true });
    await decrypt(temp);
    chownSync(temp, Number(uid), Number(gid));
    renameSync(temp, path);
    console.log("Verified backup", "backups/" + name, "release", version);
  } finally {
    if (existsSync(temp)) unlinkSync(temp);
  }
}

async function main() {
  if (action === "release") return console.log(release());
  if (action === "key") {
    if (!existsSync(keyPath)) {
      check(!globSync("/backups/*.mktb").length, "Restore the original backup.key before continuing");
      writeFileSync(keyPath, randomBytes(32), { mode: 0o600, flag: "wx", flush: true });
      console.log("Save deploy/.state/backup.key separately offline. Losing it makes recovery impossible.");
    }
    key();
    return;
  }
  check(/^[A-Za-z0-9_-]+\.mktb$/.test(name), "Invalid backup name");
  const path = "/backups/" + name;
  if (action === "backup") return backup(path);
  if (action === "verify") return console.log(await decrypt(path));
  check(action === "restore", "Unknown operation");
  // Reauthenticate a private, immutable copy before sending any bytes to tar.
  const copy = "/tmp/restore.mktb";
  copyFileSync(path, copy);
  const version = await decrypt(copy);
  check(version === release(), "Restore requires the original release and architecture");
  await decrypt(copy, true);
  check(readFileSync(releasePath, "utf8").trim() === version, "Inconsistent release metadata");
}
main().catch(error => {
  console.error("Snapshot operation failed:", error.message);
  process.exitCode = 1;
});
