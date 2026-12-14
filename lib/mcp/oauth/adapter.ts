import { AsyncLocalStorage } from "node:async_hooks";
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import type { Adapter, AdapterPayload } from "oidc-provider";
import { gateway, type Transaction } from "../gateway";
import { sha256 } from "./crypto";

export function oauthKey() {
  const secret = process.env.MCP_OAUTH_SECRET ?? "";
  if (!/^[A-Za-z0-9_-]{43}$/.test(secret)) throw new Error("MCP_OAUTH_SECRET is not configured.");
  return Buffer.from(hkdfSync("sha256", Buffer.from(secret, "base64url"), "mktb-oauth", "storage", 32));
}
const tokenModels = new Set(["AccessToken", "RefreshToken", "AuthorizationCode", "RegistrationAccessToken"]);
const subjects = new Set(["Grant", ...tokenModels]);
export function providerStorage(run = gateway, key: () => Buffer = oauthKey) {
  const context = new AsyncLocalStorage<Transaction>();
  const transaction = <T>(fn: (tx: Transaction) => Promise<T>): Promise<T> => {
    const current = context.getStore();
    return current ? fn(current) : run(tx => context.run(tx, () => fn(tx)));
  };
  const seal = (name: string, idHash: Buffer, payload: AdapterPayload) => {
    const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", key(), iv);
    cipher.setAAD(Buffer.concat([Buffer.from(name), idHash]));
    const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload)), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), encrypted]);
  };
  const open = (name: string, hash: Buffer, bytes: Uint8Array): AdapterPayload => {
    const data = Buffer.from(bytes), decipher = createDecipheriv("aes-256-gcm", key(), data.subarray(0, 12));
    decipher.setAAD(Buffer.concat([Buffer.from(name), hash]));
    decipher.setAuthTag(data.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8"));
  };
  function adapter(name: string): Adapter {
    const read = async (column: "hash" | "uid_hash", value: string): Promise<AdapterPayload | undefined> => transaction(async tx => {
      const hash = sha256(value);
      if (subjects.has(name)) await tx.unsafe(`select g.user_id from mcp.provider_records r join mcp.families f on f.id=r.grant_id join mcp.grants g using(user_id,client_id) where r.model=$1 and r.${column}=$2 for update of g`, [name, hash]);
      const [row] = await tx.unsafe(`select * from mcp.provider_records where model=$1 and ${column}=$2 and expires_at>now()`, [name, hash]);
      if (!row) return undefined;
      const data = open(name, Buffer.from(row.hash as Uint8Array), row.payload as Uint8Array);
      if (column === "hash") data.jti = value;
      if (row.consumed_at) data.consumed = Math.floor(new Date(row.consumed_at as string).getTime() / 1000);
      return data;
    });
    return {
      async upsert(id, input, ttl) {
        await transaction(async tx => {
          const data = structuredClone(input), hash = sha256(id);
          if (name === "Client") {
            const secret = typeof data.client_secret === "string" ? sha256(data.client_secret) : null;
            delete data.client_secret;
            await tx.unsafe("insert into mcp.clients(id,name,client_uri,redirect_uris,auth_method,secret_hash,metadata) values($1,$2,$3,$4,$5,$6,$7::text::jsonb) on conflict(id) do update set metadata=excluded.metadata", [id, data.client_name || "Unnamed app", data.client_uri ?? null, data.redirect_uris, data.token_endpoint_auth_method ?? "none", secret, JSON.stringify(data)]);
            return;
          }
          if (name === "Grant") {
            await tx.unsafe("insert into mcp.families(id,user_id,client_id) values($1,$2,$3) on conflict(id) do nothing", [id, data.accountId, data.clientId]);
          }
          if (tokenModels.has(name)) delete data.jti;
          const family = name === "Grant" ? id : subjects.has(name) ? data.grantId ?? null : null;
          await tx.unsafe("insert into mcp.provider_records(model,hash,payload,grant_id,uid_hash,expires_at) values($1,$2,$3,$4,$5,now()+$6*interval '1 second') on conflict(model,hash) do update set payload=excluded.payload, expires_at=excluded.expires_at", [name, hash, seal(name, hash, data), family, data.uid ? sha256(data.uid) : null, ttl ?? 30 * 86400]);
          if (name === "AccessToken") {
            await tx.unsafe("update mcp.grants set last_used_at=now() where user_id=$1 and client_id=$2", [data.accountId, data.clientId]);
            await tx.unsafe("update mcp.clients set last_used_at=now() where id=$1", [data.clientId]);
          }
        });
      },
      async find(id) {
        if (name !== "Client") return read("hash", id);
        return transaction(async tx => {
          const [r] = await tx.unsafe("select metadata,secret_hash from mcp.clients where id=$1", [id]);
          if (!r) return undefined;
          return { ...r.metadata as AdapterPayload, ...(r.secret_hash ? { client_secret: `sha256:${Buffer.from(r.secret_hash as Uint8Array).toString("hex")}` } : {}) };
        });
      },
      findByUid: uid => read("uid_hash", uid),
      async findByUserCode() { return undefined; },
      async consume(id) {
        await transaction(async tx => {
          const rows = await tx.unsafe("update mcp.provider_records set consumed_at=now() where model=$1 and hash=$2 and consumed_at is null returning hash", [name, sha256(id)]);
          if (!rows.length) throw new Error("OAuth artifact already consumed");
        });
      },
      async destroy(id) {
        await transaction(async tx => {
          if (name === "Client") await tx.unsafe("delete from mcp.clients where id=$1", [id]);
          else if (name === "Grant") await tx.unsafe("delete from mcp.families where id=$1", [id]);
          else await tx.unsafe("delete from mcp.provider_records where model=$1 and hash=$2", [name, sha256(id)]);
        });
      },
      async revokeByGrantId(id) { await transaction(tx => tx.unsafe("delete from mcp.families where id=$1", [id])); },
    };
  }
  return { adapter, transaction };
}
export const storage = providerStorage();
