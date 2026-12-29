// The bodies of a conversation's messages, from the device or the worker (mail/bodyCache.ts).
import { useCallback, useEffect, useMemo, useState } from "react";
import { useBodies } from "../../backend/context.tsx";
import type { MessageBody, MessageId, ThreadDetail } from "../../backend/types.ts";

export type BodyView =
  | { status: "loading" }
  | { status: "ready"; body: MessageBody }
  | { status: "gone" }
  | { status: "error"; error: unknown };

export function useBodyViews(detail: ThreadDetail | null | undefined): {
  of: (id: MessageId) => BodyView;
  retry: () => void;
} {
  const loader = useBodies();
  const [, tick] = useState(0);
  const threadId = detail?.thread._id ?? null;
  const key = detail?.messages.map((m) => m._id).join(",") ?? "";
  const ids = useMemo(() => (key ? (key.split(",") as MessageId[]) : []), [key]);
  useEffect(() => {
    const off = loader.subscribe(() => tick((n) => n + 1));
    return () => {
      off();
    };
  }, [loader]);
  const load = useCallback(
    (force: boolean) => {
      if (threadId && ids.length > 0) void loader.loadThread(threadId, ids, { force });
    },
    [loader, threadId, ids],
  );
  useEffect(() => load(false), [load]);
  return {
    of(id) {
      const body = loader.cache.peek(id);
      if (body) return { status: "ready", body };
      const error = threadId ? loader.errorFor(threadId) : undefined;
      if (error !== undefined) return { status: "error", error };
      return threadId && loader.finished(threadId) && !loader.isLoading(threadId)
        ? { status: "gone" }
        : { status: "loading" };
    },
    retry: () => load(true),
  };
}
