import type { IntegrationItem } from "./types";

export function externalCodeAttention(items: IntegrationItem[]): "bad" | "warn" | null {
  const latest = new Map<string, IntegrationItem>();
  for (const item of items) {
    if (item.kind === "merge_request") continue;
    const key = `${item.connection_id}:${item.kind}:${item.environment ?? ""}`;
    const previous = latest.get(key);
    if (!previous || previous.occurred_at < item.occurred_at) latest.set(key, item);
  }
  if ([...latest.values()].some(item => item.state === "failed")) return "bad";
  return items.some(item => item.kind === "merge_request" && item.state === "open" && item.review === "changes") ? "warn" : null;
}
