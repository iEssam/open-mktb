export type Row = Record<string, unknown>;

export type Filter = {
  eq?: Record<string, unknown>;
  neq?: Record<string, unknown>;
  in?: Record<string, readonly unknown[]>;
  is?: Record<string, null>;
  contains?: { column: string; text: string };
};

export type SelectOptions = {
  columns: string;
  filter?: Filter;
  order?: { column: string; ascending?: boolean; nullsFirst?: boolean }[];
  limit?: number;
  offset?: number;
};

export class DbError extends Error {
  constructor(message: string, readonly code: string | null = null) { super(message); this.name = "DbError"; }
}

export interface Db {
  select(table: string, options: SelectOptions): Promise<Row[]>;
  insert(table: string, row: Row): Promise<void>;
  rpc(name: string, args: Row): Promise<unknown>;
}


type Result = { data: Row[] | null; error: { message: string; code?: string } | null };
type Builder = PromiseLike<Result> & {
  eq(c: string, v: unknown): Builder; neq(c: string, v: unknown): Builder; in(c: string, v: readonly unknown[]): Builder; is(c: string, v: null): Builder;
  ilike(c: string, p: string): Builder; order(c: string, o?: { ascending?: boolean; nullsFirst?: boolean }): Builder; range(a: number, b: number): Builder; limit(n: number): Builder;
};
type Client = {
  from(table: string): { select(columns: string): Builder; insert(row: Row): PromiseLike<{ error: { message: string; code?: string } | null }> };
  rpc(name: string, args: Row): PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>;
};

export const likePattern = (text: string) => `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export function supabaseDb(client: unknown): Db {
  const c = client as Client;
  return {
    async select(table, o) {
      let q = c.from(table).select(o.columns);
      const f = o.filter ?? {};
      for (const [k, v] of Object.entries(f.eq ?? {})) q = q.eq(k, v);
      for (const [k, v] of Object.entries(f.neq ?? {})) q = q.neq(k, v);
      for (const [k, v] of Object.entries(f.in ?? {})) q = q.in(k, v);
      for (const k of Object.keys(f.is ?? {})) q = q.is(k, null);
      if (f.contains) q = q.ilike(f.contains.column, likePattern(f.contains.text));
      for (const ord of o.order ?? []) q = q.order(ord.column, { ascending: ord.ascending ?? true, nullsFirst: ord.nullsFirst });
      if (o.limit !== undefined) q = o.offset ? q.range(o.offset, o.offset + o.limit - 1) : q.limit(o.limit);
      const { data, error } = await q;
      if (error) throw new DbError(error.message, error.code ?? null);
      return data ?? [];
    },
    async insert(table, row) {
      const { error } = await c.from(table).insert(row);
      if (error) throw new DbError(error.message, error.code ?? null);
    },
    async rpc(name, args) {
      const { data, error } = await c.rpc(name, args);
      if (error) throw new DbError(error.message, error.code ?? null);
      return data;
    },
  };
}
