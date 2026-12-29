// The Home brief (D-140) through packages/ai `brief`, on the same run path as every other AI feature here
// (lib/ai.ts: managed via apps/api with the user's token, BYO keys and local models straight from this device).
// Headers and snippets only, never bodies. The result is kept in memory for the day (like thread AI, nothing AI
// writes is stored on the device), and written again only when a conversation it does not cover reaches Home.
import { AiFeatureError, type Brief, brief } from "@akatsuki/ai";
import { useCallback, useEffect, useRef, useState } from "react";
import { type BriefCoverage, briefItems, briefStale, type HomeApiItem } from "../vm/home";
import { useAiEnv } from "./ai";

type Cached = BriefCoverage & { brief: Brief };

/** One brief per signed-in session and day (module scope: it survives leaving Home and coming back). */
let cached: Cached | null = null;

export type BriefState =
  /** AI is off or cannot run here: Home shows the count sentence. */
  | { state: "off" }
  | { state: "running"; brief: Brief | null }
  | { state: "ready"; brief: Brief }
  | { state: "error"; message: string; brief: Brief | null };

/** Forgets the brief (sign-out). */
export function clearHomeBrief(): void {
  cached = null;
}

export function useHomeBrief(
  items: readonly HomeApiItem[] | undefined,
  opts: { dayStart: number; selfEmails: ReadonlySet<string>; timeZone: string },
) {
  const ai = useAiEnv();
  const quick = ai.quickStatus("brief");
  const [state, setState] = useState<BriefState>(() =>
    cached && cached.dayStart === opts.dayStart ? { state: "ready", brief: cached.brief } : { state: "off" },
  );
  const running = useRef<AbortController | null>(null);
  /** Counts the times the person asked for it again. */
  const [asked, setAsked] = useState(0);
  const ids = (items ?? []).map((i) => i.thread._id).join(",");
  const egress = ai.egress("brief");

  useEffect(() => () => running.current?.abort(), []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `ids` stands for `items` (rerun only when they change)
  useEffect(() => {
    if (quick === "loading") return;
    if (quick !== "ready" || !items) {
      setState({ state: "off" });
      return;
    }
    const list = ids ? ids.split(",") : [];
    if (!briefStale(cached, opts.dayStart, list)) {
      if (cached && cached.dayStart === opts.dayStart) setState({ state: "ready", brief: cached.brief });
      return;
    }
    // New mail tends to arrive in bursts: wait for it to settle before writing again.
    const timer = setTimeout(
      async () => {
        running.current?.abort();
        const controller = new AbortController();
        running.current = controller;
        const previous = cached?.dayStart === opts.dayStart ? cached.brief : null;
        setState({ state: "running", brief: previous });
        try {
          if ((await ai.check("brief")) !== "ready") {
            if (!controller.signal.aborted) setState({ state: "off" });
            return;
          }
          const ctx = await ai.context(controller.signal);
          const result = await brief(
            {
              items: briefItems(items, opts.selfEmails),
              userName: ai.userName,
              timezone: opts.timeZone,
            },
            ctx,
          );
          if (controller.signal.aborted) return;
          cached = { dayStart: opts.dayStart, ids: list, brief: result };
          setState({ state: "ready", brief: result });
        } catch (e) {
          if (controller.signal.aborted) return;
          const message = e instanceof AiFeatureError ? e.message : "The brief could not be written.";
          setState({ state: "error", message, brief: previous });
        }
      },
      cached ? 1500 : 0,
    );
    return () => clearTimeout(timer);
  }, [quick, ids, opts.dayStart, opts.selfEmails, opts.timeZone, ai.check, ai.context, ai.userName, asked]);

  /** Writes the brief again, also when nothing changed. The old one stays on screen until the new one is there. */
  const rewrite = useCallback(() => {
    if (cached) cached = { ...cached, ids: [] };
    setAsked((n) => n + 1);
  }, []);

  return { ...state, egress, rewrite };
}
