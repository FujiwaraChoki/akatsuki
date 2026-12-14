// The thread brief (ARCHITECTURE §12.9): opening a conversation prepares it. One request returns what it says,
// what it asks of you and three replies; nothing has to be asked for. Choosing a reply (click, or 1 2 3) fills
// the draft, it never sends. Each brief runs once per state of the thread and is kept on this device.
//
// Without the newer consent (or with "Prepare conversations as I open them" off) the same brief runs on
// request: the Prepare button, Shift+S or Shift+R.
import type { BriefState, BriefStore } from "@akatsuki/ai";
import { finishSignOff } from "@akatsuki/ai/sender";
import { Button, Crumb, Kbd, useToast } from "@akatsuki/ui";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { navigate } from "../app/router.tsx";
import { useBackend, useBodies } from "../backend/context.tsx";
import type { ThreadDetail, ThreadId } from "../backend/types.ts";
import { composer } from "../compose/store.ts";
import { defaultStore, type KvStore, onLocalWipe } from "../lib/kv.ts";
import { parseSnoozeInput } from "../mail/snoozeTimes.ts";
import { openReminder } from "../reminders/extension.tsx";
import { EgressNote } from "./Egress.tsx";
import { correspondentsFor, otherAddresses, useMemory } from "./memory.ts";
import type { AiModule } from "./module.ts";
import { ensureBodies, threadForAi } from "./thread.ts";
import { STATUS_COPY, useAi } from "./useAi.ts";

let store: BriefStore | null = null;
let kv: KvStore<string> | null = null;

/** The one brief store of this tab (created with the AI chunk); finished briefs go to IndexedDB. */
export function briefStore(mod: AiModule): BriefStore {
  if (!store) {
    const db = () => {
      kv ??= defaultStore<string>("briefs");
      return kv;
    };
    store = mod.createBriefStore({
      storage: {
        get: async (k) => (await db().get(k)) ?? null,
        set: (k, v) => db().put(k, v),
        remove: (k) => db().delete(k),
      },
    });
  }
  return store;
}

/** Sign-out and tests: forget what is in memory (sign-out deletes the database). */
export function resetBriefs(): void {
  store?.clear();
  store = null;
  kv = null;
}

onLocalWipe(resetBriefs);

// One-shot requests from shortcuts and the palette to the brief of the open thread.
let request: { threadId: string; seq: number; at: number } | null = null;
let seq = 0;
const listeners = new Set<() => void>();
export function requestBrief(threadId: string) {
  request = { threadId, seq: ++seq, at: Date.now() };
  for (const l of [...listeners]) l();
}
const subscribeRequest = (cb: () => void) => {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
};

const IDLE: BriefState = { status: "idle" };
const noSubscribe = () => () => {};

/**
 * A suggested reply goes into the reply already open on this thread (at the caret, which then has the keyboard);
 * otherwise it opens a reply with that text. It never sends.
 */
function pickSuggestedReply(threadId: ThreadId, body: string) {
  const open = composer.get().draft;
  if (open && open.threadId === threadId && open.mode !== "forward") composer.ask("insert", body);
  else composer.requestReply(threadId, "reply", body);
}

export function ThreadBrief({ detail }: { detail: ThreadDetail }) {
  const ai = useAi();
  const backend = useBackend();
  const m = backend.useMutations();
  const me = backend.useMe();
  const loader = useBodies();
  const mem = useMemory(ai);
  const { toast } = useToast();
  const mod = ai.ai;
  const threadId = detail.thread._id;
  const tz = me?.profile.timezone ?? "UTC";

  const messages = useMemo(() => detail.messages.filter((x) => !x.isDraft), [detail.messages]);
  const last = messages[messages.length - 1];
  const people = useMemo(
    () =>
      otherAddresses(
        [...messages].reverse().flatMap((x) => [...(x.from ? [x.from] : []), ...x.to, ...x.cc]),
        mem.person.addresses,
      ),
    [messages, mem.person.addresses],
  );
  const emails = useMemo(() => people.map((p) => p.email), [people]);
  const known = backend.useCorrespondents(emails.length > 0 ? emails : null);

  const status = ai.status("thread_brief");
  const consent = ai.settings.consent;
  const proactive = !!mod?.proactiveAllowed(consent as never);
  const [asked, setAsked] = useState(false);
  const [stamp, setStamp] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);

  // What the run needs, read at the moment it starts (the memory may arrive after the thread).
  const latest = useRef({ mem, known, people, detail, tz });
  latest.current = { mem, known, people, detail, tz };

  const ready = status === "ready" && !!mod && !!last && mem.status !== "loading";
  const lastId = last?._id;
  const count = messages.length;
  const triage = detail.thread.triage ?? null;
  const triageKey = triage ? `${triage.category}:${triage.needsReply}` : "";
  const run = ai.run;
  const runRef = useRef(run);
  runRef.current = run;

  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the thread's state, not object identity
  useEffect(() => {
    if (!ready || !mod || !lastId || (!proactive && !asked)) return;
    let alive = true;
    void (async () => {
      const now = latest.current;
      await ensureBodies(loader, now.detail);
      if (!alive) return;
      const thread = threadForAi(now.detail, loader, now.tz);
      const lastFromSelf = !!now.detail.messages.filter((x) => !x.isDraft).at(-1)?.isOutbound;
      const plan = asked
        ? { run: true, replies: !lastFromSelf }
        : mod.briefPlan({
            consent: consent as never,
            messageCount: thread.messages.length,
            lastFromSelf,
            textChars: thread.messages.reduce((n, x) => n + x.text.length, 0),
            triage,
          });
      if (!plan.run) return;
      const s = mod.briefStamp(
        { lastMessageId: lastId, messageCount: count },
        plan.replies,
        now.mem.person.name,
      );
      setStamp(s);
      briefStore(mod).ensure(threadId, s, (signal) => {
        const at = latest.current;
        const vars = mod.threadBriefVars({
          thread,
          replies: plan.replies,
          person: at.mem.person,
          memory: at.mem.memory,
          correspondents: correspondentsFor(at.people, at.known),
        });
        return runRef.current("thread_brief", vars, signal);
      });
    })();
    return () => {
      alive = false;
    };
  }, [
    ready,
    mod,
    threadId,
    lastId,
    count,
    proactive,
    asked,
    triageKey,
    mem.person.name,
    known !== undefined,
  ]);

  const briefs = mod ? briefStore(mod) : null;
  const state = useSyncExternalStore(
    briefs ? briefs.subscribe : noSubscribe,
    () => (briefs && stamp ? briefs.get(threadId, stamp) : IDLE),
    () => IDLE,
  );

  // Shift+S / Shift+R / the palette: prepare now. When AI cannot run, say why and how to fix it.
  const req = useSyncExternalStore(
    subscribeRequest,
    () => request,
    () => request,
  );
  const handled = useRef(request?.seq ?? 0);
  useEffect(() => {
    if (!req || req.seq === handled.current || req.threadId !== threadId) return;
    handled.current = req.seq;
    if (Date.now() - req.at > 2000) return;
    if (status !== "ready" && status !== "loading") {
      toast({
        id: "ai-unavailable",
        title: STATUS_COPY[status],
        action: { label: "Open AI settings", onAction: () => navigate("/settings/ai") },
      });
      return;
    }
    setHidden(false);
    setAsked(true);
  }, [req, threadId, status, toast]);

  const retry = useCallback(() => {
    if (!mod || !stamp) return;
    const now = latest.current;
    const thread = threadForAi(now.detail, loader, now.tz);
    const replies = stamp.endsWith(":r");
    briefStore(mod).retry(threadId, stamp, (signal) =>
      runRef.current(
        "thread_brief",
        mod.threadBriefVars({
          thread,
          replies,
          person: now.mem.person,
          memory: now.mem.memory,
          correspondents: correspondentsFor(now.people, now.known),
        }),
        signal,
      ),
    );
  }, [mod, stamp, loader, threadId]);

  const brief = state.status === "running" || state.status === "done" ? state.brief : null;
  const replies =
    state.status === "done"
      ? state.brief.replies.map((r) => ({ ...r, body: finishSignOff(r.body, mem.person.name) }))
      : [];
  // 1, 2, 3 put a suggested reply in the draft while the pills are on screen (no field or dialog has the keys).
  useEffect(() => {
    if (replies.length === 0) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || !/^[1-3]$/.test(e.key)) return;
      const t = e.target as HTMLElement | null;
      if (t?.isContentEditable || (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      // The docked composer is a non-modal dialog: only other dialogs (palette, pickers) own the keys.
      if (document.querySelector('[role="dialog"]:not(.ak-compose)')) return;
      const body = replies[Number(e.key) - 1]?.body;
      if (!body) return;
      e.preventDefault();
      pickSuggestedReply(threadId as ThreadId, body);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [replies, threadId]);

  // Until AI is turned on the reader says nothing about it; Shift+S answers with a toast and a link.
  if (status === "loading" || status === "consent") return null;
  const where = ai.provenance("thread_brief");
  const streaming = state.status === "running";
  const hasText = !!brief && (brief.tldr || brief.points.length > 0 || brief.asks.length > 0);
  const manual = !proactive;
  if (!manual && state.status === "idle") return null;
  return (
    <section className="ak-ai" aria-label="AI">
      {brief && hasText && !hidden && (
        <div className="ak-sum ak-sum--summary" aria-live="polite">
          <div className="ak-sum__head">
            <Crumb>Brief{where ? ` · ${where}` : ""}</Crumb>
            <button type="button" className="ak-textbutton ak-sum__hide" onClick={() => setHidden(true)}>
              Hide
            </button>
          </div>
          <div className="ak-sum__text" data-streaming={streaming || undefined}>
            {brief.tldr && <p className="ak-sum__tldr">{brief.tldr}</p>}
            {brief.points.length > 0 && (
              <ul className="ak-ai__list">
                {brief.points.map((b, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: streamed list, positional
                  <li key={i}>{b}</li>
                ))}
              </ul>
            )}
          </div>
          {brief.asks.length > 0 && (
            <>
              <h3 className="ak-crumb ak-ai__sub">Asked of you</h3>
              <ul className="ak-ai__list">
                {brief.asks.map((x, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: positional
                  <li key={i}>{x}</li>
                ))}
              </ul>
            </>
          )}
          {brief.deadlines.length > 0 && (
            <>
              <h3 className="ak-crumb ak-ai__sub">Deadlines</h3>
              <ul className="ak-ai__list">
                {brief.deadlines.map((x, i) => {
                  const at = x.due ? parseSnoozeInput(x.due, Date.now(), tz) : null;
                  return (
                    // biome-ignore lint/suspicious/noArrayIndexKey: positional
                    <li key={i}>
                      {x.text}
                      {x.due ? ` (${x.due})` : ""}{" "}
                      <button
                        type="button"
                        className="ak-textbutton"
                        disabled={streaming}
                        onClick={() =>
                          openReminder({
                            threadId: threadId as ThreadId,
                            note: x.text,
                            ...(at !== null && { at }),
                          })
                        }
                      >
                        Remind me
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
      )}
      {streaming && !hasText && (
        <p className="ak-egress ak-ai__preparing" aria-live="polite">
          Preparing this conversation…
        </p>
      )}
      {state.status === "error" && (
        <p className="ak-ai__error ak-ai__error--summary" role="alert">
          <span className="ak-ai__bang" aria-hidden="true">
            !
          </span>
          Couldn't prepare this conversation: {state.message} ·{" "}
          <button type="button" className="ak-textbutton" onClick={retry}>
            Retry
          </button>
        </p>
      )}

      {replies.length > 0 && (
        // Suggested replies (SPEC §3.8): three pills with 1, 2, 3. Choosing one fills the draft.
        <div className="ak-ai__suggest">
          <fieldset className="ak-ai__replies">
            <legend className="ak-visually-hidden">Suggested replies</legend>
            {replies.map((x, i) => (
              <button
                // biome-ignore lint/suspicious/noArrayIndexKey: positional
                key={i}
                type="button"
                className="ak-ai__reply"
                title={x.body}
                onClick={() => pickSuggestedReply(threadId as ThreadId, x.body)}
              >
                <span className="ak-ai__reply-label">{x.label}</span>
                <Kbd keys={String(i + 1)} />
              </button>
            ))}
          </fieldset>
          {where && <Crumb className="ak-ai__where">Suggested · {where}</Crumb>}
        </div>
      )}

      {manual && (
        <div className="ak-ai__bar" role="toolbar" aria-label="AI actions">
          <Button
            size="sm"
            variant="ghost"
            shortcut="ai.summarize"
            loading={streaming}
            onClick={() => {
              setHidden(false);
              if (state.status === "error") retry();
              else setAsked(true);
            }}
          >
            Prepare
          </Button>
          {status === "ready" && (consent.version ?? 0) < 2 ? (
            <p className="ak-egress ak-ai__egress">
              Akatsuki can prepare each conversation as you open it: a summary, what is asked of you and three
              replies. {ai.egress("thread_brief")}.{" "}
              <button
                type="button"
                className="ak-textbutton"
                onClick={() =>
                  void m
                    .saveAiSettings({ consent: { ...consent, version: 2, proactive: true } })
                    .catch(() => undefined)
                }
              >
                Turn on
              </button>
            </p>
          ) : (
            <EgressNote ai={ai} feature="thread_brief" className="ak-ai__egress" />
          )}
        </div>
      )}
    </section>
  );
}
