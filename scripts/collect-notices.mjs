// Run after npm ci. Read package files as data without importing third-party code.
import { existsSync, lstatSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const parse = path => JSON.parse(readFileSync(path, "utf8"));
const hash = text => createHash("sha256").update(text).digest("hex");
const notice = /^(?:licen[cs]es?|copying|copyright|notices?|third[-_ ]party[-_ ](?:notices?|licen[cs]es?))(?:[. -].*)?$/i;

function collectFiles(dir, relative = "") {
  const results = [];
  for (const entry of readdirSync(join(dir, relative), { withFileTypes: true })) {
    const path = relative ? relative + "/" + entry.name : entry.name;
    if (entry.isDirectory() && entry.name !== "node_modules") results.push(...collectFiles(dir, path));
    if (entry.isFile() && notice.test(entry.name) && !/\.(js|ts|map|json|css)$/i.test(entry.name)) results.push(path);
  }
  return results.sort();
}

export function collect(root) {
  const lock = parse(join(root, "package-lock.json"));
  const packages = [], missing = [], absentOptional = [];
  const texts = new Map();
  for (const path of Object.keys(lock.packages).sort()) {
    if (path === "") continue;
    if (!/^(?:node_modules\/(?:@[\w.-]+\/)?[\w.-]+\/?)+$/.test(path) || path.split("/").some(x => x === ".." || x === ".")) {
      throw new Error("Invalid dependency path");
    }
    const entry = lock.packages[path];
    const dir = join(root, path);
    if (!existsSync(dir) && entry.optional) {
      absentOptional.push(path);
      continue;
    }
    if (!existsSync(dir) || !lstatSync(dir).isDirectory()) throw new Error("Missing package " + path);
    const pkg = parse(join(dir, "package.json"));
    if (pkg.version !== entry.version) throw new Error("Version mismatch for " + path);
    const documents = [];
    for (const file of collectFiles(dir)) {
      const text = readFileSync(join(dir, file), "utf8").replace(/\r\n/g, "\n").trim();
      if (!text) continue;
      const id = hash(text);
      if (!texts.has(id)) texts.set(id, { paths: [], text });
      texts.get(id).paths.push(path + "/" + file);
      documents.push({ file, id });
    }
    const license = entry.license ?? pkg.license ?? "UNKNOWN";
    if (!documents.some(doc => !doc.file.includes("/")) || license === "UNKNOWN") missing.push(path);
    packages.push({ path, name: pkg.name, version: pkg.version, license, documents });
  }

  const styles = ["planets", "shapes"].map(name => {
    const { meta } = parse(join(root, "node_modules/@dicebear/styles/dist", name + ".min.json"));
    if (meta?.license?.name !== "CC0 1.0" || !meta.license.text || meta.creator?.name !== "DiceBear") {
      throw new Error("Review changed DiceBear style " + name);
    }
    return meta.license.text;
  });
  const report = { platform: process.platform, arch: process.arch, packages, missing, absentOptional, styles };
  const text = [
    "MKTB third-party notices",
    "Installed npm packages for this build, including build tools. Some may be absent from the runtime.",
    "The review inventory lists uninstalled optional packages and missing package-level notices.",
    "Base images and external services require separate review.",
    "", "Avatar styles", ...styles, "", "Packages",
    ...packages.map(p => p.path + " " + p.version + " | " + p.license),
    "", "Review required for packages without a top-level notice or license label", ...missing,
    ...Array.from(texts.values(), item => ["", "----", ...item.paths, "", item.text].join("\n")),
    "",
  ].join("\n");
  return { text, report };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { text, report } = collect(process.cwd());
  writeFileSync("THIRD-PARTY-NOTICES.txt", text);
  writeFileSync("NOTICE-REVIEW.json", JSON.stringify(report, null, 2) + "\n");
  console.log(report.packages.length, "installed packages,", report.missing.length, "require notice review");
}
