// A Convex client over the demo store: live queries by function name, mutations with a round trip, and optimistic
// updates with Convex's own rules. An update shows at once, is replayed on top of every new result while its mutation
// is under way, and is dropped when the mutation has answered. While the connection is down mutations wait, as they
// do in the real client, and their updates stay on screen.
import type { OptimisticLocalStore } from "convex/browser";
import { type FunctionReference, getFunctionName } from "convex/server";
import { ConvexError, type Value } from "convex/values";
import { type MutationName, mutations, type QueryName, queries } from "./functions.ts";
import type { MockStore } from "./store.ts";

// biome-ignore lint/suspicious/noExplicitAny: any function reference
type AnyRef = FunctionReference<any, any>;
type Args = Record<string, unknown>;

/** The time a mutation or a one-off query takes to answer. */
const ROUND_TRIP_MS = 60;

interface Live {
  name: string;
  args: Args;
  /** The store's answer, and the version of the store it is from. */
  base: unknown;
  version: number;
  /** The answer with optimistic updates on top. */
  value: unknown;
  listeners: Set<() => void>;
}

interface Pending {
  update: (store: OptimisticLocalStore) => void;
}

/** Same arguments, same key, whatever their order. */
function keyOf(name: string, args: Args): string {
  const sorted = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(sorted)
      : v && typeof v === "object"
        ? Object.fromEntries(
            Object.entries(v)
              .filter(([, x]) => x !== undefined)
              .sort(([a], [b]) => (a < b ? -1 : 1))
              .map(([k, x]) => [k, sorted(x)]),
          )
        : v;
  return `${name}(${JSON.stringify(sorted(args))})`;
}

export class DemoConvexClient {
  readonly store: MockStore;
  private live = new Map<string, Live>();
  private pending: Pending[] = [];
  private last: Promise<unknown> = Promise.resolve();

  constructor(store: MockStore) {
    this.store = store;
    store.subscribe(() => this.refresh());
  }

  // ───────────── queries ─────────────

  private compute(name: string, args: Args): unknown {
    const run = queries[name as QueryName] as ((s: MockStore, a: never) => unknown) | undefined;
    if (!run) throw new Error(`The demo has no query "${name}": add it to packages/demo/src/functions.ts.`);
    if (!this.store.session.email) return name === "me:get" ? null : undefined;
    if (this.store.loading && name !== "me:get") return undefined;
    return run(this.store, args as never);
  }

  private entry(name: string, args: Args): Live {
    const key = keyOf(name, args);
    let e = this.live.get(key);
    if (!e) {
      const base = this.compute(name, args);
      e = { name, args, base, value: base, version: this.store.version, listeners: new Set() };
      this.live.set(key, e);
    } else if (e.listeners.size === 0) this.update(e);
    return e;
  }

  /** Takes the store's present answer; an equal one keeps its identity, so nothing renders for it. */
  private update(e: Live) {
    if (e.version === this.store.version) return;
    e.version = this.store.version;
    const next = this.compute(e.name, e.args);
    if (JSON.stringify(next) !== JSON.stringify(e.base)) e.base = next;
    if (this.pending.length === 0) e.value = e.base;
  }

  /** The present result; `undefined` while it loads. */
  read(ref: AnyRef, args: Args = {}): unknown {
    return this.entry(getFunctionName(ref), args).value;
  }

  /** Calls `listener` whenever the result changes. */
  watch(ref: AnyRef, args: Args, listener: () => void): () => void {
    const name = getFunctionName(ref);
    const e = this.entry(name, args);
    e.listeners.add(listener);
    if (this.pending.length > 0) this.refresh();
    return () => {
      e.listeners.delete(listener);
      if (e.listeners.size === 0 && this.live.get(keyOf(name, args)) === e)
        this.live.delete(keyOf(name, args));
    };
  }

  private refresh() {
    const active = [...this.live].filter(([key, e]) => {
      // Read once while rendering and never watched.
      if (e.listeners.size === 0) this.live.delete(key);
      return e.listeners.size > 0;
    });
    const next = new Map<string, unknown>();
    // What the listeners were last told: `update` may already set the new value.
    const told = new Map(active.map(([key, e]) => [key, e.value]));
    for (const [key, e] of active) {
      this.update(e);
      next.set(key, e.base);
    }
    for (const p of this.pending) p.update(this.localStore(next));
    for (const [key, e] of active) {
      const value = next.get(key);
      e.value = value;
      if (value === told.get(key)) continue;
      for (const l of [...e.listeners]) l();
    }
  }

  private localStore(results: Map<string, unknown>): OptimisticLocalStore {
    return {
      getQuery: (ref: AnyRef, args: Args = {}) => results.get(keyOf(getFunctionName(ref), args)),
      getAllQueries: (ref: AnyRef) => {
        const name = getFunctionName(ref);
        return [...results].flatMap(([key, value]) => {
          const e = this.live.get(key);
          return e?.name === name ? [{ args: e.args, value }] : [];
        });
      },
      setQuery: (ref: AnyRef, args: Args, value: unknown) => {
        const key = keyOf(getFunctionName(ref), args);
        if (results.has(key)) results.set(key, value);
      },
    } as OptimisticLocalStore;
  }

  // ───────────── requests ─────────────

  private roundTrip = () =>
    new Promise<void>((r) => (this.store.instant ? r() : setTimeout(r, ROUND_TRIP_MS)));

  private online(): Promise<void> {
    if (this.store.connected) return Promise.resolve();
    return new Promise((resolve) => {
      const stop = this.store.subscribe(() => {
        if (!this.store.connected) return;
        stop();
        resolve();
      });
    });
  }

  async query(ref: AnyRef, args: Args = {}): Promise<unknown> {
    await this.roundTrip();
    await this.online();
    return this.compute(getFunctionName(ref), args);
  }

  async mutation(
    ref: AnyRef,
    args: Args = {},
    options: { optimisticUpdate?: (store: OptimisticLocalStore, args: never) => void } = {},
  ): Promise<unknown> {
    const name = getFunctionName(ref);
    const run = mutations[name as MutationName] as ((s: MockStore, a: never) => unknown) | undefined;
    if (!run)
      throw new Error(`The demo has no mutation "${name}": add it to packages/demo/src/functions.ts.`);
    const { optimisticUpdate } = options;
    const mine: Pending | null = optimisticUpdate
      ? { update: (local) => optimisticUpdate(local, args as never) }
      : null;
    if (mine) {
      this.pending.push(mine);
      this.refresh();
    }
    // Mutations run one after the other, in the order they were called.
    const arrived = this.roundTrip();
    const turn = this.last.then(async () => {
      await arrived;
      await this.online();
      // The result and the end of the update reach the screen together.
      if (mine) this.pending = this.pending.filter((p) => p !== mine);
      try {
        return run(this.store, args as never);
      } catch (e) {
        const { code, data } = e as { code?: string; data?: Value };
        throw code ? new ConvexError(data ?? { code, message: (e as Error).message }) : e;
      } finally {
        this.refresh();
      }
    });
    this.last = turn.catch(() => undefined);
    return turn;
  }

  connectionState() {
    return {
      hasInflightRequests: this.pending.length > 0,
      isWebSocketConnected: this.store.connected,
      timeOfOldestInflightRequest: null,
      hasEverConnected: true,
      connectionCount: 1,
      connectionRetries: this.store.connected ? 0 : 3,
      inflightMutations: this.pending.length,
      inflightActions: 0,
    };
  }
}
