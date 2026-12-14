import postgres from "postgres";
import { sqlDb, type Exec } from "./sql";
import type { Db } from "./db";
import type { Audit } from "./server";
import { auditArgs } from "./server";

let client: ReturnType<typeof postgres> | undefined;
function connection() {
  if (!process.env.MCP_DATABASE_URL) throw new Error("Not configured.");
  return client ??= postgres(process.env.MCP_DATABASE_URL, { prepare: false, max: 3, idle_timeout: 20, connect_timeout: 10 });
}
export type Transaction = { unsafe: Exec };
export type Begin = <T>(mode: "read only" | "read write", fn: (tx: Transaction) => Promise<T>) => Promise<T>;
const begin: Begin = async (mode, fn) => connection().begin(mode, tx => fn({
  unsafe: async (text, params) => [...await tx.unsafe(text, params as postgres.ParameterOrJSON<never>[])],
})) as never;

export function gateway<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> { return begin("read write", fn); }

export async function insertAudit(tx: Transaction, userId: string, clientId: string, entry: Parameters<Audit>[0]) {
  await tx.unsafe("insert into public.mcp_audit(user_id,client_id,tool,args,ok,error) values($1,$2,$3,$4::text::jsonb,$5,$6)",
    [userId, clientId, entry.tool, JSON.stringify(auditArgs(entry.args)), entry.ok, entry.error?.slice(0, 500) ?? null]);
}

export function userTransactions(start: Begin = begin) {
  return async function asUser<T>(userId: string, clientId: string, mode: "read" | "write", fn: (db: Db, audit: Audit) => Promise<T>): Promise<T> {
    return start(mode === "read" ? "read only" : "read write", async tx => {
      await tx.unsafe("set local statement_timeout = '8s'", []);
      await tx.unsafe("set local role authenticated", []);
      await tx.unsafe("select set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true)",
        [JSON.stringify({ sub: userId, role: "authenticated", aud: "authenticated", client_id: clientId }), userId]);
      const audit: Audit = async entry => {
        await tx.unsafe("set local role mcp_gateway", []);
        await insertAudit(tx, userId, clientId, entry);
      };
      return fn(sqlDb(tx.unsafe), audit);
    });
  };
}
export const asUser = userTransactions();
