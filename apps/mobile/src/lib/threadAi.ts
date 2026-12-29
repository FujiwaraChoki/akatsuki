// The brief of the open conversation (ARCHITECTURE §12.9): one request returns what the thread says, what it
// asks of the user and three replies, with the user's context (§12.8). It runs by itself when the conversation
// opens and `briefPlan` says it is worth it; otherwise a single menu item runs it. BYO and local profiles go
// from this device straight to the provider, the managed profile goes to apps/api. The result is shared by every
// surface showing the thread and kept on this device only (`lib/brief.ts`).
import { type AaspEvent, type BriefState, briefStamp, runFeature, threadBriefVars } from "@akatsuki/ai";
import { api } from "@akatsuki/convex";
import { useQuery } from "convex/react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useMail } from "../state/mail";
import {
  briefMode,
  briefPanel,
  correspondentsFor,
  lastFromSelf,
  personOf,
  showPrepareItem,
  threadPeople,
} from "../vm/assistant";
import { type AiBodyInput, type AiMessageInput, threadForAi, visibleText } from "../vm/threadAi";
import { aiStatusText, useAiEnv } from "./ai";
import { briefStore } from "./brief";
import { errorText } from "./errors";
import { useMemory } from "./memory";

export interface BriefMessage extends AiMessageInput {
  id: string;
  isOutbound?: boolean;
}

export interface ThreadBriefInput {
  threadId: string;
  /** Non-draft messages, oldest first. */
  messages: readonly BriefMessage[];
  /** The body of a message once it is on this phone; null while loading or when it failed. */
  bodyOf: (id: string) => AiBodyInput | null | undefined;
  /** Every body has loaded or failed (a brief of half a thread would be wrong and cached). */
  bodiesSettled: boolean;
  triage?: { category: string; needsReply: boolean } | null;
}

const IDLE: BriefState = { status: "idle" };

export function useThreadBrief(input: ThreadBriefInput) {
  const mail = useMail();
  const ai = useAiEnv();
  const memory = useMemory();
  const { threadId, messages, bodyOf, bodiesSettled, triage } = input;
  const [hidden, setHidden] = useState(false);
  const [asked, setAsked] = useState(false);

  const ready = ai.loaded && ai.quickStatus("thread_brief") === "ready";
  const fromSelf = lastFromSelf(messages, mail.selfEmails);
  const textChars = useMemo(
    () => messages.reduce((n, m) => n + visibleText(bodyOf(m.id), m.snippet).length, 0),
    [messages, bodyOf],
  );
  const mode = useMemo(
    () =>
      briefMode(ai.settings.consent, ready, {
        messageCount: messages.length,
        lastFromSelf: fromSelf,
        textChars,
        triage: triage ?? null,
      }),
    [ai.settings.consent, ready, messages.length, fromSelf, textChars, triage],
  );
  const wanted = mode.kind === "auto" || (mode.kind === "manual" && asked);
  const replies = mode.kind === "auto" || mode.kind === "manual" ? mode.replies : false;

  const people = useMemo(() => threadPeople(messages, mail.selfEmails), [messages, mail.selfEmails]);
  const emails = useMemo(() => people.map((p) => p.email), [people]);
  const rows = useQuery(api.vault.correspondents, wanted && emails.length > 0 ? { emails } : "skip");
  const peopleReady = emails.length === 0 || rows !== undefined;

  const last = messages[messages.length - 1];
  const stamp = last
    ? briefStamp({ lastMessageId: last.id, messageCount: messages.length }, replies, ai.userName)
    : "";
  const state = useSyncExternalStore(
    briefStore.subscribe,
    () => (stamp ? briefStore.get(threadId, stamp) : IDLE),
    () => IDLE,
  );

  // The run reads the newest inputs when it starts; the effect below decides when that is.
  const inputs = useRef({ messages, bodyOf, rows, people, memory: memory.memory });
  inputs.current = { messages, bodyOf, rows, people, memory: memory.memory };
  const userName = ai.userName;
  const timeZone = mail.timeZone;
  const selfEmails = mail.selfEmails;
  const context = ai.context;
  const run = useCallback(
    (signal: AbortSignal): AsyncIterable<AaspEvent> =>
      (async function* () {
        const cur = inputs.current;
        const ids = cur.messages.map((m) => m.id);
        const vars = threadBriefVars({
          thread: threadForAi(cur.messages, (i) => cur.bodyOf(ids[i]!), timeZone),
          replies,
          person: personOf(userName, selfEmails),
          memory: cur.memory,
          correspondents: correspondentsFor(cur.people, cur.rows),
        });
        yield* runFeature("thread_brief", vars, await context(signal));
      })(),
    [replies, userName, timeZone, selfEmails, context],
  );

  const inputsReady = bodiesSettled && peopleReady && memory.status !== "loading" && stamp !== "";
  useEffect(() => {
    if (wanted && inputsReady) briefStore.ensure(threadId, stamp, run);
  }, [wanted, inputsReady, threadId, stamp, run]);

  /** The menu item and the shortcuts: runs the brief on request. A sentence when it cannot run, else null. */
  const prepare = useCallback(async (): Promise<string | null> => {
    setHidden(false);
    if (mode.kind === "auto" || state.status === "running" || state.status === "done") return null;
    let status: Awaited<ReturnType<typeof ai.check>>;
    try {
      status = await ai.check("thread_brief");
    } catch (e) {
      return errorText(e);
    }
    if (status !== "ready") return aiStatusText(status);
    if (messages.length === 0) return "The conversation is still loading.";
    setAsked(true);
    return null;
  }, [mode.kind, state.status, ai, messages.length]);

  const retry = useCallback(() => {
    if (stamp) briefStore.retry(threadId, stamp, run);
  }, [threadId, stamp, run]);

  return {
    mode,
    /** The brief itself and what it was written for: `replies.seed(threadId, stamp, state)` of @akatsuki/pilot. */
    state,
    stamp,
    /** "Prepare this conversation" belongs in the More menu. */
    showPrepare: showPrepareItem(mode),
    panel: briefPanel(state, { hidden }),
    egress: ai.egress("thread_brief"),
    hide: () => setHidden(true),
    prepare,
    retry,
  };
}
