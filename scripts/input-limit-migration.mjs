import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const directory = join(root, "supabase", "migrations");
const limits = JSON.parse(readFileSync(join(root, "lib", "input-limits.json"), "utf8"));
const columns = {
  projects: { name: "projectName", goal: "projectDescription" },
  sprints: { name: "sprintName", goal: "sprintGoal" },
  meetings: { title: "meetingTitle", description: "meetingDescription", link: "meetingLink" },
  tasks: { title: "taskTitle", description: "taskDescription" },
  subtasks: { title: "subtaskTitle" },
  comments: { body: "comment" },
  nudges: { message: "nudgeMessage" },
  profiles: { full_name: "profileName", title: "profileTitle", bio: "profileBio" },
  workspaces: { name: "workspaceName" },
  workspace_members: { title: "profileTitle" },
};

export function verifyInputLimitMigration({ write = false } = {}) {
  const latest = readdirSync(directory).filter((name) => /^\d+_input_text_limits\.sql$/.test(name)).sort().at(-1);
  if (!latest) throw new Error("No input text limits migration found");

  const rows = Object.entries(columns).map(([table, fields]) => {
    const rules = Object.entries(fields).map(([column, field]) => {
      if (!Number.isSafeInteger(limits[field]) || limits[field] <= 0) throw new Error(`Invalid limit for ${field}`);
      return [column, { field, max: limits[field] }];
    });
    return `    "${table}": ${JSON.stringify(Object.fromEntries(rules))}`;
  });
  const snapshot = `-- input-limits:begin\n  '{\n${rows.join(",\n")}\n  }'::jsonb\n-- input-limits:end`;
  const path = join(directory, latest);
  const original = readFileSync(path, "utf8");
  const content = original.replace(/\r\n/g, "\n");
  const marker = /-- input-limits:begin[\s\S]*?-- input-limits:end/;
  if (!marker.test(content)) throw new Error(`Missing limit markers in ${latest}`);
  const current = content.replace(marker, snapshot);
  if (content === current) return;
  if (!write) throw new Error("Database input limits differ from lib/input-limits.json. Generate a new migration with the matching limits.");
  writeFileSync(path, current);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  verifyInputLimitMigration({ write: process.argv.includes("--write") });
}
