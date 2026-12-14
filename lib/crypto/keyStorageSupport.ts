const PROBE_DB = "office-keys-probe";

let cached: Promise<boolean> | undefined;

export function x25519StorableInIndexedDB(): Promise<boolean> {
  return (cached ??= probe());
}

async function probe(): Promise<boolean> {
  if (typeof indexedDB === "undefined" || !crypto?.subtle) return true;
  let db: IDBDatabase | undefined;
  try {
    const pair = await crypto.subtle.generateKey({ name: "X25519" }, false, ["deriveBits"]) as CryptoKeyPair;
    db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(PROBE_DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore("probe");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const conn = db;
    await new Promise<void>((resolve, reject) => {
      const tx = conn.transaction("probe", "readwrite");
      tx.objectStore("probe").put({ key: pair.privateKey }, "k");
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    const back = await new Promise<any>((resolve, reject) => {
      const r = conn.transaction("probe").objectStore("probe").get("k");
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    return !!back?.key;
  } catch {
    return true;
  } finally {
    db?.close();
    try { indexedDB.deleteDatabase(PROBE_DB); } catch {   }
  }
}
