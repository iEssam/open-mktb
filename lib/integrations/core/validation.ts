export function repositoryLocation(value: unknown): { baseUrl: string; path: string } | null {
  if (typeof value !== "string" || value.length > 512) return null;
  try {
    const url = new URL(value);
    const path = url.pathname.replace(/^\/+|\/+$/g, "").replace(/\.git$/, "");
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
      !/^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+$/.test(path) || path.split("/").some(p => p === "." || p === "..")) return null;
    return { baseUrl: url.origin, path };
  } catch { return null; }
}
export const externalId = (value: unknown): string | null => {
  if (typeof value === "number" && !Number.isSafeInteger(value)) return null;
  if (typeof value !== "number" && typeof value !== "string") return null;
  const text = String(value);
  return /^[1-9]\d{0,15}$/.test(text) ? text : null;
};
const TASK_KEY = "[A-Za-z][A-Za-z0-9]{0,19}-[1-9]\\d{0,9}";
const SUBTASK_KEY = `${TASK_KEY}-[1-9]\\d{0,9}`;
const KEY = `(?:${SUBTASK_KEY}|${TASK_KEY})(?![A-Za-z0-9])`;
const CLOSING = new RegExp(`(?<![A-Za-z0-9])(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\\b:?\\s+(${KEY}(?:\\s*(?:,|&|and)\\s*${KEY})*)`, "gi");
export function closingKeys(...values: unknown[]): string[] {
  return [...new Set(values.filter((v): v is string => typeof v === "string").flatMap(text =>
    [...text.matchAll(CLOSING)].flatMap(m => m[1].match(new RegExp(KEY, "gi")) ?? []).map(key => key.toUpperCase())))].slice(0, 50);
}

function subtaskPattern(flags: string): RegExp {
  return new RegExp(`(?<![A-Za-z0-9])${SUBTASK_KEY}(?![A-Za-z0-9])`, flags);
}

export function requestReferences(branch: unknown, title?: unknown, body?: unknown) {
  const subtaskKey = typeof branch === "string" ? branch.match(subtaskPattern("i"))?.[0].toUpperCase() : undefined;
  const directKeys = (...values: unknown[]) => taskKeys(...values.map(value =>
    typeof value === "string" ? value.replace(subtaskPattern("gi"), " ") : value,
  ));
  return {
    ...(subtaskKey ? { subtaskKey } : {}),
    taskKeys: directKeys(branch, title, body),
    titleKeys: directKeys(branch, title),
    closingKeys: closingKeys(title, body),
  };
}
export function taskKeys(...values: unknown[]): string[] {
  return [...new Set(values.filter((v): v is string => typeof v === "string").flatMap(text =>
    [...text.matchAll(/(?:^|[^A-Za-z0-9])([A-Za-z][A-Za-z0-9]{0,19}-[1-9]\d{0,9})(?![A-Za-z0-9])/g)].map(m => m[1].toUpperCase())
  ))].slice(0, 50);
}
