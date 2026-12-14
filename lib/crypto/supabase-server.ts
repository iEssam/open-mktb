"use client";

import { CryptoError } from "./cryptoErrors";

import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseBrowser } from "../supabase/client";
import type { DeviceRow, KeyServer } from "./devices";
import { MAX_POLICY_CHAIN, projectPolicySigningPayload, type ProjectPolicy } from "./projectPolicy";
import { readCache } from "./keyReadCache";
import { CodedError, codedError } from "../errors";

type Row = Record<string, unknown>;

const toDevice = (r: Row): DeviceRow => ({
  signingPublicKey: r.signing_public_key as string | undefined,
  deviceId: r.device_id as string,
  userId: r.user_id as string,
  publicKey: r.public_key as string,
  signature: (r.signature as string | null) ?? null,
  wrappedIdentity: (r.wrapped_identity as string | null) ?? null,
  label: r.label as string,
  status: r.status as DeviceRow["status"],
  createdAt: r.created_at as string,
});

const fail = (error: { message: string; code?:string } | null) => {
  if (error) throw codedError(error);
};

export function directoryCommitError(status:number,error:unknown):CodedError {
  if(error && typeof error==="object") {
    const e=error as {message?:unknown;code?:unknown;reason?:unknown};
    return new CodedError(typeof e.message==="string" ? e.message : "Directory commit failed",typeof e.code==="string" ? e.code : null,typeof e.reason==="string" ? e.reason : null,status);
  }
  return new CodedError(typeof error==="string" ? error : "Directory commit failed",null,typeof error==="string" ? error : null,status);
}

const HISTORY_PAGE = 500;

const userKeyReads = readCache<Awaited<ReturnType<KeyServer["getUserKeys"]>>>(3000);
// The device list is read by every status check (crypto status, enrollment, grant targets); checks that start
// together on one page share one read. Any device or identity write clears it.
const deviceReads = readCache<Awaited<ReturnType<KeyServer["listDevices"]>>>(3000);

/** Drop cached key and device reads, e.g. when Realtime reports another device changed them. */
export function forgetKeyReads(): void { userKeyReads.forget(); deviceReads.forget(); }

export function supabaseKeyServer(): KeyServer {
  const sb = () => supabaseBrowser() as unknown as SupabaseClient;
  async function pagedAccountHistory<T>(fn: string, fallback: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>): Promise<T[]> {
    const out: T[] = [];
    let useFallback = false;
    for (let offset = 0; ; offset += HISTORY_PAGE) {
      const res = useFallback ? await fallback(offset, offset + HISTORY_PAGE - 1) : await sb().rpc(fn, { p_offset: offset, p_limit: HISTORY_PAGE });
      if (!useFallback && res.error && res.error.code === "PGRST202") { useFallback = true; offset -= HISTORY_PAGE; continue; }
      fail(res.error);
      const rows = (res.data as T[] | null) ?? [];
      out.push(...rows);
      if (rows.length < HISTORY_PAGE) return out;
    }
  }
  const server: KeyServer = {
    async listSignedOperations(userId) {
      const operations:{domain:string;payload:unknown;signature:string}[]=[];
      const grants=await pagedAccountHistory<Row>("my_issued_grants",
        (from,to)=>sb().from("project_key_grants").select("*").eq("granted_by",userId).order("project_id").order("key_version").order("recipient_user_id").order("recipient_device_id").range(from,to));
      for(const g of grants) operations.push({domain:"grant",payload:`office-grant|${g.project_id}|${g.key_version}|${g.recipient_user_id}|${g.recipient_device_id}|${g.wrapped_key}`,signature:g.signature as string});
      const policies=await pagedAccountHistory<Row>("my_signed_policies",(from,to)=>sb().from("projects").select("security_manifest").order("id").range(from,to));
      for(const row of policies) {
        let policy=row.security_manifest as ProjectPolicy|null;
        for(let depth=0;policy && depth<MAX_POLICY_CHAIN;depth++,policy=policy.previous) if(policy.signer===userId) operations.push({domain:"project-policy",payload:projectPolicySigningPayload(policy),signature:policy.signature});
        if(policy) throw new CryptoError("projectHistoryLimit", "Project history exceeds supported limit");
      }
      return operations;
    },
    async commitDirectory(operationId,expectedRoot,expectedDirectory,payload) {
      const res=await fetch("/api/security/directory",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({operationId,expectedRoot,expectedDirectory,payload})});
      if(!res.ok) {
        const body=await res.json().catch(()=>({}));
        throw directoryCommitError(res.status,body?.error);
      }
    },
    async rotateIdentity(userId, expectedPublicKey, keys, recoveryWrappedIdentity, device) {
      fail((await sb().rpc("rotate_account_identity", { expected_identity: expectedPublicKey,
        identity_public: keys.identityPublicKey, recovery_public: keys.recoveryPublicKey,
        recovery_signature: keys.recoverySignature, recovery_wrapped: recoveryWrappedIdentity,
        current_device: device.deviceId, device_signature: device.signature, device_wrapped: device.wrappedIdentity,
      })).error);
    },
    getUserKeys(userId) {
      return userKeyReads.get(userId, async () => {
        const { data, error } = await sb().from("user_keys").select("identity_public_key, recovery_public_key, recovery_signature, directory, operation_revision").eq("user_id", userId).maybeSingle();
        fail(error);
        return data
          ? { operationRevision:Number(data.operation_revision),identityPublicKey: data.identity_public_key as string, recoveryPublicKey: data.recovery_public_key as string, recoverySignature: (data.recovery_signature as string | null) ?? null, directory: data.directory }
          : null;
      });
    },
    async getRecovery(userId) {
      const { data, error } = await sb().from("user_recovery").select("wrapped_identity").eq("user_id", userId).maybeSingle();
      fail(error);
      return (data?.wrapped_identity as string | undefined) ?? null;
    },
    async putIdentity(userId, keys, recoveryWrappedIdentity) {
      fail((await sb().from("user_keys").insert({ user_id: userId, identity_public_key: keys.identityPublicKey, recovery_public_key: keys.recoveryPublicKey, recovery_signature: keys.recoverySignature })).error);
      fail((await sb().from("user_recovery").insert({ user_id: userId, wrapped_identity: recoveryWrappedIdentity })).error);
    },
    listDevices(userId) {
      return deviceReads.get(userId, async () => {
        const { data, error } = await sb().from("user_devices").select("*").eq("user_id", userId).order("created_at");
        fail(error);
        return (data as Row[]).map(toDevice);
      });
    },
    async insertDevice(row) {
      const { data, error } = await sb()
        .from("user_devices")
        .insert({ device_id: row.deviceId, user_id: row.userId, public_key: row.publicKey, signing_public_key:row.signingPublicKey, signature: row.signature, wrapped_identity: row.wrappedIdentity, label: row.label, status: row.status })
        .select("*")
        .single();
      fail(error);
      return toDevice(data as Row);
    },
    async resetIdentity(userId) {
      fail((await sb().from("user_devices").update({ status: "revoked" }).eq("user_id", userId).neq("status", "revoked")).error);
      fail((await sb().from("user_recovery").delete().eq("user_id", userId)).error);
      fail((await sb().from("user_keys").delete().eq("user_id", userId)).error);
    },
    async updateDevice(deviceId, patch) {
      const body: Row = {};
      if (patch.status !== undefined) body.status = patch.status;
      if (patch.signature !== undefined) body.signature = patch.signature;
      if (patch.wrappedIdentity !== undefined) body.wrapped_identity = patch.wrappedIdentity;
      if (patch.label !== undefined) body.label = patch.label;
      const { data, error } = await sb().from("user_devices").update(body).eq("device_id", deviceId).select("device_id");
      fail(error);
      if (!data?.length) throw new CryptoError("deviceUpdateFailed", "Device update failed");
    },
  };
  for (const name of ["commitDirectory", "rotateIdentity", "putIdentity", "resetIdentity", "insertDevice", "updateDevice"] as const) {
    const write = server[name] as (...args: unknown[]) => Promise<unknown>;
    (server as unknown as Record<string, unknown>)[name] = async (...args: unknown[]) => {
      userKeyReads.forget(); deviceReads.forget();
      try { return await write(...args); } finally { userKeyReads.forget(); deviceReads.forget(); }
    };
  }
  return server;
}
