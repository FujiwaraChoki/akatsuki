// A new letter: a fresh sheet of the page. It starts from one question. The answer becomes a letter with its
// recipients and subject as a sentence, and every part of it can be changed where it stands.
import { firstNameOf, nameOf, startLetter } from "@akatsuki/pilot";
import { useReply, useStore } from "@akatsuki/pilot/react";
import { errorMessage } from "@akatsuki/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { navigate } from "../../app/router.tsx";
import { useBodies } from "../../backend/context.tsx";
import type { LocalDraft } from "../../compose/model.ts";
import { hasContent } from "../../compose/model.ts";
import { uuidv7 } from "../../lib/ids.ts";
import { notify } from "../kit/notices.tsx";
import { entryDate } from "../kit/text.ts";
import { Button, Word } from "../kit/Word.tsx";
import { useAskContacts } from "../state/ask.ts";
import { startBlank } from "../state/blank.ts";
import { desk, discardDraft, editDraft, flushDraft, localDrafts, putBack, replies } from "../state/desk.ts";
import { useKeys } from "../state/keys.ts";
import { beginLetter, blankLetter, letter, resumeLetter, writeLetter } from "../state/letter.ts";
import { open as openThing } from "../state/line.ts";
import { useMail } from "../state/mail.tsx";
import { usePeople } from "../state/people.ts";
import { Row } from "./Message.tsx";
import { Offer } from "./Offer.tsx";
import { Recipients } from "./Recipients.tsx";
import { From, Writer, type WriterHandle, whoFor } from "./Reply.tsx";

const home = () => navigate("/home");

export function LetterScreen() {
  const l = useStore(letter);
  const item = useStore(desk).get(l?.key ?? "");
  return l && item ? <Written key={l.key} letterKey={l.key} /> : <Question />;
}

function useHow() {
  const { ai, mem, tz, accounts, identities, myEmails } = useMail();
  const loader = useBodies();
  return { ai, mem, tz, accounts, identities, myEmails, loader };
}

/** "What do you want to say, and to whom?" */
function Question() {
  const how = useHow();
  const people = usePeople();
  const lookup = useAskContacts();
  const { now, tz } = useMail();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const [kept, setKept] = useState<LocalDraft[]>([]);
  const status = how.ai.status("write");
  // Someone who writes by hand asked for an empty page instead of the question.
  const begun = useRef(false);
  useEffect(() => {
    if (!startBlank.get() || begun.current || how.accounts.length === 0) return;
    begun.current = true;
    blankLetter(how);
  });
  useEffect(() => {
    field.current?.focus({ preventScroll: true });
    void localDrafts()
      .entries()
      .then((list) =>
        setKept(
          list
            .map(([, d]) => d)
            .filter((d) => d.mode === "new" && hasContent(d))
            .sort((a, b) => b.updatedAt - a.updatedAt)
            .slice(0, 3),
        ),
      )
      .catch(() => undefined);
  }, []);
  useKeys({ "nav.back": home }, 2);
  const go = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      void beginLetter(await startLetter(text, { people, lookup }), how);
    } catch (e) {
      notify({ title: errorMessage(e), tone: "error" });
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="pa-page pa-letter">
      <h1 className="pa-letter__ask" id="pa-ask" data-answered={text ? "" : undefined}>
        What do you want to say, and to whom?
      </h1>
      <div className="pa-letter__grow" data-value={`${text}\u200b`}>
        <textarea
          ref={field}
          aria-labelledby="pa-ask"
          rows={1}
          value={text}
          placeholder="Tell Tomas dinner moves to eight"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void go();
            }
          }}
        />
      </div>
      <div className="pa-acts">
        <Button disabled={!text.trim() || busy} onClick={() => void go()}>
          Write it
        </Button>
        <Word onClick={() => blankLetter(how)}>Write it myself</Word>
        <Word onClick={home}>Back to today</Word>
      </div>
      {status !== "ready" && status !== "loading" && (
        <p className="pa-aside">
          <Offer what="Akatsuki can write it from one sentence." />
        </p>
      )}
      {kept.length > 0 && (
        <section className="pa-letter__kept">
          <p className="pa-aside">Unfinished on this device</p>
          <ul className="pa-entries">
            {kept.map((d) => (
              <li key={d.clientDraftId} className="pa-entry">
                <div className="pa-entry__line">
                  <button type="button" className="pa-entry__link" onClick={() => resumeLetter(d)}>
                    <span className="pa-entry__who">{d.to[0] ? nameOf(d.to[0]) : "Nobody yet"}</span>
                    <span className="pa-entry__what">
                      {d.subject || d.body.slice(0, 120) || "No subject"}
                    </span>
                  </button>
                  <span className="pa-entry__end">
                    <time className="pa-entry__date">{entryDate(d.updatedAt, now, tz)}</time>
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}

function Written({ letterKey: key }: { letterKey: string }) {
  const how = useHow();
  const { send, m } = useMail();
  const l = useStore(letter)!;
  const item = useStore(desk).get(key)!;
  const d = item.draft;
  const r = useReply(replies, key);
  const writer = useRef<WriterHandle>(null);
  const who = useRef<HTMLInputElement>(null);
  const page = useRef<HTMLElement>(null);
  const [copies, setCopies] = useState({ cc: d.showCc, bcc: d.showBcc });
  const by = useMemo(() => ({ key, detail: null, letter: true }), [key]);
  useEffect(() => {
    openThing.set(by);
    return () => {
      openThing.set((o) => (o === by ? null : o));
      void flushDraft(key);
    };
  }, [by, key]);
  // A letter that was asked for by hand starts with whom it goes to, one that was dictated with its words.
  const [startAt] = useState(() => (d.to.length === 0 ? "to" : r.author === "you" ? "words" : null));
  useEffect(() => {
    if (startAt === "words") writer.current?.focus();
    // The question had the focus and is gone. Tab goes on from the top of the letter, and typing goes to the line.
    if (startAt === null) page.current?.focus({ preventScroll: true });
  }, [startAt]);

  const leave = () => {
    const now = desk.get().get(key);
    const empty = !now || (!hasContent({ ...now.draft, body: replies.get(key).text }) && true);
    if (empty) discardDraft(key, async () => undefined);
    letter.set(null);
    home();
    if (!empty)
      notify({
        title: "Your letter is in Drafts.",
        action: {
          label: "Open it",
          onAction: () => {
            letter.set(l);
            navigate("/compose");
          },
        },
      });
  };
  const discard = () => {
    const back = discardDraft(key, (clientDraftId) =>
      m.discardDraft({ clientOpId: uuidv7(), clientDraftId }),
    );
    letter.set(null);
    home();
    if (back)
      notify({
        title: "The letter is gone.",
        durationMs: 10_000,
        action: {
          label: "Undo",
          onAction: () => {
            // The mailbox copy may be deleted by now: it is saved again as a new draft.
            const fresh = { ...back, clientDraftId: uuidv7(), version: 0 };
            putBack(key, fresh);
            if (!replies.restore(key)) replies.load(key, { text: back.body, author: "you" });
            letter.set(l);
            navigate("/compose");
          },
        },
      });
  };

  useKeys(
    {
      "nav.back": leave,
      "compose.send": () => writer.current?.send(),
      "compose.sendLater": () => writer.current?.sendLater(),
      "compose.attach": () => writer.current?.attach(),
      "compose.dictate": () => writer.current?.dictate(),
      "compose.snippet": () => writer.current?.snippet(),
      "compose.discard": discard,
      "compose.cc": () => setCopies((c) => ({ ...c, cc: true })),
      "compose.bcc": () => setCopies((c) => ({ ...c, bcc: true })),
    },
    2,
  );

  const names = l.unresolved.filter((u) => u.text);
  return (
    <main ref={page} tabIndex={-1} className="pa-page pa-letter">
      <h1 className="pa-hidden">New letter</h1>
      <Row
        className="pa-letter__head"
        left={
          <>
            <p>From</p>
            <p>
              <From replyKey={key} draft={d} />
            </p>
          </>
        }
      >
        <div className="pa-letter__address">
          To{" "}
          <Recipients
            label="To"
            ref={who}
            people={d.to}
            autoFocus={startAt === "to"}
            onChange={(to) => editDraft(key, { to })}
          />
          {(copies.cc || d.cc.length > 0) && (
            <>
              , copy to{" "}
              <Recipients
                label="Copy to"
                people={d.cc}
                onChange={(cc) => editDraft(key, { cc, showCc: true })}
              />
            </>
          )}
          {(copies.bcc || d.bcc.length > 0) && (
            <>
              , blind copy to{" "}
              <Recipients
                label="Blind copy to"
                people={d.bcc}
                onChange={(bcc) => editDraft(key, { bcc, showBcc: true })}
              />
            </>
          )}
          , about{" "}
          <input
            className="pa-field pa-field--subject"
            aria-label="Subject"
            placeholder={r.status === "writing" ? "" : "something"}
            value={d.subject}
            onChange={(e) => {
              letter.set({ ...l, subjectIsGuess: false });
              editDraft(key, { subject: e.target.value });
            }}
          />
          .
        </div>
        <div className="pa-letter__copies">
          {d.to.length > 0 && <Word onClick={() => who.current?.focus()}>Add someone</Word>}
          {!copies.cc && d.cc.length === 0 && (
            <Word onClick={() => setCopies((c) => ({ ...c, cc: true }))}>Add a copy</Word>
          )}
          {!copies.bcc && d.bcc.length === 0 && (
            <Word onClick={() => setCopies((c) => ({ ...c, bcc: true }))}>Add a blind copy</Word>
          )}
        </div>
        {names.map((u) => (
          <p key={u.text} className="pa-quiet" role="status">
            {u.choices.length > 0
              ? `Which ${u.text}? `
              : `I do not have an address for ${u.text}. Type it above.`}
            {u.choices.slice(0, 4).map((c, i) => (
              <span key={c.email}>
                {i > 0 && ", "}
                <Word
                  inline
                  onClick={() => {
                    letter.set({ ...l, unresolved: l.unresolved.filter((x) => x !== u) });
                    editDraft(key, (x) =>
                      u.field === "to"
                        ? { to: [...x.to, c] }
                        : u.field === "cc"
                          ? { cc: [...x.cc, c], showCc: true }
                          : { bcc: [...x.bcc, c], showBcc: true },
                    );
                  }}
                >
                  {nameOf(c)}, {c.email}
                </Word>
              </span>
            ))}
          </p>
        ))}
      </Row>
      <Writer
        ref={writer}
        replyKey={key}
        hideAddress
        to={whoFor(d, null)}
        placeholder={
          d.to[0]
            ? `Write to ${firstNameOf(d.to[0])}, or say below what it should say`
            : "Write, or say below what it should say"
        }
        onSend={(sendAt) => {
          void send(key, { row: null, ...(sendAt !== undefined && { sendAt }) });
          letter.set(null);
          home();
        }}
        onRetry={() => void replies.retry(key)}
        onAskAkatsuki={l.instruction ? () => void writeLetter(key, l.instruction, how) : null}
        actions={
          <>
            <Word onClick={leave}>Keep for later</Word>
            <Word onClick={discard}>Throw away</Word>
          </>
        }
      />
    </main>
  );
}
