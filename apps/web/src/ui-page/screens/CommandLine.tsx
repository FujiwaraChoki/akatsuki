// The one line that does everything. It reads what was said on this device (packages/pilot), shows a plan for whatever
// would change mail, and does the rest at once. What it has to say appears above the line, growing out of it; what
// it finds and does is written on the page.
import {
  type ActPlan,
  type Addr,
  type CommandContext,
  firstNameOf,
  type Intent,
  listSome,
  nameOf,
  type PastEvent,
  type Plan,
  type PlanItem,
  parseCommand,
  pastObject,
  pastTense,
  planCommand,
  planThreadIds,
  type Skill,
  startLetter,
  withoutItem,
} from "@akatsuki/pilot";
import { useReply, useStore } from "@akatsuki/pilot/react";
import { errorMessage } from "@akatsuki/ui";
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { dictationSupported, useDictation } from "../../ai/dictation.ts";
import { navigate, useRoute } from "../../app/router.tsx";
import { useBackend, useBodies } from "../../backend/context.tsx";
import type { ThreadId, ThreadRow } from "../../backend/types.ts";
import { uuidv7 } from "../../lib/ids.ts";
import type { BuildAction } from "../../mail/useMailActions.ts";
import { usePhone } from "../kit/motion.ts";
import { DONE, dismissNotice, notify, useNotice } from "../kit/notices.tsx";
import { entryDate } from "../kit/text.ts";
import { Unfold } from "../kit/Unfold.tsx";
import { Button, Word } from "../kit/Word.tsx";
import { useAskContacts, useAskMail } from "../state/ask.ts";
import { chooseNone, chosen } from "../state/chosen.ts";
import { desk, discardDraft, isDraft, replies, setSendAt } from "../state/desk.ts";
import { found } from "../state/found.ts";
import { chooseByKeys } from "../state/keys.ts";
import { beginLetter } from "../state/letter.ts";
import { onScreen, open as openThing, passOn, wanted } from "../state/line.ts";
import { type Did, useMail } from "../state/mail.tsx";
import { usePeople } from "../state/people.ts";
import { reviseReply } from "../state/prepare.tsx";
import { useUnsubscribe } from "../state/senders.ts";
import type { Today } from "../state/today.ts";
import { Chosen } from "./Chosen.tsx";
import { openThread } from "./Page.tsx";
import { showWriter } from "./Reply.tsx";

/** What this command line does beyond changing mail and writing (packages/pilot). */
const CAN: ReadonlySet<Skill> = new Set(["block", "unsubscribe", "forward", "then"]);

const HISTORY = "ak:page-said";
const HISTORY_MAX = 50;
const said = {
  list(): string[] {
    try {
      const x = JSON.parse(sessionStorage.getItem(HISTORY) ?? "[]");
      return Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : [];
    } catch {
      return [];
    }
  },
  add(text: string) {
    try {
      const next = [...said.list().filter((x) => x !== text), text].slice(-HISTORY_MAX);
      sessionStorage.setItem(HISTORY, JSON.stringify(next));
    } catch {
      // Nothing to recall then.
    }
  },
};

/** "Not this conversation?": where else the same words can go. */
interface Elsewhere {
  /** The conversation that was taken. */
  threadId: string;
  items: PlanItem[];
  /** A letter of its own to these people. */
  people: Addr[];
  /** Has the words written in another conversation, and takes them back from this one. */
  move: (threadId: string) => void;
  letter: () => void;
}

type Panel =
  | { kind: "plan"; plan: ActPlan; rows: ReadonlyMap<string, ThreadRow>; rest: string | null }
  | { kind: "question"; plan: Extract<Plan, { kind: "question" }>; intent: Intent }
  | {
      kind: "says";
      text: string;
      retry?: () => void;
      others?: Elsewhere;
      pages?: { sender: Addr; url: string }[];
    };

const EVERYTHING =
  "(?:(?:everything|all|the (?:mail|rest|messages|conversations|ones?)|what(?=\\W+(?:is|was)))\\s+)?";
const THAT_IS = "(?:(?:that|which|you|i)?\\s*(?:is|was|are|were|have|has|put)?\\s+)?";
const ASIDE = new RegExp(`\\b${EVERYTHING}${THAT_IS}set aside\\b`, "i");
const KNOWING = new RegExp(`\\b${EVERYTHING}${THAT_IS}worth knowing\\b`, "i");
/** The page has names for its own paragraphs: "archive everything set aside" means what stands there. */
function paragraphOf(sentence: string, today: Today): { sentence: string; ids: string[] } | null {
  for (const [words, ids] of [
    [ASIDE, today.run.setAside.flatMap((g) => g.threadIds)],
    [KNOWING, today.run.fyi.map((f) => f.threadId)],
  ] as const)
    if (words.test(sentence) && ids.length > 0) return { sentence: sentence.replace(words, "those"), ids };
  return null;
}

export function CommandLine({ today }: { today: Today }) {
  const mail = useMail();
  const { ai, mem, tz, now, myEmails, ownLabels, act, snooze, remind, block, undoLast } = mail;
  const unsubscribe = useUnsubscribe();
  const backend = useBackend();
  const loader = useBodies();
  const route = useRoute();
  const phone = usePhone();
  const people = usePeople();
  const askMail = useAskMail();
  const askContacts = useAskContacts();
  const thing = useStore(openThing);
  /** There is a reply to change. */
  const answering = useStore(desk).has(thing?.key ?? "");
  const words = useReply(replies, thing?.key ?? "");
  const want = useStore(wanted);
  const several = useStore(chosen);
  const { notice, hold } = useNotice();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [panel, setPanel] = useState<Panel | null>(null);
  const [busy, setBusy] = useState(false);
  const [focused, setFocused] = useState(false);
  const [revising, setRevising] = useState(false);
  /** Something was just done from here: no suggestions until the person comes back to the line. */
  const [still, setStill] = useState(false);
  const recall = useRef<{ at: number; typed: string } | null>(null);
  const turn = useRef(0);

  // Someone wants to say something: the focus is here before the first character arrives.
  const seen = useRef(want?.seq ?? 0);
  useLayoutEffect(() => {
    if (!want || want.seq === seen.current) return;
    seen.current = want.seq;
    const { text: more } = want;
    // What was left on the line stays there.
    if (more !== undefined) setText((t) => (t && !/\s$/.test(t) ? `${t} ${more}` : t + more));
    setRevising(want.why === "revise");
    input.current?.focus({ preventScroll: true });
  }, [want]);
  const thingKey = thing?.key ?? null;
  const thingBefore = useRef(thingKey);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another conversation is another subject
  useEffect(() => {
    const before = thingBefore.current;
    thingBefore.current = thingKey;
    setRevising(false);
    // "Not this conversation?" goes with the conversation it asks about.
    setPanel((p) => (p?.kind === "says" && (!p.others || p.others.threadId !== before) ? p : null));
  }, [thingKey]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `now` moves the clock on
  const context = useMemo<CommandContext>(
    () => ({
      open:
        thing && !thing.letter && thing.detail
          ? {
              threadId: thing.detail.thread._id,
              people: thing.detail.thread.participants.filter((p) => !myEmails.has(p.email.toLowerCase())),
            }
          : null,
      letter: !!thing?.letter,
      people,
      labels: ownLabels,
      now: Date.now(),
      timeZone: tz,
      can: CAN,
    }),
    [thing, people, ownLabels, tz, myEmails, now],
  );

  const nlSearch = async (sentence: string) => {
    const vars = {
      query: sentence,
      today: new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(Date.now()),
      timezone: tz,
      labels: ownLabels.map((l) => l.name).join("\n"),
      splits: "",
    };
    for await (const e of ai.run("nl_search", vars)) {
      if (e.event === "error") throw e.data;
      if (e.event === "done") return e.data.object as { query: string; explanation: string };
    }
    throw new Error("No answer.");
  };

  // ───────────── doing ─────────────

  const say = (text: string, more: Omit<Extract<Panel, { kind: "says" }>, "kind" | "text"> = {}) =>
    setPanel({ kind: "says", text, ...more });

  const revise = async (key: string, instruction: string) => {
    if (ai.status("write") !== "ready")
      return say("Akatsuki does not write here. Type into the text to change it.");
    showWriter();
    const detail = key.startsWith("letter:") ? null : await backend.fetchThread(key as ThreadId);
    const to = desk.get().get(key)?.draft.to;
    const result = await reviseReply(key, instruction, { ai, mem, detail, loader, tz, ...(to && { to }) });
    if (result === "failed") say(replies.get(key).error?.message ?? "That did not work.");
  };

  const compose = async (sentence: string, recipients: readonly Addr[]) => {
    const start = await startLetter(sentence, {
      people: [...recipients, ...people],
      lookup: askContacts,
    });
    navigate("/compose");
    void beginLetter(start, { ...mail, loader });
  };

  /** Says where the words went when they could have been meant for another place, and offers the others. */
  const askWhere = (
    plan: { title: string; threadId: string; alternatives: PlanItem[] },
    people: Addr[],
    row: ThreadRow | undefined,
    move: (threadId: string) => void,
    letter: () => void,
  ) => {
    const named = new Set(people.map((p) => p.email.toLowerCase()));
    const crowd = row?.participants.some(
      (p) => !named.has(p.email.toLowerCase()) && !myEmails.has(p.email.toLowerCase()),
    );
    if (plan.alternatives.length === 0 && !(crowd && people.length > 0)) return;
    say(`${plan.title}. Not this conversation?`, {
      others: { threadId: plan.threadId, items: plan.alternatives, people, move, letter },
    });
  };

  const execute = async (plan: ActPlan, rows: ReadonlyMap<string, ThreadRow>, rest: string | null) => {
    const list = planThreadIds(plan).flatMap((id) => rows.get(id) ?? []);
    const { verb, until, label, note } = plan.params;
    setPanel(null);
    chooseNone();
    // On a phone the open conversation covers the page the sentence is written on.
    const covered = route.name === "mail" && route.view.kind === "home" && phone && thing;
    const tell = (did: Did) => {
      if (!covered) return;
      const event = { ...did, ...pastObject(list, myEmails) } as PastEvent;
      notify({
        id: DONE,
        title: pastTense(event, { now: Date.now(), timeZone: tz }),
        durationMs: 10_000,
        action: { label: "Undo", onAction: () => void undoLast() },
      });
    };
    const run = (build: BuildAction, did: Did) => {
      if (act(list, build, did)) tell(did);
    };
    if (verb === "archive") run((a) => a.archive(), { kind: "archived" });
    else if (verb === "trash") run((a) => a.trash(), { kind: "trashed" });
    else if (verb === "spam") run((a) => a.spam(), { kind: "spam" });
    else if (verb === "read") run((a) => a.markRead(), { kind: "read" });
    else if (verb === "unread") run((a) => a.markUnread(), { kind: "unread" });
    else if (verb === "star") run((a) => a.star(), { kind: "starred" });
    else if (verb === "unstar") run((a) => a.unstar(), { kind: "unstarred" });
    else if (verb === "snooze" && until !== null) {
      snooze(list, until);
      tell({ kind: "snoozed", until });
    } else if (verb === "remind" && until !== null)
      for (const row of list) remind(row, until, { always: true, ...(note && { note }) });
    else if (verb === "label" && label) {
      await mail.label(list, label.name);
    } else if (verb === "block") {
      const targets = plan.items.flatMap((i) => {
        const row = rows.get(i.threadIds[0]!);
        return row && i.sender ? [{ row, sender: i.sender }] : [];
      });
      if (await block(targets)) tell({ kind: "blocked" });
    } else if (verb === "unsubscribe") {
      setBusy(true);
      const { asked, pages, failed } = await unsubscribe(
        plan.items.flatMap((i) => (i.sender ? [{ threadId: i.threadIds[0]!, sender: i.sender }] : [])),
      ).finally(() => setBusy(false));
      const names = (list: readonly Addr[]) => listSome(list.map(nameOf), 3);
      say(
        [
          asked.length > 0 && `Asked ${names(asked)} to stop writing.`,
          pages.length > 0 &&
            `${names(pages.map((p) => p.sender))} ${pages.length === 1 ? "has a page" : "have pages"} for that.`,
          failed.length > 0 &&
            `${names(failed)} ${failed.length === 1 ? "gives" : "give"} no safe way to leave. Blocking works.`,
        ]
          .filter(Boolean)
          .join(" "),
        pages.length > 0 ? { pages } : {},
      );
    }
    setStill(true);
    if (rest) return submit(rest);
    input.current?.focus({ preventScroll: true });
  };

  const run = async (intent: Intent, sentence: string, ids?: readonly string[]) => {
    const then = intent.kind === "reply" ? (intent.rest ?? null) : null;
    const mine = ++turn.current;
    setBusy(true);
    const rows = new Map(today.rows);
    for (const r of onScreen.get()) rows.set(r._id, r);
    if (thing?.detail) rows.set(thing.detail.thread._id, thing.detail.thread);
    const search = async (query: string) => {
      const hits = await askMail(query);
      for (const r of hits) rows.set(r._id, r);
      return hits;
    };
    try {
      const plan = await planCommand<ThreadRow>(intent, [...rows.values()], {
        ...context,
        can: CAN,
        myEmails,
        shown: ids ?? onScreen.get().map((r) => r._id),
        search,
        ...(ai.status("nl_search") === "ready" && { nlSearch }),
        complete: today.inboxComplete,
      });
      if (mine !== turn.current) return;
      setPanel(null);
      switch (plan.kind) {
        case "act":
          setText("");
          setPanel({ kind: "plan", plan, rows, rest: intent.kind === "act" ? intent.rest : null });
          break;
        case "question":
          setPanel({ kind: "question", plan, intent });
          break;
        case "nothing":
          say(plan.title);
          break;
        case "error":
          say(plan.title, plan.retryable ? { retry: () => void run(intent, sentence, ids) } : {});
          break;
        case "reply":
          setText("");
          openThread(plan.threadId);
          if (intent.kind === "reply" && intent.to !== "open") {
            const before = replies.get(plan.threadId).text;
            const fresh = !isDraft(plan.threadId);
            const takeBack = () => {
              if (!plan.instruction) return;
              replies.stop(plan.threadId);
              if (fresh)
                discardDraft(
                  plan.threadId,
                  (clientDraftId) => mail.m.discardDraft({ clientOpId: uuidv7(), clientDraftId }),
                  true,
                );
              const r = replies.get(plan.threadId);
              if (r.text === before) return;
              if (r.canUndo) replies.undo(plan.threadId);
              // The prepared answer had not arrived yet: it is laid out when the conversation is opened again.
              else if (fresh) replies.discard(plan.threadId);
            };
            const people = plan.people ?? (plan.person ? [plan.person] : []);
            askWhere(
              plan,
              people,
              rows.get(plan.threadId),
              (id) => {
                takeBack();
                openThread(id);
                if (plan.instruction) void revise(id, plan.instruction);
              },
              () => {
                takeBack();
                void compose(sentence, people);
              },
            );
          }
          if (plan.instruction) void revise(plan.threadId, plan.instruction);
          if (then) setText(then);
          break;
        case "revise":
          setText("");
          if (thing) void revise(thing.key, plan.instruction);
          break;
        case "compose":
          setText("");
          // Several people without a conversation of their own: the letter goes to all who were named.
          await compose(sentence, plan.recipients);
          if (then) setText(then);
          break;
        case "forward": {
          setText("");
          // A reply that was being written there is not thrown away with the forward.
          const begun = isDraft(plan.threadId);
          passOn.set({
            threadId: plan.threadId,
            to: plan.recipients,
            unresolved: plan.unresolved,
            note: plan.instruction,
          });
          openThread(plan.threadId);
          showWriter(900);
          askWhere(
            plan,
            [],
            undefined,
            (id) => {
              if (!begun)
                discardDraft(plan.threadId, (clientDraftId) =>
                  mail.m.discardDraft({ clientOpId: uuidv7(), clientDraftId }),
                );
              passOn.set({
                threadId: id,
                to: plan.recipients,
                unresolved: plan.unresolved,
                note: plan.instruction,
              });
              openThread(id);
              showWriter(900);
            },
            () => {},
          );
          break;
        }
        case "find":
          setText("");
          found.set({ query: plan.query, sentence, explanation: plan.explanation, guess: plan.guess });
          navigate(`/search?q=${encodeURIComponent(plan.query)}`);
          break;
        case "navigate":
          setText("");
          go(plan.to, plan.label?._id);
          break;
        case "undo":
          setText("");
          if (!(await undoLast())) say("There is nothing left to undo.");
          break;
        case "send": {
          setText("");
          if (!thing) return say("Open what you want to send first.");
          if (plan.at !== null) setSendAt(thing.key, plan.at);
          say(plan.title);
          chooseByKeys();
          requestAnimationFrame(() => document.querySelector<HTMLElement>(".pa-button--send")?.focus());
          break;
        }
      }
    } catch (e) {
      if (mine === turn.current) say(errorMessage(e));
    } finally {
      if (mine === turn.current) setBusy(false);
    }
  };

  const submit = (sentence: string) => {
    const s = sentence.trim();
    if (!s) return;
    said.add(s);
    setStill(true);
    recall.current = null;
    // "Say it differently" was pressed: whatever comes now is about the words.
    if (revising && thing && desk.get().has(thing.key)) {
      const intent = parseCommand(s, context);
      setRevising(false);
      if (intent.kind !== "undo" && intent.kind !== "send") {
        setText("");
        setPanel(null);
        void revise(thing.key, s);
        return;
      }
    }
    const named = paragraphOf(s, today);
    void run(parseCommand(named?.sentence ?? s, context), s, named?.ids);
  };

  const dictation = useDictation(ai, (words) => {
    setText(words);
    submit(words);
  });
  const speaking = dictation.state.status === "recording";
  const canSpeak = dictationSupported() && ai.status("dictation") === "ready";

  const cancel = useCallback(() => {
    turn.current++;
    setBusy(false);
    setPanel(null);
  }, []);
  const back = (by: 1 | -1) => {
    const list = said.list();
    const from = recall.current ?? { at: list.length, typed: text };
    const at = Math.min(list.length, Math.max(0, from.at + by));
    recall.current = { at, typed: from.typed };
    setText(at === list.length ? from.typed : list[at]!);
  };

  // ───────────── what stands above the line ─────────────

  const examples = useExamples(today, !!thing, !!thing?.letter);
  const idle = focused && !still && !text && !panel && !notice && !busy;
  let above: ReactNode = null;
  if (panel?.kind === "plan")
    above = (
      <PlanView
        panel={panel}
        onChange={(plan) => (plan ? setPanel({ ...panel, plan }) : cancel())}
        then={panel.rest}
        onGo={() => void execute(panel.plan, panel.rows, panel.rest).catch((e) => say(errorMessage(e)))}
        onCancel={() => {
          // Only the one that was cancelled is off the table; the other thing that was said waits on the line.
          if (panel.rest) setText(panel.rest);
          cancel();
          input.current?.focus();
        }}
      />
    );
  else if (panel?.kind === "question")
    above = (
      <div className="pa-line__says">
        <p className="pa-line__title" role="status">
          {panel.plan.title}
        </p>
        {panel.plan.choices.length > 0 && (
          <ul className="pa-line__choices">
            {panel.plan.choices.map((c) => (
              <li key={`${c.label}${c.detail}`}>
                <button type="button" onClick={() => void run(c.intent, text)}>
                  <span>{c.label}</span>
                  {c.detail && <span className="pa-menu__hint">{c.detail}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  else if (panel?.kind === "says")
    above = (
      <div className="pa-line__says">
        <p role="status">
          {panel.text}{" "}
          {panel.retry && (
            <Word inline onClick={panel.retry}>
              Try again
            </Word>
          )}
        </p>
        {panel.pages && (
          <ul className="pa-line__choices">
            {panel.pages.map((p) => (
              <li key={p.sender.email}>
                <button type="button" onClick={() => window.open(p.url, "_blank", "noopener,noreferrer")}>
                  <span>Open the page of {nameOf(p.sender)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {panel.others && (
          <ul className="pa-line__choices">
            {panel.others.items.slice(0, 3).map((o) => (
              <li key={o.threadIds[0]}>
                <button
                  type="button"
                  onClick={() => {
                    setPanel(null);
                    panel.others?.move(o.threadIds[0]!);
                  }}
                >
                  <span>{o.line}</span>
                  <span className="pa-menu__hint">{entryDate(o.at, now, tz)}</span>
                </button>
              </li>
            ))}
            {panel.others.people.length > 0 && (
              <li>
                <button
                  type="button"
                  onClick={() => {
                    setPanel(null);
                    panel.others?.letter();
                  }}
                >
                  <span>A new letter to {listSome(panel.others.people.map(firstNameOf), 3)}</span>
                </button>
              </li>
            )}
          </ul>
        )}
      </div>
    );
  else if (several && (several.size > 0 || !notice)) above = <Chosen />;
  else if (notice)
    above = (
      <div
        className="pa-line__says"
        role={notice.tone === "error" ? "alert" : "status"}
        onPointerEnter={() => hold(true)}
        onPointerLeave={() => hold(false)}
      >
        <p>
          {notice.title}
          {notice.description ? ` ${notice.description}` : ""}
        </p>
        <span className="pa-line__do">
          {[notice.action, notice.secondaryAction].map(
            (a) =>
              a && (
                <Word
                  key={a.label}
                  full
                  onClick={() => {
                    dismissNotice(notice.id);
                    a.onAction();
                  }}
                >
                  {a.label}
                </Word>
              ),
          )}
          {(notice.tone === "error" || !notice.action) && (
            <Word onClick={() => dismissNotice(notice.id)}>Close</Word>
          )}
        </span>
      </div>
    );
  else if (idle && examples.length > 0)
    above = (
      <p className="pa-line__says pa-line__try">
        <span>
          Try{" "}
          {examples.map((e, i) => (
            <span key={e}>
              {i > 0 && (i === examples.length - 1 ? ", or " : ", ")}
              <Word
                inline
                // The line keeps the focus.
                onPointerDown={(x) => x.preventDefault()}
                onClick={() => {
                  setText(e);
                  input.current?.focus();
                }}
              >
                {e}
              </Word>
            </span>
          ))}
        </span>
      </p>
    );

  const placeholder = speaking
    ? "Listening"
    : thing?.letter
      ? words.text
        ? "Say how to change it"
        : "Say what it should say"
      : revising
        ? "How should it be said? Shorter, warmer, in German"
        : several && several.size > 0
          ? "Say what to do with them"
          : thing
            ? answering
              ? "Say what to change, or what to do"
              : "Tell Akatsuki what to do"
            : "Tell Akatsuki what to do";

  // What stays in reach above the line (Send) has to know how tall it is.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const root = document.documentElement;
    const ro = new ResizeObserver(() => root.style.setProperty("--pa-line", `${el.offsetHeight}px`));
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty("--pa-line");
    };
  }, []);

  return (
    <div
      ref={box}
      className="pa-line"
      data-asking={panel?.kind === "plan" || panel?.kind === "question" || undefined}
    >
      <search className="pa-line__box" aria-label="Command line">
        <Unfold open={above !== null}>
          <div className="pa-line__above">{above}</div>
        </Unfold>
        <form
          className="pa-line__row"
          onSubmit={(e) => {
            e.preventDefault();
            submit(text);
          }}
        >
          <input
            ref={input}
            className="pa-line__input"
            aria-label="Tell Akatsuki what to do"
            placeholder={placeholder}
            value={text}
            enterKeyHint="go"
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => {
              recall.current = null;
              setText(e.target.value);
              if (panel) cancel();
            }}
            onFocus={() => setFocused(true)}
            onBlur={() => {
              setFocused(false);
              setStill(false);
              if (!text) setRevising(false);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowUp" && (text === "" || recall.current)) {
                e.preventDefault();
                back(-1);
              } else if (e.key === "ArrowDown" && recall.current) {
                e.preventDefault();
                back(1);
              } else if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                if (panel || busy) cancel();
                else if (text) setText("");
                else e.currentTarget.blur();
              }
            }}
          />
          {busy ? (
            <span className="pa-line__busy" role="status">
              Looking
            </span>
          ) : text ? (
            <Word full type="submit">
              Go
            </Word>
          ) : (
            canSpeak && (
              <button
                type="button"
                className="pa-line__mic"
                aria-pressed={speaking}
                aria-label={speaking ? "Stop listening" : "Say it"}
                onClick={dictation.toggle}
              >
                {speaking ? (
                  <span>Stop</span>
                ) : dictation.state.status === "transcribing" ? (
                  <span>One moment</span>
                ) : (
                  <Mic />
                )}
              </button>
            )
          )}
        </form>
        {dictation.state.status === "error" && (
          <p className="pa-line__says" role="alert">
            {dictation.state.message}
          </p>
        )}
      </search>
    </div>
  );
}

const Mic = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 18 18"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.25"
    strokeLinecap="round"
    aria-hidden="true"
  >
    <rect x="6.5" y="1.75" width="5" height="9" rx="2.5" />
    <path d="M3.75 8.5a5.25 5.25 0 0 0 10.5 0M9 13.75v2.5" />
  </svg>
);

/** What will happen, to which conversations, each of which can be left out, and one button that says it. */
function PlanView({
  panel,
  then,
  onChange,
  onGo,
  onCancel,
}: {
  panel: Extract<Panel, { kind: "plan" }>;
  /** What follows when this is done: "tell Tom yes". */
  then: string | null;
  onChange: (plan: ActPlan | null) => void;
  onGo: () => void;
  onCancel: () => void;
}) {
  const { now, tz } = useMail();
  const { plan } = panel;
  const go = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    go.current?.focus({ preventScroll: true });
    chooseByKeys();
  }, []);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Escape anywhere in the plan closes it
    <div
      className="pa-plan"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          onCancel();
        }
      }}
    >
      <p className="pa-line__title" role="status">
        {plan.title}
      </p>
      <ul className="pa-plan__items">
        {plan.items.map((i) => (
          <li key={i.threadIds[0]}>
            <span className="pa-plan__who">{i.name}</span>
            <span className="pa-plan__what">{i.line}</span>
            <time className="pa-entry__date">{entryDate(i.at, now, tz)}</time>
            {i.removable && (
              <Word
                aria-label={`Leave out ${i.name}, ${i.line}`}
                onClick={() => onChange(withoutItem(plan, i.threadIds[0]!))}
              >
                Leave out
              </Word>
            )}
          </li>
        ))}
      </ul>
      {plan.consequence && <p className="pa-quiet">{plan.consequence}</p>}
      {then && <p className="pa-quiet">Then: {then}.</p>}
      {plan.partial && (
        <p className="pa-quiet">Only the mail loaded so far was looked at. There may be more.</p>
      )}
      <div className="pa-acts">
        <Button ref={go} onClick={onGo}>
          {plan.button}
        </Button>
        <Word onClick={onCancel}>Cancel</Word>
      </div>
    </div>
  );
}

/** Things worth saying right now, taken from the page itself. */
function useExamples(today: Today, isOpen: boolean, isLetter: boolean): string[] {
  return useMemo(() => {
    if (isLetter) return ["shorter", "warmer", "more formal"];
    if (isOpen) return ["shorter", "say no", "ask for a call", "snooze until Monday"];
    const first = today.run.decisions[0]?.person.firstName;
    const second = today.run.decisions[1]?.person.firstName;
    const group = today.run.setAside[0]?.kind;
    return [
      first && `tell ${first} yes`,
      group && group !== "other" && `archive the ${group}`,
      second && `find files from ${second}`,
    ].filter((x): x is string => !!x);
  }, [today.run, isOpen, isLetter]);
}

export function go(to: Extract<Plan, { kind: "navigate" }>["to"], labelId?: string): void {
  if (to === "home") navigate("/home");
  else if (to === "settings") navigate("/settings");
  else if (to === "help") document.dispatchEvent(new CustomEvent("pa:help"));
  else if (to === "scheduled") navigate("/reminders");
  else if (to === "label") navigate(labelId ? `/label/${encodeURIComponent(labelId)}` : "/all");
  else navigate(`/${to}`);
}
