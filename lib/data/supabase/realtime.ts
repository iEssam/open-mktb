import type { Row } from "./mappers";
import type { RtEvent } from "./rowstore";

export type ChangePayload = { table: string; eventType: "INSERT" | "UPDATE" | "DELETE"; new?: Record<string, unknown>; old?: Record<string, unknown>; commit_timestamp?: string; errors?: unknown };

export const STALE: RtEvent = { table: "*", type: "UPDATE", row: null, old: null, at: "" };

const filled = (o?: Record<string, unknown>) => (o && Object.keys(o).length ? (o as Row) : null);

export function routeChange(p: ChangePayload, workspaceId: string): RtEvent | null {
  if (p.errors) return STALE;
  if (p.eventType === "DELETE") return null;
  const row = filled(p.new);
  const at = p.commit_timestamp ?? "";
  if (row && "workspace_id" in row && row.workspace_id !== workspaceId) return null;
  if (p.table === "workspace_deletions") {
    if (!row || !row.old_key || typeof row.table_name !== "string") return STALE;
    return { table: row.table_name, type: "DELETE", row: null, old: row.old_key as Row, at };
  }
  return { table: p.table, type: p.eventType, row, old: filled(p.old), at };
}
