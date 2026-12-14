// Sender avatars (D-140): a batching, de-duplicating cache in front of the worker's `POST /v1/avatars`.
//
// Every address asked for in the same tick is sent in one request (≤ 50 per request, the worker's cap); an
// address already asked for is never asked again while the answer is fresh. Answers live in memory and in
// IndexedDB (`lib/kv.ts`, store "avatars"): a picture for a day, "nothing" for six hours, a failure for five
// minutes (memory only). The worker's URLs stay valid seven to eight days, so a cached URL never outlives
// its signature. Entries are scoped by user and by the "Show contact photos" setting, so turning photos off
// (or signing in as someone else) never shows a cached photo.
import type { Avatar } from "@akatsuki/wire";
import { defaultStore, type KvStore, kvDeleteMany, kvGetMany, kvPutMany } from "../lib/kv.ts";

export type { Avatar };

/** The worker's per-request cap (`AVATARS_MAX_EMAILS`). */
export const AVATAR_BATCH = 50;
export const FOUND_TTL_MS = 24 * 3_600_000;
export const NONE_TTL_MS = 6 * 3_600_000;
export const ERROR_TTL_MS = 5 * 60_000;

export interface AvatarEntry {
  v: Avatar | null;
  until: number;
}

export type FetchAvatars = (emails: string[], signal?: AbortSignal) => Promise<Record<string, Avatar | null>>;

/** `Ada@Example.org ` → `ada@example.org`; `null` for anything that is not an address. */
export function normalizeEmail(email: string): string | null {
  const e = email.trim().toLowerCase();
  const at = e.lastIndexOf("@");
  return at > 0 && at < e.length - 1 ? e : null;
}

/** The cache scope: whose avatars, with or without contact photos. */
export function avatarScope(userId: string, contactPhotos: boolean): string {
  return `${userId}:${contactPhotos ? "p" : "-"}`;
}

const keyOf = (scope: string, email: string) => `${scope}\n${email}`;

export interface AvatarCacheOptions {
  store?: KvStore<AvatarEntry>;
  now?: () => number;
  /** How long requests are gathered before one is sent (ms). */
  batchDelayMs?: number;
}

export class AvatarCache {
  private mem = new Map<string, AvatarEntry>();
  /** Keys queued or in flight. */
  private pending = new Set<string>();
  private queue = new Map<string, Set<string>>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private controller = new AbortController();
  private listeners = new Set<() => void>();
  private keyListeners = new Map<string, Set<() => void>>();
  private pruned = false;
  private readonly store: KvStore<AvatarEntry>;
  private readonly now: () => number;
  private readonly batchDelayMs: number;
  /** Bumped on every change (for `useSyncExternalStore`). */
  version = 0;

  constructor(
    private readonly fetchAvatars: FetchAvatars,
    opts: AvatarCacheOptions = {},
  ) {
    this.store = opts.store ?? defaultStore<AvatarEntry>("avatars");
    this.now = opts.now ?? (() => Date.now());
    this.batchDelayMs = opts.batchDelayMs ?? 10;
  }

  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  /** Subscribes to updates for a single `(scope, normalizedEmail)` key. */
  subscribeKey(scope: string, email: string, l: () => void): () => void {
    const key = keyOf(scope, email);
    let set = this.keyListeners.get(key);
    if (!set) {
      set = new Set();
      this.keyListeners.set(key, set);
    }
    set.add(l);
    return () => {
      const cur = this.keyListeners.get(key);
      if (!cur) return;
      cur.delete(l);
      if (cur.size === 0) this.keyListeners.delete(key);
    };
  }

  /** Subscribes to updates for a set of `(scope, normalizedEmails)` keys. */
  subscribeKeys(scope: string, emails: readonly string[], l: () => void): () => void {
    const keys = emails.map((e) => keyOf(scope, e));
    for (const key of keys) {
      let set = this.keyListeners.get(key);
      if (!set) {
        set = new Set();
        this.keyListeners.set(key, set);
      }
      set.add(l);
    }
    return () => {
      for (const key of keys) {
        const cur = this.keyListeners.get(key);
        if (!cur) continue;
        cur.delete(l);
        if (cur.size === 0) this.keyListeners.delete(key);
      }
    };
  }

  getVersion = (): number => this.version;

  private emit(keys?: Iterable<string>) {
    this.version++;
    for (const l of [...this.listeners]) l();
    if (!keys) {
      const notified = new Set<() => void>();
      for (const set of this.keyListeners.values()) {
        for (const l of set) notified.add(l);
      }
      for (const l of notified) l();
      return;
    }
    const notified = new Set<() => void>();
    for (const key of keys) {
      const set = this.keyListeners.get(key);
      if (set) for (const l of set) notified.add(l);
    }
    for (const l of notified) l();
  }

  private fresh(key: string): AvatarEntry | undefined {
    const e = this.mem.get(key);
    if (e && e.until > this.now()) return e;
    if (e) this.mem.delete(key);
    return undefined;
  }

  /** The known answer for an address: an avatar, `null` (draw initials) or `undefined` (not known yet). */
  peek(scope: string, email: string): Avatar | null | undefined {
    const e = normalizeEmail(email);
    if (!e) return null;
    return this.fresh(keyOf(scope, e))?.v;
  }

  /** Asks for the addresses that are neither known nor already asked for. */
  request(scope: string, emails: readonly string[]): void {
    let added = false;
    for (const raw of emails) {
      const e = normalizeEmail(raw);
      if (!e) continue;
      const key = keyOf(scope, e);
      if (this.pending.has(key) || this.fresh(key)) continue;
      this.pending.add(key);
      const q = this.queue.get(scope) ?? new Set<string>();
      this.queue.set(scope, q);
      q.add(e);
      added = true;
    }
    if (added && !this.timer) this.timer = setTimeout(() => void this.flush(), this.batchDelayMs);
  }

  private setMemOnly(scope: string, email: string, entry: AvatarEntry): string {
    const key = keyOf(scope, email);
    this.mem.set(key, entry);
    this.pending.delete(key);
    return key;
  }

  /** Sends everything queued: IndexedDB first, then the worker in batches of ≤ 50. */
  async flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const { signal } = this.controller;
    const work = [...this.queue.entries()];
    this.queue.clear();
    if (!this.pruned) {
      this.pruned = true;
      void this.prune();
    }
    await Promise.all(
      work.map(async ([scope, set]) => {
        const emails = [...set];
        const now = this.now();
        const keys = emails.map((e) => keyOf(scope, e));
        const stored = await kvGetMany(this.store, keys).catch(() => [] as (AvatarEntry | undefined)[]);
        if (signal.aborted) return;
        const missing: string[] = [];
        const loadedKeys: string[] = [];
        emails.forEach((e, i) => {
          const s = stored[i];
          if (s && s.until > now) loadedKeys.push(this.setMemOnly(scope, e, s));
          else missing.push(e);
        });
        if (loadedKeys.length > 0) this.emit(loadedKeys);
        for (let i = 0; i < missing.length; i += AVATAR_BATCH) {
          if (signal.aborted) return;
          const batch = missing.slice(i, i + AVATAR_BATCH);
          const changedKeys: string[] = [];
          try {
            const got = await this.fetchAvatars(batch, signal);
            if (signal.aborted) return;
            const at = this.now();
            const toPersist: [string, AvatarEntry][] = [];
            for (const e of batch) {
              const v = got[e] ?? null;
              const entry: AvatarEntry = { v, until: at + (v ? FOUND_TTL_MS : NONE_TTL_MS) };
              const k = this.setMemOnly(scope, e, entry);
              changedKeys.push(k);
              toPersist.push([k, entry]);
            }
            if (toPersist.length > 0) void kvPutMany(this.store, toPersist).catch(() => undefined);
          } catch {
            if (signal.aborted) return;
            // Offline, rate limited, worker down: initials for now, ask again in a few minutes.
            const at = this.now();
            for (const e of batch)
              changedKeys.push(this.setMemOnly(scope, e, { v: null, until: at + ERROR_TTL_MS }));
          }
          this.emit(changedKeys);
        }
      }),
    );
  }

  /** A settings change invalidates requests from the previous grant, including pending IndexedDB reads. */
  private cancelPending(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.queue.clear();
    this.pending.clear();
    this.controller.abort();
    this.controller = new AbortController();
  }

  /** Drops expired entries from IndexedDB (once per session). */
  private async prune(): Promise<void> {
    try {
      const now = this.now();
      const toDelete: string[] = [];
      for (const [k, e] of await this.store.entries()) if (!(e.until > now)) toDelete.push(k);
      if (toDelete.length > 0) await kvDeleteMany(this.store, toDelete);
    } catch {
      /* best effort */
    }
  }

  /** Forgets every cached photo (contact photos turned off). Logos stay. */
  async forgetPhotos(): Promise<void> {
    this.cancelPending();
    const removed: string[] = [];
    for (const [k, e] of this.mem)
      if (e.v?.kind === "photo") {
        this.mem.delete(k);
        removed.push(k);
      }
    try {
      const toDelete: string[] = [];
      for (const [k, e] of await this.store.entries()) if (e.v?.kind === "photo") toDelete.push(k);
      if (toDelete.length > 0) await kvDeleteMany(this.store, toDelete);
    } catch {
      /* best effort */
    }
    this.emit(removed.length > 0 ? removed : undefined);
  }

  /** Forgets everything (a new grant: addresses without a photo may have one now). */
  async clear(): Promise<void> {
    this.cancelPending();
    this.mem.clear();
    await this.store.clear().catch(() => undefined);
    this.emit();
  }
}

const caches = new WeakMap<object, AvatarCache>();

/** One cache per worker client (per backend). */
export function avatarCacheFor(worker: { avatars: FetchAvatars }, opts?: AvatarCacheOptions): AvatarCache {
  let c = caches.get(worker);
  if (!c) {
    c = new AvatarCache((emails, signal) => worker.avatars(emails, signal), opts);
    caches.set(worker, c);
  }
  return c;
}
