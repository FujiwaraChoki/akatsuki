// Asking senders to stop, from the command line: the newest message of each list says how it wants to be asked.
import type { Addr } from "@akatsuki/pilot";
import { useCallback } from "react";
import { ensureBodies } from "../../ai/thread.ts";
import { useBackend, useBodies } from "../../backend/context.tsx";
import type { ThreadId } from "../../backend/types.ts";
import { uuidv7 } from "../../lib/ids.ts";
import { unsubscribePlan } from "../../senders/extension.tsx";
import { useMail } from "./mail.tsx";

export interface Asked {
  /** Were asked to stop. */
  asked: Addr[];
  /** Only stop on a page of their own. */
  pages: { sender: Addr; url: string }[];
  /** Give no way to leave, or could not be asked. */
  failed: Addr[];
}

export function useUnsubscribe(): (list: readonly { threadId: string; sender: Addr }[]) => Promise<Asked> {
  const backend = useBackend();
  const loader = useBodies();
  const { m } = useMail();
  return useCallback(
    async (list) => {
      const out: Asked = { asked: [], pages: [], failed: [] };
      await Promise.all(
        list.map(async ({ threadId, sender }) => {
          try {
            const detail = await backend.fetchThread(threadId as ThreadId);
            const last = detail?.messages.findLast((x) => !x.isDraft && !x.isOutbound);
            if (!detail || !last) return out.failed.push(sender);
            await ensureBodies(loader, detail);
            const plan = unsubscribePlan(loader.cache.peek(last._id), {
              email: sender.email,
              ...(last.listId && { listId: last.listId }),
            });
            // An address that is not at the sender's own domain is only written to from the open conversation.
            if (!plan || (plan.method === "mailto" && plan.foreign)) return out.failed.push(sender);
            if (plan.method === "link") return out.pages.push({ sender, url: plan.url });
            await m.apply({
              clientOpId: uuidv7(),
              threadIds: [detail.thread._id],
              action: { kind: "unsubscribe", method: plan.method },
            });
            out.asked.push(sender);
          } catch {
            out.failed.push(sender);
          }
        }),
      );
      return out;
    },
    [backend, loader, m],
  );
}
