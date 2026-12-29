// `convex/react` of a demo build: the hooks of the real package over `DemoConvexClient`. A hook the app starts to use
// and that is missing here fails the bundle by name; add it next to the others.
import type {
  ReactMutation,
  ConvexReactClient as RealClient,
  usePaginatedQuery as realUsePaginatedQuery,
} from "convex/react";
import { type FunctionReference, getFunctionName } from "convex/server";
import { type ReactNode, useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { client, store } from "./start";

// biome-ignore lint/suspicious/noExplicitAny: any function reference
type AnyRef = FunctionReference<any, any>;
type Args = Record<string, unknown>;

/** What the app calls on the client outside of hooks. */
export const convexReactClient = {
  query: (ref: AnyRef, args?: Args) => client.query(ref, args),
  mutation: (ref: AnyRef, args?: Args, options?: { optimisticUpdate?: never }) =>
    client.mutation(ref, args, options),
  watchQuery: (ref: AnyRef, args: Args = {}) => ({
    onUpdate: (callback: () => void) => client.watch(ref, args, callback),
    localQueryResult: () => client.read(ref, args),
    journal: () => undefined,
  }),
  connectionState: () => client.connectionState(),
  subscribeToConnectionState: (callback: (state: unknown) => void) =>
    store.subscribe(() => callback(client.connectionState())),
  setAuth: () => {},
  clearAuth: () => {},
  close: async () => {},
} as unknown as RealClient;

export function ConvexReactClient(): RealClient {
  return convexReactClient;
}

export const useConvex = () => convexReactClient;
export const ConvexProvider = ({ children }: { children: ReactNode }) => children;

const SKIP = "skip";
const never = () => () => {};

function useResult(ref: AnyRef, args: Args | typeof SKIP): unknown {
  // References are made anew at every `api.mail.home`, and arguments at every render: go by what they say.
  const name = getFunctionName(ref);
  const key = args === SKIP ? SKIP : JSON.stringify(args);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `name` and `key` stand for `ref` and `args`
  const query = useMemo(() => (args === SKIP ? null : { ref, args }), [name, key]);
  const subscribe = useCallback(
    (changed: () => void) => (query ? client.watch(query.ref, query.args, changed) : never()),
    [query],
  );
  const read = () => (query ? client.read(query.ref, query.args) : undefined);
  return useSyncExternalStore(subscribe, read, read);
}

export function useQuery(ref: AnyRef, args: Args | typeof SKIP = {}): unknown {
  return useResult(ref, args);
}

export const usePaginatedQuery = ((
  ref: AnyRef,
  args: Args | typeof SKIP,
  { initialNumItems }: { initialNumItems: number },
) => {
  const key = args === SKIP ? SKIP : `${getFunctionName(ref)}${JSON.stringify(args)}`;
  const [shown, setShown] = useState({ key, n: initialNumItems });
  const n = shown.key === key ? shown.n : initialNumItems;
  // One page that grows: rows that leave the list while it is open never leave a hole between two pages.
  const result = useResult(
    ref,
    args === SKIP ? SKIP : { ...args, paginationOpts: { numItems: n, cursor: null } },
  ) as { page: unknown[]; isDone: boolean } | undefined;
  const loadMore = useCallback(
    (more: number) => setShown((s) => ({ key, n: (s.key === key ? s.n : initialNumItems) + more })),
    [key, initialNumItems],
  );
  return useMemo(() => {
    if (!result) return { results: [], status: "LoadingFirstPage", isLoading: true, loadMore };
    return {
      ...result,
      results: result.page,
      status: result.isDone ? "Exhausted" : "CanLoadMore",
      isLoading: false,
      loadMore,
    };
  }, [result, loadMore]);
}) as unknown as typeof realUsePaginatedQuery;

function mutationOf(ref: AnyRef, optimisticUpdate?: never): ReactMutation<FunctionReference<"mutation">> {
  const run = (args?: Args) => client.mutation(ref, args, optimisticUpdate ? { optimisticUpdate } : {});
  run.withOptimisticUpdate = (update: never) => {
    if (optimisticUpdate) throw new Error("Already specified optimistic update.");
    return mutationOf(ref, update);
  };
  return run as never;
}

export function useMutation(ref: AnyRef): ReactMutation<FunctionReference<"mutation">> {
  // biome-ignore lint/correctness/useExhaustiveDependencies: the name stands for the reference
  return useMemo(() => mutationOf(ref), [getFunctionName(ref)]);
}

export function useAction(ref: AnyRef): (args?: Args) => Promise<never> {
  const name = getFunctionName(ref);
  return useCallback(() => Promise.reject(new Error(`The demo has no action "${name}".`)), [name]);
}

export function useConvexAuth(): { isLoading: boolean; isAuthenticated: boolean } {
  const email = useSyncExternalStore(
    store.subscribe,
    () => store.session.email,
    () => store.session.email,
  );
  return { isLoading: false, isAuthenticated: email !== null };
}

export function useConvexConnectionState() {
  const connected = useSyncExternalStore(
    store.subscribe,
    () => store.connected,
    () => store.connected,
  );
  return useMemo(() => ({ ...client.connectionState(), isWebSocketConnected: connected }), [connected]);
}

export const Authenticated = ({ children }: { children: ReactNode }) =>
  useConvexAuth().isAuthenticated ? children : null;
export const Unauthenticated = ({ children }: { children: ReactNode }) =>
  useConvexAuth().isAuthenticated ? null : children;
export const AuthLoading = () => null;
