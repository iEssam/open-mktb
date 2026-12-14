export function readCache<T>(ttlMs: number, now: () => number = Date.now) {
  const entries = new Map<string, { at: number; value: Promise<T> }>();
  return {
    get(key: string, load: () => Promise<T>): Promise<T> {
      const hit = entries.get(key);
      if (hit && now() - hit.at < ttlMs) return hit.value.then(copy);
      const value = load();
      entries.set(key, { at: now(), value });
      value.catch(() => { if (entries.get(key)?.value === value) entries.delete(key); });
      return value.then(copy);
    },
    forget(key?: string) {
      if (key === undefined) entries.clear();
      else entries.delete(key);
    },
  };
}

const copy = <T>(v: T): T => (v === null || typeof v !== "object" ? v : structuredClone(v));
