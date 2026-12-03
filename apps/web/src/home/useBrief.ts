// The Home brief (AI feature `brief`, D-140): headers and snippets of the items on Home, never bodies. It is
// written once for the set of conversations on screen and again only when a new one arrives (handling items
// does not cost another call); results are cached on this device for the day (§16.2).
import type { Brief } from "@akatsuki/ai";
import { useEffect, useMemo, useRef, useState } from "react";
import { STATUS_COPY, type UseAi, useAiStream } from "../ai/useAi.ts";
import type { HomeItemView } from "./model.ts";

export interface BriefView {
  /** "ready" once the AI is set up for `brief`; otherwise Home shows the count sentence. */
  available: boolean;
  status: "idle" | "running" | "done" | "error";
  brief: Brief;
  /** Why it is not available, for a quiet hint (null when it is, or AI is simply off). */
  hint: string | null;
}

const EMPTY: Brief = { segments: [], what: {} };

export function useBrief(
  ai: UseAi,
  items: readonly HomeItemView[],
  userName: string,
  timezone: string,
): BriefView {
  const status = ai.status("brief");
  const available = status === "ready";
  const stream = useAiStream(ai);
  const mod = ai.ai;

  // The items the brief was written for; a new arrival starts a new one.
  const [basis, setBasis] = useState<readonly HomeItemView[]>([]);
  useEffect(() => {
    if (!available || items.length === 0) return;
    const known = new Set(basis.map((i) => i.thread._id));
    if (basis.length === 0 || items.some((i) => !known.has(i.thread._id))) setBasis(items);
  }, [available, items, basis]);

  const prepared = useMemo(() => {
    if (!mod || basis.length === 0) return null;
    const now = new Date();
    return mod.briefVars({
      items: basis.map((i) => ({
        threadId: i.thread._id,
        from: i.thread.lastFrom ?? null,
        to: i.thread.participants.filter((p) => p.email !== i.thread.lastFrom?.email).slice(0, 3),
        subject: i.thread.subject,
        snippet: i.thread.snippet,
        isBulk: i.thread.isBulk,
        hasAttachments: i.thread.hasAttachments,
        reason: i.reason,
        at:
          i.reason === "returned" ? (i.thread.returnedAt ?? i.thread.lastMessageAt) : i.thread.lastMessageAt,
      })),
      userName,
      timezone,
      now,
    });
  }, [mod, basis, userName, timezone]);

  const startRef = useRef(stream.start);
  startRef.current = stream.start;
  const varsKey = prepared ? JSON.stringify(prepared.vars) : "";
  // biome-ignore lint/correctness/useExhaustiveDependencies: varsKey stands for prepared.vars
  useEffect(() => {
    if (!available || !prepared) return;
    void startRef.current("brief", prepared.vars, { cache: true });
  }, [available, varsKey]);

  const brief = useMemo(
    () =>
      mod && prepared && stream.state.object ? mod.briefResult(prepared.keys, stream.state.object) : EMPTY,
    [mod, prepared, stream.state.object],
  );
  const hint =
    status === "no_key" || status === "no_model" || status === "not_entitled" || status === "no_api"
      ? STATUS_COPY[status]
      : null;
  return { available, status: stream.state.status, brief, hint };
}
