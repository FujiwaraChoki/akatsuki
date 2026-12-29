// Written on arrival. For every conversation that wants an answer the thread brief runs before anyone opens it: it
// says what is asked and by when, and holds three replies. The page shows what it says, the reply store holds the
// words. The run itself (`briefStore`, `threadBriefVars`, consent rules) is the shared one.
import type { BriefState, ThreadBrief } from "@akatsuki/ai";
import { createStore } from "@akatsuki/pilot";
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { briefStore } from "../../ai/Brief.tsx";
import { correspondentsFor, otherAddresses } from "../../ai/memory.ts";
import { ensureBodies, threadForAi } from "../../ai/thread.ts";
import type { UseAi } from "../../ai/useAi.ts";
import { useBackend, useBodies } from "../../backend/context.tsx";
import type { ThreadDetail, ThreadId } from "../../backend/types.ts";
import { replies } from "./desk.ts";
import { useMail } from "./mail.tsx";

/** Finished briefs by thread id, for the run and the page. */
export const finished = createStore<ReadonlyMap<string, ThreadBrief>>(new Map());
/** Threads whose brief has settled one way or the other (finished, failed, or not needed). */
export const settled = createStore<ReadonlySet<string>>(new Set());

const settle = (id: string) => settled.set((s) => (s.has(id) ? s : new Set([...s, id])));
/** Sign-out and tests. */
export const clearPrepared = (): void => {
  finished.set(new Map());
  settled.set(new Set());
};

const IDLE: BriefState = { status: "idle" };
const none = () => () => {};

/** At most this many conversations are read ahead at the same time. An opened one does not wait. */
const AHEAD = 3;
let running = 0;
const waiting: (() => void)[] = [];
async function* inTurn<T>(run: () => AsyncIterable<T>): AsyncGenerator<T> {
  if (running >= AHEAD) await new Promise<void>((go) => waiting.push(go));
  running++;
  try {
    yield* run();
  } finally {
    running--;
    waiting.shift()?.();
  }
}

export interface Prepared {
  state: BriefState;
  /** Akatsuki may write here by itself. False: it writes when asked (`ask`), or not at all. */
  proactive: boolean;
  ready: boolean;
  /** Runs the brief again after a failure, or for the first time when it may not run by itself. */
  ask: () => void;
}

export function usePrepared(detail: ThreadDetail | null | undefined, ahead = false): Prepared {
  const { ai, mem, tz } = useMail();
  const backend = useBackend();
  const loader = useBodies();
  const mod = ai.ai;
  const id = detail?.thread._id ?? "";
  const messages = useMemo(() => detail?.messages.filter((x) => !x.isDraft) ?? [], [detail]);
  const last = messages[messages.length - 1];
  const people = useMemo(
    () =>
      otherAddresses(
        [...messages].reverse().flatMap((x) => [...(x.from ? [x.from] : []), ...x.to, ...x.cc]),
        mem.person.addresses,
      ),
    [messages, mem.person.addresses],
  );
  const known = backend.useCorrespondents(people.length > 0 ? people.map((p) => p.email) : null);
  const status = ai.status("thread_brief");
  const consent = ai.settings.consent;
  const proactive = !!mod?.proactiveAllowed(consent as never);
  const ready = status === "ready" && !!mod;
  const go = ready && !!last && mem.status !== "loading";
  const fromSelf = !!last?.isOutbound;
  const lastId = last?._id;
  const stamp = useMemo(
    () =>
      mod && lastId
        ? mod.briefStamp({ lastMessageId: lastId, messageCount: messages.length }, !fromSelf, mem.person.name)
        : null,
    [mod, lastId, messages.length, fromSelf, mem.person.name],
  );

  const latest = useRef({ detail, known, people, mem, ai, tz, ahead });
  latest.current = { detail, known, people, mem, ai, tz, ahead };

  const start = useCallback(
    async (how: "ensure" | "retry", alive: () => boolean) => {
      const at = latest.current;
      if (!mod || !at.detail || !stamp) return;
      const threadId = at.detail.thread._id;
      const by = !at.detail.messages.findLast((x) => !x.isDraft)?.isOutbound;
      await ensureBodies(loader, at.detail);
      if (!alive()) return;
      const thread = threadForAi(at.detail, loader, at.tz);
      if (how === "ensure") {
        const plan = mod.briefPlan({
          consent: consent as never,
          messageCount: thread.messages.length,
          lastFromSelf: !by,
          textChars: thread.messages.reduce((n, x) => n + x.text.length, 0),
          triage: at.detail.thread.triage ?? null,
        });
        if (!plan.run) return settle(threadId);
      }
      if (by) replies.begin(threadId);
      const run = (signal: AbortSignal) => {
        const n = latest.current;
        const vars = mod.threadBriefVars({
          thread,
          replies: by,
          person: n.mem.person,
          memory: n.mem.memory,
          correspondents: correspondentsFor(n.people, n.known),
        });
        const stream = () => n.ai.run("thread_brief", vars, signal);
        return n.ahead ? inTurn(stream) : stream();
      };
      briefStore(mod)[how](threadId, stamp, run);
    },
    [mod, stamp, loader, consent],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: once per state of the conversation
  useEffect(() => {
    if (!go || !stamp) return;
    if (!proactive) return settle(id);
    let on = true;
    void start("ensure", () => on);
    return () => {
      on = false;
    };
  }, [go, stamp, proactive, id]);

  const store = mod ? briefStore(mod) : null;
  const read = useCallback(() => (store && stamp && id ? store.get(id, stamp) : IDLE), [store, stamp, id]);
  const state = useSyncExternalStore(store?.subscribe ?? none, read, read);

  useEffect(() => {
    if (!id || !stamp || state.status === "idle") return;
    replies.seed(id, stamp, state, { sender: mem.person.name });
    if (state.status === "done") {
      finished.set((map) => (map.get(id) === state.brief ? map : new Map(map).set(id, state.brief)));
      settle(id);
    } else if (state.status === "error") settle(id);
  }, [id, stamp, state, mem.person.name]);

  // Nothing will be written here: the same place takes the person's own words.
  useEffect(() => {
    if (!id || status === "loading" || status === "ready") return;
    replies.turnOff(id);
    settle(id);
  }, [id, status]);

  const ask = useCallback(() => void start("retry", () => true), [start]);
  return { state, proactive, ready, ask };
}

/** Reads one conversation ahead. Draws nothing. */
export function Ahead({ threadId }: { threadId: string }) {
  usePrepared(useBackend().useThread(threadId as ThreadId), true);
  return null;
}

// ───────────── changing the words ─────────────

/** Changes the reply, or writes it when there is none, from one instruction. */
export function reviseReply(
  key: string,
  instruction: string,
  how: {
    ai: UseAi;
    mem: ReturnType<typeof useMail>["mem"];
    detail: ThreadDetail | null;
    loader: ReturnType<typeof useBodies>;
    tz: string;
    to?: readonly { email: string; name?: string }[];
    /** Starts from nothing instead of changing what is there. */
    fresh?: boolean;
  },
) {
  const { ai, mem, detail, loader, tz } = how;
  return replies.revise(
    key,
    instruction,
    (signal, draft) =>
      (async function* () {
        const mod = ai.ai;
        if (!mod)
          throw Object.assign(new Error("Akatsuki is still starting."), {
            code: "unreachable",
            retryable: true,
          });
        if (detail) await ensureBodies(loader, detail);
        const people = detail
          ? otherAddresses(
              [...detail.messages].reverse().flatMap((x) => [...(x.from ? [x.from] : []), ...x.to, ...x.cc]),
              mem.person.addresses,
            )
          : (how.to ?? []);
        const vars = mod.writeVars({
          instruction,
          thread: detail ? threadForAi(detail, loader, tz) : null,
          draft: (!how.fresh && draft) || null,
          person: mem.person,
          memory: mem.memory,
          correspondents: correspondentsFor(people, undefined),
        });
        yield* ai.run("write", vars, signal);
      })(),
    { sender: mem.person.name },
  );
}
