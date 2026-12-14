import { storage } from "./adapter";
import { RESOURCE } from "./config";
import { brandOf, hostOf } from "./brands";
export type Access = "read" | "write";
export type Grant = { user_id: string; client_id: string; access: Access };
export function oauthStore(backend = storage) {
  const run = backend.transaction;
  return {
    async lookup(token: string): Promise<Grant | undefined> {
      return run(async tx => {
        const data = await backend.adapter("AccessToken").find(token);
        if (!data || data.aud !== RESOURCE || !data.exp || data.exp <= Date.now() / 1000) return undefined;
        const [grant] = await tx.unsafe("select user_id,client_id,access from mcp.grants where user_id=$1 and client_id=$2", [data.accountId, data.clientId]);
        if (grant) await tx.unsafe("update mcp.grants set last_used_at=now() where user_id=$1 and client_id=$2 and (last_used_at is null or last_used_at<now()-interval '1 minute')", [data.accountId, data.clientId]);
        return grant as Grant | undefined;
      });
    },
    async take(key: string, max: number, seconds: number) {
      return run(async tx => {
        const [r] = await tx.unsafe("insert into mcp.rate(key,window_start,hits) values($1,to_timestamp(floor(extract(epoch from now())/$2)*$2),1) on conflict(key,window_start) do update set hits=mcp.rate.hits+1 returning hits", [key, seconds]);
        return Number(r.hits) <= max;
      });
    },
    async cleanup() {
      await run(async tx => {
        await tx.unsafe("delete from mcp.provider_records where (model,hash) in (select model,hash from mcp.provider_records where expires_at<now()-interval '1 day' limit 500)", []);
        await tx.unsafe("delete from mcp.families where id in (select f.id from mcp.families f where not exists(select 1 from mcp.provider_records r where r.grant_id=f.id) limit 500)", []);
        await tx.unsafe("delete from mcp.rate where (key,window_start) in (select key,window_start from mcp.rate where window_start<now()-interval '1 day' limit 500)", []);
      });
    },
    async apps(userId: string) {
      return run(async tx => (await tx.unsafe('select g.client_id as "clientId",c.name,c.redirect_uris as "redirectUris",g.access,g.last_used_at as "lastUsedAt" from mcp.grants g join mcp.clients c on c.id=g.client_id where g.user_id=$1 order by g.created_at', [userId])).map(r => {
        const redirectUris = (r.redirectUris as string[] | null) ?? [];
        return { clientId: String(r.clientId), name: String(r.name), access: r.access as Access, lastUsedAt: r.lastUsedAt ? new Date(r.lastUsedAt as string).toISOString() : null, brand: brandOf(redirectUris), host: hostOf(redirectUris[0] ?? "") };
      }));
    },
    async setAccess(userId: string, clientId: string, access: Access) {
      await run(tx => tx.unsafe("update mcp.grants set access=$3,updated_at=now() where user_id=$1 and client_id=$2", [userId, clientId, access]));
    },
    async disconnect(userId: string, clientId: string) {
      await run(tx => tx.unsafe("delete from mcp.grants where user_id=$1 and client_id=$2", [userId, clientId]));
    },
  };
}
export const store = oauthStore();
