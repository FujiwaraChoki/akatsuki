// Message body cache (ARCHITECTURE §16.1): memory first, then IndexedDB, keyed by messageId and checked
// against the newest `sanitizerVersion` seen, LRU-capped at 250 MB. With `prefs.cacheBodiesOnDevice` off,
// bodies stay in memory only. Sign-out wipes the database (lib/kv.ts `wipeLocalData`).
//
// Fetching goes through `BodyLoader`: one in-flight thread stream per thread, so opening a thread that is
// already being prefetched never starts a second request.
import type { MessageBody, MessageId, ThreadId, WorkerApi } from "../backend/types.ts";
import { defaultStore, type KvStore, kvDeleteMany, kvGetMany, kvPutMany } from "../lib/kv.ts";

export const WEB_BODY_CACHE_BYTES = 250 * 1024 * 1024;
const VERSION_KEY = "ak:sanitizer-version";

export interface CachedBody {
  body: MessageBody;
  size: number;
  lastAccess: number;
}

interface CacheMeta {
  size: number;
  lastAccess: number;
  sanitizerVersion: number;
}

function sizeOf(b: MessageBody): number {
  // UTF-16 code units × 2 is close enough for an LRU budget.
  return ((b.html?.length ?? 0) + (b.text?.length ?? 0)) * 2 + 512;
}

function readVersion(): number {
  try {
    return Number(localStorage.getItem(VERSION_KEY)) || 0;
  } catch {
    return 0;
  }
}

export class BodyCache {
  private mem = new Map<string, MessageBody>();
  /** In-memory LRU metadata index (oldest first), hydrated lazily once from the store. */
  private index = new Map<string, CacheMeta>();
  private totalBytes = 0;
  private hydrated = false;
  private hydrating: Promise<void> | null = null;
  private store: KvStore<CachedBody>;
  private persist: boolean;
  private capBytes: number;
  private minVersion = readVersion();
  private writes = 0;

  constructor(opts: { store?: KvStore<CachedBody>; persist?: boolean; capBytes?: number } = {}) {
    this.store = opts.store ?? defaultStore<CachedBody>("bodies");
    this.persist = opts.persist ?? true;
    this.capBytes = opts.capBytes ?? WEB_BODY_CACHE_BYTES;
  }

  /** `prefs.cacheBodiesOnDevice`. Turning it off clears what is on disk. */
  setPersist(persist: boolean) {
    if (this.persist && !persist) {
      this.index.clear();
      this.totalBytes = 0;
      this.hydrated = true;
      void this.store.clear().catch(() => undefined);
    }
    this.persist = persist;
  }

  private setMem(id: string, body: MessageBody) {
    if (this.mem.has(id)) this.mem.delete(id);
    this.mem.set(id, body);
    if (this.mem.size > 400) this.mem.delete(this.mem.keys().next().value as string);
  }

  private recordIndex(id: string, meta: CacheMeta) {
    const prev = this.index.get(id);
    if (prev) {
      this.totalBytes -= prev.size;
      this.index.delete(id);
    }
    this.index.set(id, meta);
    this.totalBytes += meta.size;
  }

  private async ensureHydrated(): Promise<void> {
    if (this.hydrated) return;
    if (this.hydrating) return this.hydrating;
    this.hydrating = (async () => {
      const all = await this.store.entries().catch(() => [] as [string, CachedBody][]);
      const merged = new Map<string, CacheMeta>();
      for (const [k, v] of all) {
        merged.set(k, {
          size: v.size,
          lastAccess: v.lastAccess,
          sanitizerVersion: v.body.sanitizerVersion,
        });
      }
      // Keep any newer in-session metadata updates on top of what was on disk.
      for (const [k, meta] of this.index) merged.set(k, meta);
      const sorted = [...merged.entries()].sort((a, b) => a[1].lastAccess - b[1].lastAccess);
      this.index.clear();
      let total = 0;
      for (const [k, meta] of sorted) {
        this.index.set(k, meta);
        total += meta.size;
      }
      this.totalBytes = total;
      this.hydrated = true;
    })().finally(() => {
      this.hydrating = null;
    });
    return this.hydrating;
  }

  peek(id: MessageId): MessageBody | undefined {
    return this.mem.get(id);
  }

  async get(id: MessageId): Promise<MessageBody | undefined> {
    const hit = this.mem.get(id);
    if (hit) {
      this.setMem(id, hit);
      const meta = this.index.get(id);
      if (meta) this.recordIndex(id, { ...meta, lastAccess: Date.now() });
      return hit;
    }
    if (!this.persist) return undefined;
    const row = await this.store.get(id).catch(() => undefined);
    if (!row || row.body.sanitizerVersion < this.minVersion) return undefined;
    const now = Date.now();
    this.setMem(id, row.body);
    this.recordIndex(id, {
      size: row.size,
      lastAccess: now,
      sanitizerVersion: row.body.sanitizerVersion,
    });
    void this.store.put(id, { ...row, lastAccess: now }).catch(() => undefined);
    return row.body;
  }

  /** Batched lookup for `BodyLoader.loadThread`: memory first, then one IDB transaction for misses. */
  async getMany(ids: readonly MessageId[]): Promise<(MessageBody | undefined)[]> {
    const out: (MessageBody | undefined)[] = new Array(ids.length);
    const missIdx: number[] = [];
    const missIds: string[] = [];
    const now = Date.now();
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i]!;
      const hit = this.mem.get(id);
      if (hit) {
        this.setMem(id, hit);
        const meta = this.index.get(id);
        if (meta) this.recordIndex(id, { ...meta, lastAccess: now });
        out[i] = hit;
      } else if (this.persist) {
        missIdx.push(i);
        missIds.push(id);
      }
    }
    if (missIds.length === 0) return out;
    const rows = await kvGetMany(this.store, missIds).catch(() => [] as (CachedBody | undefined)[]);
    const touchWrites: [string, CachedBody][] = [];
    for (let j = 0; j < missIds.length; j++) {
      const row = rows[j];
      if (!row || row.body.sanitizerVersion < this.minVersion) continue;
      const id = missIds[j]!;
      this.setMem(id, row.body);
      this.recordIndex(id, {
        size: row.size,
        lastAccess: now,
        sanitizerVersion: row.body.sanitizerVersion,
      });
      touchWrites.push([id, { ...row, lastAccess: now }]);
      out[missIdx[j]!] = row.body;
    }
    if (touchWrites.length > 0) void kvPutMany(this.store, touchWrites).catch(() => undefined);
    return out;
  }

  async put(body: MessageBody, opts?: { deferEvict?: boolean }): Promise<void> {
    if (body.sanitizerVersion > this.minVersion) {
      // A newer sanitizer invalidates every older cached body.
      this.minVersion = body.sanitizerVersion;
      try {
        localStorage.setItem(VERSION_KEY, String(body.sanitizerVersion));
      } catch {
        /* ignore */
      }
      for (const [k, b] of this.mem) if (b.sanitizerVersion < this.minVersion) this.mem.delete(k);
    }
    this.setMem(body.messageId, body);
    if (!this.persist) return;
    const size = sizeOf(body);
    const lastAccess = Date.now();
    this.recordIndex(body.messageId, {
      size,
      lastAccess,
      sanitizerVersion: body.sanitizerVersion,
    });
    await this.store.put(body.messageId, { body, size, lastAccess }).catch(() => undefined);
    if (++this.writes % 25 === 0) {
      if (opts?.deferEvict) void this.evict();
      else await this.evict();
    }
  }

  /** Drops least-recently used entries over the cap, and entries from an older sanitizer. */
  async evict(): Promise<void> {
    await this.ensureHydrated();
    const toDelete: string[] = [];
    for (const [k, meta] of this.index) {
      if (meta.sanitizerVersion < this.minVersion) {
        toDelete.push(k);
        this.index.delete(k);
        this.mem.delete(k);
        this.totalBytes -= meta.size;
      }
    }
    if (this.totalBytes > this.capBytes) {
      for (const [k, meta] of this.index) {
        if (this.totalBytes <= this.capBytes) break;
        toDelete.push(k);
        this.index.delete(k);
        this.mem.delete(k);
        this.totalBytes -= meta.size;
      }
    }
    if (toDelete.length > 0) await kvDeleteMany(this.store, toDelete).catch(() => undefined);
  }

  clearMemory() {
    this.mem.clear();
  }
}

export type BodyState =
  | { status: "loading" }
  | { status: "ready"; body: MessageBody }
  | { status: "error"; error: unknown };

/** Loads and prefetches thread bodies through the worker, deduping concurrent requests. */
export class BodyLoader {
  private inflight = new Map<string, Promise<void>>();
  private failedAt = new Map<string, { at: number; error: unknown }>();
  private completed = new Set<string>();
  private listeners = new Set<() => void>();
  readonly cache: BodyCache;
  private worker: WorkerApi;

  constructor(worker: WorkerApi, cache: BodyCache = new BodyCache()) {
    this.worker = worker;
    this.cache = cache;
  }

  subscribe(cb: () => void) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
  private emit() {
    for (const l of this.listeners) l();
  }

  /** The last error for a thread, if its fetch failed in the last minute (shown instead of retrying in a loop). */
  errorFor(threadId: ThreadId): unknown {
    const f = this.failedAt.get(threadId);
    return f && Date.now() - f.at < 60_000 ? f.error : undefined;
  }

  /** Ensures every message in `messageIds` is cached, streaming the thread once if any is missing. */
  async loadThread(
    threadId: ThreadId,
    messageIds: readonly MessageId[],
    opts: { force?: boolean } = {},
  ): Promise<void> {
    if (opts.force) this.failedAt.delete(threadId);
    else if (this.errorFor(threadId) !== undefined) return;
    const cached = await this.cache.getMany(messageIds);
    const missing: MessageId[] = [];
    for (let i = 0; i < messageIds.length; i++) if (!cached[i]) missing.push(messageIds[i]!);
    if (missing.length === 0) {
      this.emit();
      return;
    }
    const running = this.inflight.get(threadId);
    if (running) return running;
    const p = (async () => {
      try {
        const pendingPuts: Promise<void>[] = [];
        for await (const body of this.worker.threadBodies(threadId)) {
          pendingPuts.push(this.cache.put(body, { deferEvict: true }));
          this.emit();
        }
        await Promise.all(pendingPuts);
        this.failedAt.delete(threadId);
        this.completed.add(threadId);
      } catch (error) {
        this.failedAt.set(threadId, { at: Date.now(), error });
      } finally {
        this.inflight.delete(threadId);
        this.emit();
      }
    })();
    this.inflight.set(threadId, p);
    return p;
  }

  /** The thread's stream finished without error (a message still missing then is gone at the provider). */
  finished(threadId: ThreadId): boolean {
    return this.completed.has(threadId);
  }

  isLoading(threadId: ThreadId): boolean {
    return this.inflight.has(threadId);
  }
}
