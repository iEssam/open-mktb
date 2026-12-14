import { DbError, likePattern, type Db, type Row } from "./db";

export type Exec = (text: string, params: unknown[]) => Promise<Row[]>;
const ident = (s: string) => {
  if (!/^[a-z_]+$/.test(s)) throw new Error("Invalid SQL identifier");
  return `"${s}"`;
};

const isJson = (v: unknown) => !!v && typeof v === "object" && !(v instanceof Date) && !(v instanceof Uint8Array);

export function sqlDb(exec: Exec): Db {
  const run: Exec = async (text, params) => {
    try { return await exec(text, params); }
    catch (e) { const err = e as { message: string; code?: string }; throw new DbError(err.message, err.code ?? null); }
  };
  return {
    async select(table, o) {
      const args: unknown[] = [], where: string[] = [];
      const param = (v: unknown) => { args.push(v); return `$${args.length}`; };
      const cond = (k: string, op: string, v: unknown) => where.push(`${ident(k)} ${op} ${param(v)}`);
      const f = o.filter ?? {};
      for (const [k, v] of Object.entries(f.eq ?? {})) cond(k, "=", v);
      for (const [k, v] of Object.entries(f.neq ?? {})) cond(k, "<>", v);
      for (const [k, v] of Object.entries(f.in ?? {})) where.push(`${ident(k)} = any(${param(v)})`);
      for (const k of Object.keys(f.is ?? {})) where.push(`${ident(k)} is null`);
      if (f.contains) cond(f.contains.column, "ilike", likePattern(f.contains.text));
      const order = (o.order ?? []).map(x => `${ident(x.column)} ${x.ascending === false ? "desc" : "asc"}${x.nullsFirst === undefined ? "" : x.nullsFirst ? " nulls first" : " nulls last"}`).join(",");
      return run(`select ${o.columns.split(",").map(ident).join(",")} from public.${ident(table)}${where.length ? ` where ${where.join(" and ")}` : ""}${order ? ` order by ${order}` : ""}${o.limit !== undefined ? ` limit ${param(o.limit)}` : ""}${o.offset !== undefined ? ` offset ${param(o.offset)}` : ""}`, args);
    },
    async insert(table, row) {
      const keys = Object.keys(row);
      await run(`insert into public.${ident(table)}(${keys.map(ident).join(",")}) values(${keys.map((k, i) => isJson(row[k]) ? `$${i + 1}::text::jsonb` : `$${i + 1}`).join(",")})`, keys.map(k => isJson(row[k]) ? JSON.stringify(row[k]) : row[k]));
    },
    async rpc(name, args) {
      if (name !== "commit_workspace_records") throw new Error("Unsupported RPC");
      return (await run("select public.commit_workspace_records($1,$2,$3::text::jsonb)", [args.operation_id, args.w, JSON.stringify(args.steps)]))[0];
    },
  };
}
