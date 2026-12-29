// Hooks over the stores, for React DOM and React Native alike.
import { useCallback, useSyncExternalStore } from "react";
import type { ReplyState, ReplyStore } from "./reply.ts";
import type { Store } from "./store.ts";

/** The value of a store (`createStore`). */
export function useStore<T>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

/** The reply for one key. Renders again only when that reply changes. */
export function useReply(store: ReplyStore, key: string): ReplyState {
  const get = useCallback(() => store.get(key), [store, key]);
  return useSyncExternalStore(store.subscribe, get, get);
}
