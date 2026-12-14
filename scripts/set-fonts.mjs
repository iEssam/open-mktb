// Build-time choice. The unselected Next.js font module never enters the application bundle.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const [profile, ...extra] = process.argv.slice(2);
if (!["open", "thmanyah"].includes(profile) || extra.length) {
  throw new Error("Usage: node scripts/set-fonts.mjs open|thmanyah");
}
const root = new URL("../", import.meta.url);
const modulePath = "./app/fonts-" + profile + ".ts";
const source = readFileSync(new URL(modulePath, root), "utf8");
for (const [, name] of source.matchAll(/"(\.\/fonts\/[^"]+\.woff2)"/g)) {
  const file = new URL(name, new URL(modulePath, root));
  if (readFileSync(file).toString("ascii", 0, 4) !== "wOF2") {
    throw new Error("Expected a WOFF2 font at " + fileURLToPath(file));
  }
}
const configPath = new URL("tsconfig.json", root);
const config = JSON.parse(readFileSync(configPath, "utf8"));
config.compilerOptions.paths["@mktb/fonts"] = [modulePath];
writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n");
console.log("Selected", profile, "for the next build. See docs/FONTS.md before updating an installation.");
