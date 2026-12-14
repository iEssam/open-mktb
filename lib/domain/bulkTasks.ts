
import { assertByteLimit, ImportLimitError, INPUT_LIMITS } from "../inputLimits";

export interface TaskDraft {
  title: string;
  description: string;
}

const BULLET = /^\s*(?:[-*•·◦▪–—]+|\(?[\d٠-٩]{1,3}[.)\-]|\[[ xX✓]?\])\s*/;
const stripBullets = (line: string) => {
  let t = line;
  for (let i = 0; i < 2; i++) t = t.replace(BULLET, "");
  return t.replace(/\s+/g, " ").trim();
};

export function parseTaskPaste(input: string): TaskDraft[] {
  assertByteLimit("bulkBytes", input);
  const text = input.replace(/\r\n?/g, "\n").trim();
  if (!text) return [];
  const blocks = /\n[ \t]*\n/.test(text);
  const drafts = !blocks
    ? text.split("\n").map(stripBullets).filter(Boolean).map((title) => ({ title, description: "" }))
    : text
    .split(/\n[ \t]*\n+/)
    .map((block) => block.split("\n").map((l) => l.trimEnd()).filter((l) => l.trim()))
    .filter((lines) => lines.length > 0)
    .map(([first, ...rest]) => ({ title: stripBullets(first), description: rest.map((l) => l.trim()).join("\n") }))
    .filter((d) => d.title);
  if (drafts.length > INPUT_LIMITS.bulkTasks) throw new ImportLimitError("bulkTasks");
  return drafts;
}
