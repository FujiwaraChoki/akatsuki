// On-device AI output cache (ARCHITECTURE §16.2): keyed by (feature, promptVersion, model, SHA-256 of the
// input vars). Kept in this browser's IndexedDB only, never synced (§12.7 rule 5); sign-out deletes it with
// the rest of the local data. At most MAX_ENTRIES, oldest dropped first.
import { defaultStore, type KvStore, kvDeleteMany, onLocalWipe } from "../lib/kv.ts";

export interface CachedAi {
  text: string | null;
  object: unknown;
  at: number;
}

const MAX_ENTRIES = 300;
let store: KvStore<CachedAi> | null = null;
/** In-memory LRU key index (oldest first), hydrated lazily once per store to avoid reading all entries on every write. */
let keyIndex: Map<string, number> | null = null;

const db = () => {
  store ??= defaultStore<CachedAi>("ai");
  return store;
};

onLocalWipe(() => {
  keyIndex = null;
});

/** Test seam. */
export function setAiCacheStore(s: KvStore<CachedAi> | null): void {
  store = s;
  keyIndex = null;
}

export async function aiCacheKey(
  feature: string,
  promptVersion: number,
  model: string,
  vars: unknown,
): Promise<string> {
  const data = new TextEncoder().encode(JSON.stringify(vars));
  const digest = await crypto.subtle.digest("SHA-256", data);
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  return `${feature}|${promptVersion}|${model}|${hex}`;
}

export async function aiCacheGet(
  feature: string,
  promptVersion: number,
  model: string,
  vars: unknown,
): Promise<CachedAi | undefined> {
  try {
    return await db().get(await aiCacheKey(feature, promptVersion, model, vars));
  } catch {
    return undefined;
  }
}

export async function aiCachePut(
  feature: string,
  promptVersion: number,
  model: string,
  vars: unknown,
  value: { text: string | null; object: unknown },
): Promise<void> {
  try {
    const s = db();
    const key = await aiCacheKey(feature, promptVersion, model, vars);
    const at = Date.now();
    await s.put(key, { ...value, at });
    if (keyIndex === null) {
      const all = await s.entries();
      all.sort((a, b) => a[1].at - b[1].at);
      keyIndex = new Map(all.map(([k, v]) => [k, v.at]));
    } else {
      keyIndex.delete(key);
      keyIndex.set(key, at);
    }
    if (keyIndex.size > MAX_ENTRIES) {
      const dropCount = keyIndex.size - MAX_ENTRIES;
      const toDelete: string[] = [];
      for (const k of keyIndex.keys()) {
        if (toDelete.length >= dropCount) break;
        toDelete.push(k);
      }
      for (const k of toDelete) keyIndex.delete(k);
      await kvDeleteMany(s, toDelete);
    }
  } catch {
    /* the cache is best effort */
  }
}
