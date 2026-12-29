// The bodies of an open conversation, and what the page may show of them. Loading and caching are the shared ones.
import { useCallback, useEffect, useReducer } from "react";
import { useBodies } from "../../backend/context.tsx";
import type { MessageBody, ThreadDetail } from "../../backend/types.ts";

export type Body =
  | { status: "loading" }
  | { status: "ready"; body: MessageBody }
  | { status: "error"; error: unknown };

export function useThreadBodies(detail: ThreadDetail): { of: (id: string) => Body; retry: () => void } {
  const loader = useBodies();
  const [, tick] = useReducer((n: number) => n + 1, 0);
  const threadId = detail.thread._id;
  const ids = detail.messages.map((m) => m._id);
  const key = ids.join();
  useEffect(() => {
    const off = loader.subscribe(tick);
    return () => void off();
  }, [loader]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for `ids`
  useEffect(() => {
    void loader.loadThread(threadId, ids);
  }, [loader, threadId, key]);
  const retry = useCallback(() => {
    void loader.loadThread(
      threadId,
      detail.messages.map((m) => m._id),
      { force: true },
    );
  }, [loader, threadId, detail.messages]);
  return {
    of: (id) => {
      const body = loader.cache.peek(id as never);
      if (body) return { status: "ready", body };
      const error = loader.errorFor(threadId);
      if (error !== undefined) return { status: "error", error };
      return loader.finished(threadId)
        ? { status: "error", error: { code: "not_found" } }
        : { status: "loading" };
    },
    retry,
  };
}
