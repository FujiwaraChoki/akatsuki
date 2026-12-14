// The thread brief (ARCHITECTURE §12.9): one request per opened conversation returns what it says, what it asks
// of the user and three replies, so nothing has to be asked for. `briefPlan` decides whether a conversation is
// worth a request; `createBriefStore` runs each at most once per state of the thread, shares the result between
// every surface showing that thread, and keeps it on the device.
import { promptVersion } from "@akatsuki/prompts";
import type { AaspEvent } from "./aasp.ts";
import type { AiConsent } from "./settings.ts";

export interface ThreadBrief {
  tldr: string;
  points: string[];
  asks: string[];
  deadlines: { text: string; due: string | null }[];
  replies: { label: string; body: string }[];
}

/** Consent text version from which conversations may be prepared without a click. */
export const PROACTIVE_CONSENT_VERSION = 2;

export function proactiveAllowed(consent: AiConsent | null | undefined): boolean {
  return (
    !!consent?.grantedAt && (consent.version ?? 0) >= PROACTIVE_CONSENT_VERSION && consent.proactive !== false
  );
}

/** Triage categories that are machine mail: no brief unless triage says a reply is needed. */
const BULK = new Set(["newsletters", "promotions", "notifications", "receipts", "updates"]);
export const BRIEF_LONG_CHARS = 1500;

export interface BriefPlanInput {
  consent: AiConsent | null | undefined;
  messageCount: number;
  /** The newest message was sent by the user. */
  lastFromSelf: boolean;
  /** Characters of visible text in the thread (quoted history excluded). */
  textChars: number;
  triage?: { category: string; needsReply: boolean } | null;
}

/**
 * Whether opening this conversation sends it to the model, and whether replies are worth drafting. Machine mail
 * is skipped, and so is a short exchange the user already answered: there is nothing to add to those.
 */
export function briefPlan(input: BriefPlanInput): { run: boolean; replies: boolean } {
  const no = { run: false, replies: false };
  if (!proactiveAllowed(input.consent) || input.messageCount === 0) return no;
  const bulk = !!input.triage && BULK.has(input.triage.category) && !input.triage.needsReply;
  if (bulk) return no;
  const replies = !input.lastFromSelf;
  const long = input.messageCount >= 3 || input.textChars >= BRIEF_LONG_CHARS;
  return replies || long ? { run: true, replies } : no;
}

/** A cached reply signed with an old profile name must be regenerated after a name change. */
export function briefStamp(
  thread: { lastMessageId: string; messageCount: number },
  replies: boolean,
  sender = "",
): string {
  return `${promptVersion("thread_brief")}:${thread.messageCount}:${thread.lastMessageId}:${replies ? `${sender}:r` : "s"}`;
}

/** Clamps a (possibly partial) model answer into a Brief. */
export function normalizeBrief(value: unknown): ThreadBrief {
  const o = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const strings = (v: unknown, max: number) =>
    (Array.isArray(v) ? v : [])
      .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
      .slice(0, max);
  const deadlines = (Array.isArray(o.deadlines) ? o.deadlines : [])
    .filter(
      (d): d is { text: string; due?: unknown } => !!d && typeof (d as { text?: unknown }).text === "string",
    )
    .slice(0, 5)
    .map((d) => ({ text: d.text, due: typeof d.due === "string" ? d.due : null }));
  const replies = (Array.isArray(o.replies) ? o.replies : [])
    .filter(
      (r): r is { label: string; body: string } =>
        !!r &&
        typeof (r as { label?: unknown }).label === "string" &&
        typeof (r as { body?: unknown }).body === "string" &&
        (r as { body: string }).body.trim().length > 0,
    )
    .slice(0, 3)
    .map((r) => ({ label: r.label.trim() || "Reply", body: r.body }));
  return {
    tldr: typeof o.tldr === "string" ? o.tldr : "",
    points: strings(o.points, 4),
    asks: strings(o.asks, 5),
    deadlines,
    replies,
  };
}

export type BriefState =
  | { status: "idle" }
  /** `brief` fills in as the answer streams (tldr first, replies last). */
  | { status: "running"; brief: ThreadBrief }
  | { status: "done"; brief: ThreadBrief }
  | { status: "error"; code: string; message: string; retryable: boolean };

/** Device storage for finished briefs (IndexedDB on web, SQLite on mobile). Values are opaque strings. */
export interface BriefStorage {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove?(key: string): Promise<void>;
}

interface Entry {
  stamp: string;
  state: BriefState;
  abort?: AbortController;
}

export interface BriefStore {
  /** The state for this thread at this stamp; `idle` when nothing is known for exactly that stamp. */
  get(threadId: string, stamp: string): BriefState;
  subscribe(listener: () => void): () => void;
  /**
   * Makes sure a brief exists for the stamp: from memory, else from device storage, else by running `run` once.
   * Safe to call on every render; a call for a newer stamp cancels the older run.
   */
  ensure(threadId: string, stamp: string, run: (signal: AbortSignal) => AsyncIterable<AaspEvent>): void;
  /** Runs again after an error (or on request). */
  retry(threadId: string, stamp: string, run: (signal: AbortSignal) => AsyncIterable<AaspEvent>): void;
  /** Forgets everything in memory (sign-out); storage is the client's to clear. */
  clear(): void;
}

const IDLE: BriefState = { status: "idle" };
const storageKey = (threadId: string) => `brief:${threadId}`;

export function createBriefStore(options: { storage?: BriefStorage; maxEntries?: number } = {}): BriefStore {
  const entries = new Map<string, Entry>();
  const listeners = new Set<() => void>();
  const max = options.maxEntries ?? 200;
  const emit = () => {
    for (const l of listeners) l();
  };
  const put = (threadId: string, entry: Entry) => {
    entries.delete(threadId);
    entries.set(threadId, entry);
    while (entries.size > max) {
      const oldest = entries.keys().next().value as string;
      entries.get(oldest)?.abort?.abort();
      entries.delete(oldest);
    }
    emit();
  };

  async function start(
    threadId: string,
    stamp: string,
    run: (signal: AbortSignal) => AsyncIterable<AaspEvent>,
    useStorage: boolean,
  ) {
    entries.get(threadId)?.abort?.abort();
    const abort = new AbortController();
    const current = () => entries.get(threadId)?.abort === abort;
    put(threadId, { stamp, abort, state: { status: "running", brief: normalizeBrief(null) } });
    try {
      if (useStorage && options.storage) {
        const raw = await options.storage.get(storageKey(threadId)).catch(() => null);
        if (!current()) return;
        if (raw) {
          const saved = JSON.parse(raw) as { stamp?: string; brief?: unknown };
          if (saved.stamp === stamp) {
            put(threadId, { stamp, state: { status: "done", brief: normalizeBrief(saved.brief) } });
            return;
          }
        }
      }
      for await (const e of run(abort.signal)) {
        if (!current()) return;
        if (e.event === "partial") {
          put(threadId, { stamp, abort, state: { status: "running", brief: normalizeBrief(e.data.object) } });
        } else if (e.event === "error") {
          put(threadId, { stamp, state: { status: "error", ...e.data } });
          return;
        } else if (e.event === "done") {
          const brief = normalizeBrief(e.data.object);
          put(threadId, { stamp, state: { status: "done", brief } });
          void options.storage?.set(storageKey(threadId), JSON.stringify({ stamp, brief })).catch(() => {});
          return;
        }
      }
      if (current())
        put(threadId, {
          stamp,
          state: {
            status: "error",
            code: "provider_unavailable",
            message: "The AI stream ended early.",
            retryable: true,
          },
        });
    } catch (err) {
      if (!current() || abort.signal.aborted) return;
      const e = err as { code?: string; message?: string; retryable?: boolean };
      put(threadId, {
        stamp,
        state: {
          status: "error",
          code: e.code ?? "provider_unavailable",
          message: e.message ?? "Akatsuki AI is not available right now.",
          retryable: e.retryable ?? true,
        },
      });
    }
  }

  return {
    get(threadId, stamp) {
      const e = entries.get(threadId);
      return e && e.stamp === stamp ? e.state : IDLE;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    ensure(threadId, stamp, run) {
      const e = entries.get(threadId);
      if (e && e.stamp === stamp) return;
      void start(threadId, stamp, run, true);
    },
    retry(threadId, stamp, run) {
      void start(threadId, stamp, run, false);
    },
    clear() {
      for (const e of entries.values()) e.abort?.abort();
      entries.clear();
      emit();
    },
  };
}
