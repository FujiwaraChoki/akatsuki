// A new message starts with one question. The answer names the people and says what it is about; the sheet then fills
// with recipients, a subject and the text, and every field stays editable.
import { type Addr, type LetterStart, letterKey, listSome, nameOf, startLetter } from "@akatsuki/pilot";
import { type KeyboardEvent, type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { dictationSupported, useDictation } from "../../ai/dictation.ts";
import { navigate, useLocation } from "../../app/router.tsx";
import type { ThreadRow } from "../../backend/types.ts";
import { parseAddressList } from "../../compose/text.ts";
import { namesOf, openLetter, useLetter, useSending, useWriter } from "../data/letters.ts";
import { desk, type Mailbox, useMailbox } from "../data/mailbox.tsx";
import { replies } from "../data/stores.ts";
import { Button, IconAction, TextAction } from "../kit/controls.tsx";
import { thenFocus } from "../kit/focus.ts";
import { useKeys } from "../kit/keys.tsx";
import { usePhone } from "../kit/phone.ts";
import { offerFor } from "../reply/offer.ts";
import { Sheet, type SheetHandle } from "../reply/Sheet.tsx";
import { leave, useRise } from "../stage/motion.ts";

const open = (key: string, replace = true) =>
  navigate(`/compose?letter=${key.replace(/^letter:/, "")}`, { replace });

/** Whether "back" stays in Akatsuki. A mail link opens this page from another site, and Close must not return there. */
const cameFromHere = (): boolean =>
  (window as { navigation?: { canGoBack: boolean } }).navigation?.canGoBack ?? false;

export function LetterPage() {
  const params = new URLSearchParams(useLocation().split("?")[1] ?? window.location.search);
  const id = params.get("letter");
  const key = id ? letterKey(id) : null;
  const letter = useLetter(key);
  const mb = useMailbox();
  const to = params.get("to");
  const subject = params.get("subject");
  const body = params.get("body");
  const root = useRef<HTMLElement>(null);
  const sheet = useRef<SheetHandle>(null);
  const send = useSending();
  useRise(root, key ?? "question");

  // A letter kept from before a reload, or a link with everything in it.
  const latest = useRef(mb);
  latest.current = mb;
  useEffect(() => {
    if (key && !letter && desk.kept(key)) desk.open(key, () => desk.kept(key)!);
    else if (!key && (body || subject))
      open(
        openLetter(latest.current, {
          to: to ? parseAddressList(to).valid : [],
          subject: subject ?? "",
          body: body ?? "",
        }),
      );
  }, [key, letter, to, subject, body]);

  // Opened from the drafts or from a link: the cursor is where one goes on writing. Not on a phone, where the keyboard
  // would cover what is there.
  const phone = usePhone();
  const there = !!letter;
  useEffect(() => {
    if (key && there && !phone && document.activeElement === document.body) sheet.current?.focusText();
  }, [key, there, phone]);

  const close = () => {
    leave("back");
    if (key && letter && !letter.touched) desk.remove(key);
    if (cameFromHere()) window.history.back();
    else navigate("/");
  };
  useKeys({ "nav.back": close });

  if (key && letter)
    return (
      <article ref={root} className="fo-stage fo-compose" aria-label="New message">
        <p className="fo-above">
          <TextAction small onClick={close}>
            Close
          </TextAction>
        </p>
        <Sheet
          key={key}
          ref={sheet}
          id={key}
          letter={letter}
          detail={null}
          onSend={(at) => {
            leave("send");
            void send(key, null, at);
            navigate("/");
          }}
          onGone={() => navigate("/")}
        />
      </article>
    );
  return (
    <article ref={root} className="fo-stage fo-compose" aria-label="New message">
      <p className="fo-above">
        <TextAction small onClick={close}>
          Close
        </TextAction>
      </p>
      <Question start={to ? parseAddressList(to).valid : []} sheet={sheet} />
    </article>
  );
}

/** People the account knows, most recently written to first. */
function useKnownPeople(mb: Mailbox): Addr[] {
  const sent = mb.backend.useThreadList({ labelKey: "sys:sent" });
  const inbox = mb.backend.useThreadList({ labelKey: "sys:inbox" });
  return useMemo(() => {
    const seen = new Map<string, Addr>();
    const add = (rows: readonly ThreadRow[]) => {
      for (const r of rows)
        if (!r.isBulk)
          for (const a of r.participants) {
            const e = a.email.toLowerCase();
            if (!mb.myEmails.has(e) && !seen.get(e)?.name) seen.set(e, a);
          }
    };
    add(sent.rows);
    add(inbox.rows);
    return [...seen.values()];
  }, [sent.rows, inbox.rows, mb.myEmails]);
}

/** `contacts.search` is a live query; this asks it once for a name. */
function useContactLookup(mb: Mailbox): (name: string) => Promise<Addr[]> {
  const [q, setQ] = useState<string | null>(null);
  const found = mb.backend.useContacts(q);
  const waiting = useRef<{ q: string; resolve: (a: Addr[]) => void } | null>(null);
  useEffect(() => {
    if (!found || !waiting.current || waiting.current.q !== q) return;
    waiting.current.resolve(found);
    waiting.current = null;
  }, [found, q]);
  return useCallback(
    (name) =>
      new Promise<Addr[]>((resolve) => {
        waiting.current?.resolve([]);
        waiting.current = { q: name, resolve };
        setQ(name);
        // A name nobody has must not hold the letter up.
        setTimeout(() => {
          if (waiting.current?.resolve !== resolve) return;
          waiting.current = null;
          resolve([]);
        }, 2500);
      }),
    [],
  );
}

function Question({ start, sheet }: { start: Addr[]; sheet: RefObject<SheetHandle | null> }) {
  const mb = useMailbox();
  const phone = usePhone();
  const people = useKnownPeople(mb);
  const lookup = useContactLookup(mb);
  const write = useWriter();
  const input = useRef<HTMLTextAreaElement>(null);
  const [line, setLine] = useState("");
  const [busy, setBusy] = useState(false);
  const [plan, setPlan] = useState<LetterStart | null>(null);
  const given = plan ? plan.to : start;
  const asksWho = plan?.unresolved[0];
  const canWrite = mb.ai.status("write") === "ready" && !mb.offline;
  const offer = canWrite ? null : offerFor(mb, null);
  const drafts = desk.all().filter((l) => l.draft.mode === "new");

  // biome-ignore lint/correctness/useExhaustiveDependencies: the field comes and goes with these two
  useEffect(() => input.current?.focus({ preventScroll: true }), [canWrite, asksWho]);
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  });

  const begin = (p: LetterStart, instruction: string) => {
    const key = openLetter(mb, { to: p.to, subject: p.subject });
    desk.patch(
      key,
      { cc: p.cc, bcc: p.bcc, showCc: p.cc.length > 0, showBcc: p.bcc.length > 0, instruction },
      { system: true },
    );
    thenFocus(
      () => {
        open(key);
        if (instruction) void write(key, instruction, null);
        else replies.load(key, { text: "", author: canWrite ? "akatsuki" : "you" });
      },
      () => !phone && sheet.current?.focusSay(),
    );
  };
  const submit = async (text: string) => {
    const said = text.trim();
    if (!said || busy) return;
    if (plan && !asksWho) return begin(plan, said);
    setBusy(true);
    const p = await startLetter(said, { people, lookup }).finally(() => setBusy(false));
    const next = { ...p, to: [...start, ...p.to] };
    if (next.unresolved.length > 0) return setPlan(next);
    if (!next.instruction) {
      setPlan(next);
      setLine("");
      input.current?.focus();
      return;
    }
    begin(next, next.instruction);
  };
  const settle = (who: Addr | null) => {
    if (!plan || !asksWho) return;
    const next = {
      ...plan,
      ...(who && { [asksWho.field]: [...plan[asksWho.field], who] }),
      unresolved: plan.unresolved.slice(1),
    };
    if (next.unresolved.length > 0) return setPlan(next);
    if (next.instruction) return begin(next, next.instruction);
    setPlan(next);
    setLine("");
  };
  const byHand = () => {
    const key = openLetter(mb, { to: given });
    // What was typed into the question is the person's own text: it goes along.
    replies.load(key, { text: line.trim(), author: "you" });
    thenFocus(
      () => open(key),
      () => (given.length > 0 ? sheet.current?.focusText() : sheet.current?.focusTo()),
    );
  };
  const mic = useDictation(mb.ai, (spoken) => {
    setLine((l) => (l.trim() ? `${l.trim()} ${spoken}` : spoken));
    input.current?.focus();
  });
  const listening = mic.state.status === "recording" || mic.state.status === "starting";
  const canSpeak = dictationSupported() && mb.ai.status("dictation") === "ready";
  useKeys({
    "compose.send": () => void submit(line),
    "compose.dictate": canSpeak && mic.toggle,
  });
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void submit(line);
    } else if (e.key === "Escape" && !line) input.current?.blur();
  };

  const title = asksWho
    ? asksWho.choices.length > 0
      ? `Which ${asksWho.text}?`
      : `Who is ${asksWho.text}?`
    : given.length > 0
      ? `What do you want to say to ${namesOf(given)}?`
      : "What do you want to say, and to whom?";

  return (
    <section className="fo-sheet fo-question" aria-label="New message">
      <h1 className="fo-title" id="fo-question">
        {title}
      </h1>
      {asksWho ? (
        <Who key={asksWho.text} choices={asksWho.choices} onPick={settle} name={asksWho.text} />
      ) : canWrite ? (
        <textarea
          ref={input}
          className="fo-field fo-question__field"
          rows={1}
          aria-labelledby="fo-question"
          placeholder={
            listening
              ? "Listening"
              : given.length > 0
                ? "Dinner moves to eight"
                : `Tell ${people[0] ? namesOf([people[0]]) : "Tomas"} that dinner moves to eight`
          }
          value={line}
          onChange={(e) => setLine(e.target.value)}
          onKeyDown={onKeyDown}
        />
      ) : (
        offer && (
          <p className="fo-sheet__note">
            <span>{offer.text}</span>
            {offer.run && (
              <TextAction small ink underline onClick={offer.run}>
                {offer.action}
              </TextAction>
            )}
          </p>
        )
      )}
      {mic.state.status === "error" && (
        <p className="fo-sheet__note" role="alert">
          {mic.state.message}
        </p>
      )}
      {!asksWho && (
        <footer className="fo-sheet__foot">
          <div className="fo-sheet__own">
            {canWrite && <TextAction onClick={byHand}>Write it myself</TextAction>}
          </div>
          <div className="fo-sheet__go">
            {canWrite && canSpeak && (
              <IconAction
                icon={listening ? "stop" : "mic"}
                label={listening ? "Stop listening" : "Say it aloud"}
                pressed={listening}
                onClick={mic.toggle}
              />
            )}
            {canWrite ? (
              <Button held={!line.trim()} disabled={busy} onClick={() => void submit(line)}>
                Write it
              </Button>
            ) : (
              <Button onClick={byHand}>Write it myself</Button>
            )}
          </div>
        </footer>
      )}
      {drafts.length > 0 && !asksWho && (
        <ul className="fo-question__drafts" aria-label="Messages you started">
          {drafts.slice(0, 3).map((l) => (
            <li key={l.key}>
              <TextAction
                small
                onClick={() =>
                  thenFocus(
                    () => open(l.key),
                    () => sheet.current?.focusText(),
                  )
                }
              >
                Go on with {l.draft.subject ? `“${l.draft.subject}”` : "your message"}
                {l.draft.to.length > 0 && ` to ${listSome(l.draft.to.map(nameOf), 2)}`}
              </TextAction>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** A name that is several people, or nobody the mailbox knows. */
function Who({
  name,
  choices,
  onPick,
}: {
  name: string;
  choices: readonly Addr[];
  onPick: (a: Addr | null) => void;
}) {
  const [text, setText] = useState("");
  const { valid } = parseAddressList(text);
  return (
    <div className="fo-who-is">
      {choices.map((c) => (
        <button key={c.email} type="button" className="fo-entry" onClick={() => onPick(c)}>
          <span className="fo-entry__title">{nameOf(c)}</span>
          <span className="fo-entry__line">{c.email}</span>
        </button>
      ))}
      <div className="fo-say">
        <input
          // biome-ignore lint/a11y/noAutofocus: the question asks for exactly this
          autoFocus
          className="fo-field"
          type="email"
          aria-label={`Address of ${name}`}
          placeholder={choices.length > 0 ? "Or another address" : `The address of ${name}`}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || !valid[0]) return;
            e.preventDefault();
            onPick({ ...valid[0], name: valid[0].name ?? name });
          }}
        />
        {valid[0] && (
          <IconAction
            icon="up"
            label="Use this address"
            onClick={() => onPick({ ...valid[0]!, name: valid[0]!.name ?? name })}
          />
        )}
      </div>
      <TextAction small onClick={() => onPick(null)}>
        Leave {name} out
      </TextAction>
    </div>
  );
}
