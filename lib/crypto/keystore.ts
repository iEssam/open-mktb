"use client";

import { CryptoError } from "./cryptoErrors";

import type { DeviceStore, LocalDevice } from "./devices";
import { secureDeviceKey, wrapSecret, unwrapSecret } from "./hpke";
import { utf8, fromUtf8 } from "./bytes";
import { advanceContentHead, contentHeadId, DeletedContentError, type ContentHead } from "./contentCheckpoint";
import { ContentHeadCache } from "./contentHeadCache";
import { verifyDirectory } from "./deviceAuthority";
import { assertWorkspaceScope, scopeRecordSteps, workspaceScope } from "../data/workspaceScope";
import { x25519StorableInIndexedDB } from "./keyStorageSupport";

const DB = "office-keys-v1";
const LEGACY = "devices";
const RECORDS = "records";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(LEGACY)) db.createObjectStore(LEGACY, { keyPath: "userId" });
      if (!db.objectStoreNames.contains(RECORDS)) db.createObjectStore(RECORDS);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new CryptoError("keyStoreOpen", "Could not open device key store"));
    req.onblocked = () => reject(new CryptoError("keyStoreBlocked", "Device key store is blocked"));
  });
}

interface Stores { legacy: IDBObjectStore; next: IDBObjectStore }
interface Row { userId: string; [field: string]: unknown }

async function transact<T>(mode: IDBTransactionMode, body: (s: Stores, result: (v: T) => void, fail: (e: unknown) => void) => void): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction([LEGACY, RECORDS], mode);
      let value: T, failure: unknown;
      tx.oncomplete = () => resolve(value);
      tx.onabort = () => reject(failure ?? tx.error ?? new CryptoError("keyStoreAborted", "Device storage transaction aborted"));
      body({ legacy: tx.objectStore(LEGACY), next: tx.objectStore(RECORDS) }, (v) => { value = v; }, (e) => { failure = e; tx.abort(); });
    });
  } finally {
    db.close();
  }
}

function lookup(s: Stores, key: string, then: (row: any) => void) {
  const r = s.next.get(key);
  r.onsuccess = () => {
    if (r.result !== undefined) return then(r.result);
    const old = s.legacy.get(key);
    old.onsuccess = () => then(old.result);
  };
}

function write(s: Stores, row: Row) {
  s.next.put(row, row.userId);
  s.legacy.delete(row.userId);
}

const kv = {
  get: (key: string) => transact<any>("readonly", (s, set) => lookup(s, key, set)),
  put: (row: Row) => transact<void>("readwrite", (s) => write(s, row)),
  add: (row: Row) => transact<void>("readwrite", (s) => { s.next.add(row, row.userId); }),
  delete: (key: string) => transact<void>("readwrite", (s) => { s.next.delete(key); s.legacy.delete(key); }),
  keys: () => transact<string[]>("readonly", (s, set) => {
    const a = s.next.getAllKeys();
    a.onsuccess = () => {
      const b = s.legacy.getAllKeys();
      b.onsuccess = () => set([...new Set([...a.result, ...b.result].map(String))]);
    };
  }),
  all: () => transact<Row[]>("readonly", (s, set) => {
    const a = s.next.getAll();
    a.onsuccess = () => {
      const b = s.legacy.getAll();
      b.onsuccess = () => {
        const seen = new Set((a.result as Row[]).map((r) => r.userId));
        set([...(a.result as Row[]), ...(b.result as Row[]).filter((r) => !seen.has(r.userId))]);
      };
    };
  }),
};

const WRAP_KEY_ID = "~wrap-key:v1";
const X25519 = { name: "X25519" } as const;
interface WrappedKey { office: "wrapped-x25519"; iv: Uint8Array; ct: Uint8Array }
const wrappedBlobs = new WeakMap<CryptoKey, WrappedKey>();

const isWrapped = (v: unknown): v is WrappedKey => !!v && typeof v === "object" && !(v instanceof CryptoKey) && (v as WrappedKey).office === "wrapped-x25519";

async function wrappingKey(): Promise<CryptoKey> {
  const existing = await kv.get(WRAP_KEY_ID);
  if (existing?.key) return existing.key as CryptoKey;
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["wrapKey", "unwrapKey"]);
  try {
    await kv.add({ userId: WRAP_KEY_ID, key });
    return key;
  } catch {
    const winner = await kv.get(WRAP_KEY_ID);
    if (!winner?.key) throw new CryptoError("wrappingKeyUnavailable", "Wrapping key unavailable");
    return winner.key as CryptoKey;
  }
}

const aad = (recordKey: string) => utf8(`office-local-device-key|${recordKey}`);

async function unwrapPrivateKey(blob: WrappedKey, recordKey: string): Promise<CryptoKey> {
  const key = await crypto.subtle.unwrapKey("pkcs8", blob.ct as BufferSource, await wrappingKey(), { name: "AES-GCM", iv: blob.iv as BufferSource, additionalData: aad(recordKey) as BufferSource }, X25519, false, ["deriveBits"]);
  wrappedBlobs.set(key, blob);
  return key;
}

async function wrapPrivateKey(key: CryptoKey, recordKey: string): Promise<{ blob: WrappedKey; locked: CryptoKey }> {
  const known = wrappedBlobs.get(key);
  if (known) return { blob: known, locked: key };
  if (!key.extractable) throw new CryptoError("deviceKeyCannotBeSaved", "Device key cannot be saved");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.wrapKey("pkcs8", key, await wrappingKey(), { name: "AES-GCM", iv, additionalData: aad(recordKey) as BufferSource }));
  const blob: WrappedKey = { office: "wrapped-x25519", iv, ct };
  return { blob, locked: await unwrapPrivateKey(blob, recordKey) };
}

const needsWrapping = async () => !(await x25519StorableInIndexedDB());

async function prepareDeviceForStorage(device: LocalDevice): Promise<Row> {
  if (!(await needsWrapping())) return device as unknown as Row;
  const row: any = { ...device };
  const wrapField = async (holder: any, copy: any, recordKey: string) => {
    if (!(holder.privateKey instanceof CryptoKey)) return;
    const { blob, locked } = await wrapPrivateKey(holder.privateKey, recordKey);
    holder.privateKey = locked;
    copy.privateKey = blob;
  };
  await wrapField(device, row, device.userId);
  const pending = device.pendingDirectory;
  if (pending?.previousDevice) {
    const prev = pending.previousDevice;
    const prevRow: any = { ...prev };
    await wrapField(prev, prevRow, device.userId);
    row.pendingDirectory = { ...pending, previousDevice: prevRow };
  }
  return row;
}

async function reviveDeviceFromStorage(device: any): Promise<void> {
  if (isWrapped(device.privateKey)) device.privateKey = await unwrapPrivateKey(device.privateKey, device.userId);
  const prev = device.pendingDirectory?.previousDevice;
  if (prev && isWrapped(prev.privateKey)) prev.privateKey = await unwrapPrivateKey(prev.privateKey, device.userId);
}

export const browserDeviceStore: DeviceStore = {
  async hasPendingOperations(ownerId) {
    return (await kv.keys()).some(key=>key.startsWith(`operation:${ownerId}:`));
  },
  async loadDirectory(ownerId,userId) {
    const entry = await kv.get(`directory:${ownerId}:${userId}`);
    return entry?.directory ?? null;
  },
  async saveDirectory(ownerId,directory) {
    const userId=`directory:${ownerId}:${directory.userId}`;
    await transact<void>("readwrite",(s,_,fail)=>lookup(s,userId,row=>{
      try {
        const old=row?.directory;
        if(old?.rootKey===directory.rootKey) verifyDirectory(directory,directory.userId,directory.rootKey,old);
        write(s,{userId,directory});
      } catch(error) {fail(error);}
    }));
  },
  async load(userId) {
    const device = (await kv.get(userId)) as LocalDevice | undefined;
    if (!device) return null;
    await reviveDeviceFromStorage(device);
    const privateKey = await secureDeviceKey(device.privateKey);
    if (privateKey !== device.privateKey) {
      device.privateKey = privateKey;
      await kv.put(await prepareDeviceForStorage(device));
    }
    return device;
  },
  async save(device) {
    await kv.put(await prepareDeviceForStorage(device));
  },
  async clear(userId) {
    await kv.delete(userId);
  },
};

export const securityOperationJournal = {
  async list(ownerId:string):Promise<{kind:string;id:string}[]> {
    const prefix=`operation:${ownerId}:`;
    return (await kv.keys()).filter(k=>k.startsWith(prefix)).map(k=>{
      const suffix=k.slice(prefix.length),split=suffix.indexOf(":");
      return {kind:suffix.slice(0,split),id:suffix.slice(split+1)};
    });
  },
  async load<T>(ownerId:string,kind:string,id:string):Promise<T|null> {
    const row=await kv.get(`operation:${ownerId}:${kind}:${id}`);
    if(!row) return null;
    const device=await browserDeviceStore.load(ownerId);
    if(!device || typeof row.wrapped!=="string") throw new CryptoError("pendingOperationUnavailable", "Encrypted pending operation is unavailable on this device");
    return JSON.parse(fromUtf8(await unwrapSecret(device.privateKey,row.wrapped,`office-local-operation|${ownerId}|${kind}|${id}`))) as T;
  },
  async save(ownerId:string,kind:string,id:string,request:unknown):Promise<void> {
    const device=await browserDeviceStore.load(ownerId);
    if(!device) throw new CryptoError("recoveryDeviceKeyRequired", "Device key required for interrupted-operation recovery");
    const wrapped=await wrapSecret(device.publicKey,utf8(JSON.stringify(request)),`office-local-operation|${ownerId}|${kind}|${id}`);
    await kv.put({userId:`operation:${ownerId}:${kind}:${id}`,wrapped});
  },
  async remove(ownerId:string,kind:string,id:string):Promise<void> {
    await kv.delete(`operation:${ownerId}:${kind}:${id}`);
  },
};

const ACCOUNT_SCOPED_KINDS = new Set(["poker"]);
const scopedKind = (kind: string) => `${workspaceScope().workspaceId}/${kind}`;
export const workspaceOperationJournal = {
  async list(owner: string) {
    const scope = workspaceScope();
    const prefix = `${scope.workspaceId}/`;
    if (scope.isDefault) for (const entry of await securityOperationJournal.list(owner)) {
      if (entry.kind.includes("/") || ACCOUNT_SCOPED_KINDS.has(entry.kind)) continue;
      const old = await securityOperationJournal.load<{operationId:string;payload?:Record<string,unknown>;steps?:Record<string,unknown>[]}>(owner,entry.kind,entry.id);
      assertWorkspaceScope(scope);
      if (!old) continue;
      const migrated = old.payload ? {...old,payload:{...old.payload,workspaceId:scope.workspaceId}} : old.steps ? {...old,steps:scopeRecordSteps(old.steps,scope.workspaceId)} : null;
      if (!migrated) throw new CryptoError("legacyOperationUnknown", "Unrecognized legacy operation; preserve the journal for recovery");
      if (!await securityOperationJournal.load(owner,`${prefix}${entry.kind}`,entry.id)) await securityOperationJournal.save(owner,`${prefix}${entry.kind}`,entry.id,migrated);
      assertWorkspaceScope(scope);
      await securityOperationJournal.remove(owner,entry.kind,entry.id);
    }
    return (await securityOperationJournal.list(owner)).filter(e => e.kind.startsWith(prefix)).map(e => ({ ...e, kind: e.kind.slice(prefix.length) }));
  },
  async load<T>(owner: string, kind: string, id: string): Promise<T | null> {
    return securityOperationJournal.load<T>(owner, scopedKind(kind), id);
  },
  async save(owner: string, kind: string, id: string, request: unknown) {
    return securityOperationJournal.save(owner, scopedKind(kind), id, request);
  },
  async remove(owner: string, kind: string, id: string) {
    return securityOperationJournal.remove(owner, scopedKind(kind), id);
  },
};

async function advanceStoredHeads(ownerId:string,heads:readonly ContentHead[]):Promise<void> {
  if(!heads.length) return;
  await transact<void>("readwrite",(s,_,fail)=>{
    for(const head of heads) {
      const userId=`content:${ownerId}:${contentHeadId(head)}`;
      lookup(s,userId,row=>{
        try {write(s,{userId,head:advanceContentHead(row?.head ?? null,head)});}
        catch(error) {fail(error);}
      });
    }
  });
}

const headChannel: BroadcastChannel | null = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("office-content-heads");
function announceHeads(ownerId:string,heads:readonly ContentHead[]) {
  sharedContentHeads?.noteAdvanced(ownerId,heads);
  try { headChannel?.postMessage({owner:ownerId,heads}); } catch {   }
}
export const sharedContentHeads: ContentHeadCache | null = headChannel ? new ContentHeadCache({
  loadAll: async (ownerId) => (await kv.all()).filter(r=>r.userId.startsWith(`content:${ownerId}:`) && r.head).map(r=>r.head as ContentHead),
  advance: async (ownerId, heads) => { await advanceStoredHeads(ownerId, heads); try { headChannel?.postMessage({owner:ownerId,heads}); } catch {} },
}) : null;
if (headChannel) {
  headChannel.onmessage = (e: MessageEvent) => {
    const d = e.data as { owner?: unknown; heads?: unknown } | null;
    if (typeof d?.owner === "string" && Array.isArray(d.heads)) sharedContentHeads?.noteAdvanced(d.owner, d.heads as ContentHead[]);
  };
  (headChannel as unknown as { unref?: () => void }).unref?.();
}

export const contentHeadStore = {
  async isTrusted(ownerId:string,projectId:string):Promise<boolean> {
    return !!await kv.get(`content-trust:${ownerId}:${projectId}`);
  },
  async trust(ownerId:string,projectId:string):Promise<void> {
    await kv.put({userId:`content-trust:${ownerId}:${projectId}`,trusted:true});
  },
  async assertAbsent(ownerId:string,identity:Pick<ContentHead,"projectId"|"table"|"rowId"|"field">):Promise<void> {
    const row=await kv.get(`content:${ownerId}:${contentHeadId(identity)}`);
    if(row) throw new CryptoError("encryptedFieldRemoved", "Previously authenticated encrypted field was removed");
  },
  async assertNotDeleted(ownerId:string,projectId:string,table:string,rowId:string):Promise<void> {
    const row=await kv.get(`content:${ownerId}:${contentHeadId({projectId,table,rowId,field:"__deleted"})}`);
    if(row) throw new DeletedContentError("Deleted encrypted content was replayed");
  },
  async advance(ownerId:string,heads:ContentHead[]):Promise<void> {
    await advanceStoredHeads(ownerId,heads);
    announceHeads(ownerId,heads);
  },
  async list(ownerId:string,projectId:string):Promise<ContentHead[]> {
    const rows=await kv.all();
    return rows.filter(r=>r.userId.startsWith(`content:${ownerId}:`) && (r.head as ContentHead | undefined)?.projectId===projectId).map(r=>r.head as ContentHead);
  },
};

export interface InviteRecord { inviteId: string; projectId: string; name?: string; supervisor: string; policy: string; content?: unknown; contentDigest?: string }
export const inviteStore = {
  async save(ownerId: string, record: InviteRecord): Promise<void> { await kv.put({ userId: `invite:${ownerId}:${record.inviteId}`, record }); },
  async load(ownerId: string, inviteId: string): Promise<InviteRecord | null> { return (await kv.get(`invite:${ownerId}:${inviteId}`))?.record ?? null; },
  async remove(ownerId: string, inviteId: string): Promise<void> { await kv.delete(`invite:${ownerId}:${inviteId}`); },
};

export async function cryptoSupported(): Promise<boolean> {
  try {
    if (typeof indexedDB === "undefined" || !crypto?.subtle) return false;
    await crypto.subtle.generateKey({ name: "X25519" }, false, ["deriveBits"]);
    return true;
  } catch {
    return false;
  }
}
