// The page: today in plain prose, then the days before it. Every person is one sentence and the sentence is the
// control. Opening one parts the paragraph; dealing with it rewrites the sentence where it stood, in the past tense.
import {
  findBlanks,
  type PageSegment,
  type PageSentence,
  pageDate,
  personFor,
  plainSentence,
  sentenceText,
} from "@akatsuki/pilot";
import { useReply, useStore } from "@akatsuki/pilot/react";
import { type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { navigate } from "../../app/router.tsx";
import { useBackend } from "../../backend/context.tsx";
import type { ThreadId, ThreadRow } from "../../backend/types.ts";
import { cx } from "../kit/cx.ts";
import { reducedMotion, useNarrow, usePhone } from "../kit/motion.ts";
import { clock, stamp, typeset } from "../kit/text.ts";
import { Unfold } from "../kit/Unfold.tsx";
import { Button, Word } from "../kit/Word.tsx";
import type { DayEvent, TodaySentence } from "../state/day.ts";
import { desk, isDraft, replies } from "../state/desk.ts";
import { useKeys } from "../state/keys.ts";
import { useMail } from "../state/mail.tsx";
import { Ahead } from "../state/prepare.tsx";
import type { Today } from "../state/today.ts";
import { Conditions } from "./Conditions.tsx";
import { Conversation } from "./Conversation.tsx";
import { Entries } from "./Entries.tsx";
import { PhoneSheet } from "./PhoneSheet.tsx";
import {
  useFocusBack,
  useFoldOutside,
  useKeepFocus,
  useKeepInView,
  useListInView,
  useNearEnd,
  useStillPointer,
  useStops,
} from "./useStops.ts";
import { useSwipe } from "./useSwipe.ts";
import { When } from "./When.tsx";

export const openThread = (id: string): void => navigate(`/home/t/${encodeURIComponent(id)}`);
export const foldAll = (): void => navigate("/home");

export function Page({ today, threadId }: { today: Today; threadId: string | null }) {
  const { now, tz } = useMail();
  const date = pageDate(now, tz);
  const phone = usePhone();
  const page = useRef<HTMLElement>(null);
  /** What is unfolded on the page: a thread, or the list behind a few words. */
  const [list, setList] = useState<string | null>(null);
  const known = useMemo(() => {
    const ids = new Set<string>();
    for (const p of today.paragraphs) for (const s of p.sentences) for (const id of s.threadIds) ids.add(id);
    for (const d of today.days)
      for (const s of d.paragraph.sentences) for (const id of s.threadIds) ids.add(id);
    return ids;
  }, [today.paragraphs, today.days]);
  // A link to a conversation that is not on the page any more: it gets a sentence of its own on top.
  const [loose, setLoose] = useState<string | null>(null);
  useEffect(() => {
    if (threadId && today.status === "ready" && !today.writing && !known.has(threadId)) setLoose(threadId);
    if (!threadId) setLoose(null);
  }, [threadId, today.status, today.writing, known]);

  const open = phone ? null : threadId;
  useKeepInView(page, open);
  useListInView(page, list);
  useFoldOutside(open !== null, foldAll);
  useStillPointer(page, [threadId, list, today.paragraphs]);

  const toggle = useCallback((id: string) => (threadId === id ? foldAll() : openThread(id)), [threadId]);
  const parts: Parts = {
    today,
    open,
    toggle,
    list,
    setList: (id) => {
      if (threadId) foldAll();
      setList((x) => (x === id ? null : id));
    },
  };

  // ───────────── moving with the keyboard ─────────────

  const { move, current } = useStops(page);
  const { act, snooze } = useMail();
  const chosen = () => {
    const id = current();
    return id ? (today.rows.get(id) ?? null) : null;
  };
  const [later, setLater] = useState<{ row: ThreadRow; at: HTMLElement } | null>(null);
  useKeys(
    {
      "nav.next": () => move(1),
      "nav.prev": () => move(-1),
      "nav.back": () => {
        if (threadId) foldAll();
        else if (list) setList(null);
        else (document.activeElement as HTMLElement | null)?.blur();
      },
      "thread.archive": () => {
        const row = chosen();
        if (row) act([row], (a) => a.archive(), { kind: "archived" });
      },
      "thread.trash": () => {
        const row = chosen();
        if (row) act([row], (a) => a.trash(), { kind: "trashed" });
      },
      "thread.star": () => {
        const row = chosen();
        if (row) act([row], (a) => a.star(), { kind: "starred" });
      },
      "thread.snooze": () => {
        const row = chosen();
        if (row) setLater({ row, at: document.activeElement as HTMLElement });
      },
      "thread.reply": () => {
        const row = chosen();
        if (row) openThread(row._id);
      },
    },
    1,
  );

  useFocusBack(page, threadId, phone);
  useKeepFocus(page);

  return (
    <main
      ref={page}
      className="pa-page"
      data-open={open || undefined}
      data-list={list || undefined}
      data-free={(today.status === "ready" && today.run.decisions.length === 0) || undefined}
    >
      <header className="pa-date pa-dims">
        <h1>
          <span className="pa-date__day">{date.weekday}</span>{" "}
          <span className="pa-date__rest">{date.date}</span>
        </h1>
      </header>
      <Conditions />
      {today.status === "loading" ? (
        <p className="pa-p pa-p--wait" aria-busy="true">
          Reading your mail.
        </p>
      ) : (
        <>
          {loose && <Loose key={loose} id={loose} parts={parts} />}
          <Prose parts={parts} />
          {today.noMail && <p className="pa-p pa-dims pa-ink--faint">No mail has arrived yet.</p>}
          <Days parts={parts} />
        </>
      )}
      {today.ahead.map((id) => (
        <Ahead key={id} threadId={id} />
      ))}
      {later && (
        <When
          title="Bring it back when?"
          anchor={later.at}
          onClose={() => setLater(null)}
          onPick={(until) => snooze([later.row], until)}
        />
      )}
      {phone && <PhoneSheet threadId={threadId} onClose={foldAll} />}
    </main>
  );
}

interface Parts {
  today: Today;
  open: string | null;
  toggle: (threadId: string) => void;
  list: string | null;
  setList: (id: string) => void;
}

function Unfolded({ id, open, named }: { id: string; open: string | null; named?: boolean }) {
  return (
    <Unfold open={open === id}>
      <Conversation threadId={id} onDone={foldAll} named={named} />
    </Unfold>
  );
}

// ───────────── today ─────────────

function Prose({ parts }: { parts: Parts }) {
  const { today } = parts;
  const root = useRef<HTMLDivElement>(null);
  // What is open does not wait for its turn.
  const shown = (s: TodaySentence) =>
    !today.shown || today.shown.has(s.id) || (parts.open !== null && s.threadIds.includes(parts.open));
  useMarginNotes(root, [today.paragraphs, today.shown, parts.open, parts.list]);
  return (
    <div ref={root} className="pa-today" aria-busy={today.writing || undefined}>
      {today.paragraphs.map((p) => {
        const sentences = p.sentences.filter(shown);
        if (sentences.length === 0) return null;
        return (
          <section key={p.kind} className={`pa-p pa-p--${p.kind}`}>
            {sentences.map((s) => (
              <Sentence key={s.did ? `${s.id}:${s.did.id}` : s.id} s={s} parts={parts} />
            ))}
          </section>
        );
      })}
      {today.failed && (
        <p className="pa-aside pa-dims">Akatsuki could not write today, so these are the plain facts.</p>
      )}
    </div>
  );
}

function Sentence({ s, parts }: { s: TodaySentence; parts: Parts }) {
  const { today, open, toggle, list, setList } = parts;
  const id = s.threadIds.length === 1 ? s.threadIds[0]! : null;
  const swipe = useSwipe(s.role === "person" && id !== null);
  const row = id ? today.rows.get(id) : undefined;
  const isOpen = id !== null && open === id;

  if (s.role === "lead")
    return <span className={cx("pa-s pa-dims", `pa-ink--${s.ink}`)}>{typeset(sentenceText(s))} </span>;

  if (id)
    return (
      <>
        <a
          className={cx("pa-s pa-dims", `pa-ink--${s.ink}`)}
          href={`/home/t/${encodeURIComponent(id)}`}
          data-sentence={s.id}
          data-thread={id}
          data-pa-nav
          data-pa-stop
          data-open={isOpen || undefined}
          aria-expanded={isOpen}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
            e.preventDefault();
            if (swipe.swallow()) return;
            toggle(id);
          }}
          {...swipe.on}
        >
          {today.judged || s.did || s.ink !== "full"
            ? typeset(sentenceText(s))
            : // Nobody has said what matters: the names stand out, not the whole page.
              s.segments.map((x, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one sentence, in order
                <span key={i} className={x.threadIds.length > 0 ? undefined : "pa-s__rest"}>
                  {typeset(x.text)}
                </span>
              ))}
        </a>{" "}
        {s.did ? <Did e={s.did} for={s.id} /> : <Standing id={id} for={s.id} ink={s.ink} row={row} />}
        {swipe.open && row && <Swiped row={row} onClose={swipe.close} />}
        <Unfolded id={id} open={open} />
      </>
    );

  // A few words that stand for many conversations: "six newsletters".
  const groups = s.segments.filter((x) => x.threadIds.length > 0);
  return (
    <>
      <span className={cx("pa-s pa-dims", `pa-ink--${s.ink}`)} data-sentence={s.id}>
        {s.segments.map((x, i) => (
          <Segment
            // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one sentence, in order
            key={`${i}:${x.threadIds.length}`}
            x={x}
            whole={s.segments.length === 1}
            on={list === listId(s, x)}
            onPress={() => setList(listId(s, x))}
          />
        ))}
      </span>{" "}
      {s.did && <Did e={s.did} for={s.id} />}
      {groups.map((x) => (
        <Behind key={x.threadIds[0]} x={x} id={listId(s, x)} parts={parts} done={!!s.did} />
      ))}
    </>
  );
}

const listId = (s: PageSentence, x: PageSegment) => `${s.id}/${x.threadIds[0]}`;

function Segment({
  x,
  whole,
  on,
  onPress,
}: {
  x: PageSegment;
  whole: boolean;
  on: boolean;
  onPress: () => void;
}) {
  if (x.threadIds.length === 0) return typeset(x.text);
  // A few words are underlined; a whole sentence is pressed like any other sentence.
  const long = whole || x.text.length > 32;
  return (
    <Word
      inline
      className={cx("pa-s__group", long && "pa-s__group--long")}
      data-pa-nav
      data-pa-stop
      data-on={on || undefined}
      data-behind={x.threadIds.join(" ")}
      aria-expanded={on}
      onClick={onPress}
    >
      {typeset(x.text)}
    </Word>
  );
}

/** The conversations behind a few words, and the one thing to do with all of them. */
function Behind({ x, id, parts, done }: { x: PageSegment; id: string; parts: Parts; done: boolean }) {
  const { today, open, list } = parts;
  const { act } = useMail();
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
  const rows = x.threadIds.flatMap((t) => today.rows.get(t) ?? []);
  const going = rows.filter((r) => !kept.has(r._id));
  const inside = open !== null && x.threadIds.includes(open);
  const setList = parts.setList;
  // A link straight to a conversation in here opens the list around it.
  const isOpen = list === id || inside;
  if (rows.length === 0) return null;
  return (
    <Unfold open={isOpen}>
      <div className="pa-behind">
        <Entries
          label={x.text}
          rows={rows}
          open={open}
          onOpen={parts.toggle}
          unfolded={(t) => <Unfolded id={t} open={open} named />}
          {...(!done && {
            kept,
            onKeep: (t: string) =>
              setKept((k) => {
                const next = new Set(k);
                if (!next.delete(t)) next.add(t);
                return next;
              }),
          })}
        />
        {!done && (
          <div className="pa-acts pa-dims">
            <Button
              disabled={going.length === 0}
              onClick={() => {
                flushSync(() => {
                  setList(id);
                  act(going, (a) => a.archive(), { kind: "archived" });
                });
                // The list is gone: the keyboard stands on the sentence that says so.
                document
                  .querySelector<HTMLElement>(`[data-behind~="${CSS.escape(going[0]!._id)}"]`)
                  ?.focus({ preventScroll: true });
              }}
            >
              Archive {going.length}
            </Button>
            <Word
              onClick={() => {
                act(going, (a) => a.markRead(), { kind: "read" });
              }}
            >
              Mark as read
            </Word>
            <Word onClick={() => setList(id)}>Fold</Word>
          </div>
        )}
      </div>
    </Unfold>
  );
}

// ───────────── the margins ─────────────

/** What waits behind a sentence, in the margin beside it. */
function Standing({
  id,
  for: sentence,
  ink,
  row,
}: {
  id: string;
  for: string;
  ink: string;
  row: ThreadRow | undefined;
}) {
  const r = useReply(replies, id);
  const { now, tz } = useMail();
  useStore(desk);
  const came = row ? stamp(row.lastMessageAt, now, tz) : null;
  const words =
    ink === "full"
      ? r.author === "you" && r.text.trim()
        ? "Your draft"
        : r.status === "writing"
          ? "Writing"
          : r.text
            ? findBlanks(r.text).length > 0
              ? "Reply almost ready"
              : isDraft(id)
                ? "Your changes"
                : "Reply ready"
            : came
      : came;
  if (!words) return null;
  return (
    <span
      className="pa-margin pa-margin--state pa-dims"
      data-note-for={sentence}
      data-spare={words !== "Your draft" || undefined}
    >
      {words}
    </span>
  );
}

/** Undo stands beside the sentence that says what was done. */
function Did({ e, for: sentence }: { e: DayEvent; for: string }) {
  const { undoEvent, tz } = useMail();
  // Something was just done from the command line: the page turns to where it is written now.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, when the sentence appears
  useEffect(() => {
    if (Date.now() - e.at > 3000) return;
    const s = document.querySelector<HTMLElement>(`.pa-page [data-sentence="${CSS.escape(sentence)}"]`);
    const top = s?.getClientRects()[0]?.top;
    if (top === undefined || (top > 72 && top < window.innerHeight - 200)) return;
    window.scrollBy?.({
      top: top - window.innerHeight * 0.45,
      behavior: reducedMotion() ? "auto" : "smooth",
    });
  }, []);
  return (
    <span className="pa-margin pa-dims" data-note-for={sentence}>
      {e.state === "sending" ? "Sending " : ""}
      {e.undo ? (
        <Word className="pa-margin__undo" onClick={() => void undoEvent(e)}>
          Undo
        </Word>
      ) : (
        clock(e.at, tz)
      )}
    </span>
  );
}

/**
 * Puts margin notes on the line their sentence begins on. Two sentences can begin on one line; the second note then
 * takes the next line of its sentence, or stands right under the first when there is none.
 */
function useMarginNotes(root: RefObject<HTMLElement | null>, deps: readonly unknown[]) {
  const narrow = useNarrow();
  const place = useCallback(() => {
    const el = root.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top;
    let free = Number.NEGATIVE_INFINITY;
    for (const note of el.querySelectorAll<HTMLElement>("[data-note-for]")) {
      if (narrow) {
        note.style.removeProperty("top");
        continue;
      }
      const s = el.querySelector(`[data-sentence="${CSS.escape(note.dataset.noteFor ?? "")}"]`);
      if (!s) continue;
      const lines = [...s.getClientRects()].map((r) => Math.round(r.top - top + r.height / 2));
      if (lines.length === 0) continue;
      const y = lines.find((l) => l >= free) ?? free;
      note.style.top = `${y}px`;
      free = y + 22;
    }
  }, [root, narrow]);
  useLayoutEffect(place, [place, ...deps]);
  useEffect(() => {
    const el = root.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(place);
    ro.observe(el);
    void document.fonts?.ready.then(place);
    return () => ro.disconnect();
  }, [root, place]);
}

/** Later and Archive under a sentence that was swiped to the left. */
function Swiped({ row, onClose }: { row: ThreadRow; onClose: () => void }) {
  const { act, snooze } = useMail();
  const later = useRef<HTMLButtonElement>(null);
  const [when, setWhen] = useState(false);
  return (
    <span className="pa-swiped">
      <Word full ref={later} onClick={() => setWhen(true)}>
        Later
      </Word>
      <Word
        full
        onClick={() => {
          onClose();
          act([row], (a) => a.archive(), { kind: "archived" });
        }}
      >
        Archive
      </Word>
      <Word onClick={onClose}>Leave it</Word>
      {when && (
        <When
          title="Bring it back when?"
          anchor={later.current}
          onClose={() => setWhen(false)}
          onPick={(until) => {
            onClose();
            snooze([row], until);
          }}
        />
      )}
    </span>
  );
}

// ───────────── what is not on the page, and the days before ─────────────

function Loose({ id, parts }: { id: string; parts: Parts }) {
  const { myEmails } = useMail();
  const row = useBackend().useThreadRows(useMemo(() => [id as ThreadId], [id]))?.[0];
  return (
    <section className="pa-p pa-p--loose">
      {row && (
        <a
          className="pa-s pa-ink--full"
          href={`/home/t/${encodeURIComponent(id)}`}
          data-sentence={`loose:${id}`}
          data-thread={id}
          data-pa-nav
          data-pa-stop
          data-open={parts.open === id || undefined}
          aria-expanded={parts.open === id}
          onClick={(e) => {
            e.preventDefault();
            parts.toggle(id);
          }}
        >
          {typeset(plainSentence(row, personFor(row, myEmails)))}
        </a>
      )}
      <Unfolded id={id} open={parts.open} />
    </section>
  );
}

function Days({ parts }: { parts: Parts }) {
  const { today } = parts;
  const end = useNearEnd(today.moreDays, today.loadMoreDays);
  if (today.writing) return null;
  return (
    <div className="pa-days">
      {today.days.map((d) => (
        <section key={d.id} className="pa-pastday" aria-labelledby={`day-${d.id}`}>
          <h2 id={`day-${d.id}`} className="pa-pastday__title pa-dims">
            {d.title}
          </h2>
          <div className="pa-p pa-p--past">
            {d.paragraph.sentences.map((s) => (
              <PastSentence key={s.id} s={{ ...s, id: `${d.id}/${s.id}` }} parts={parts} />
            ))}
          </div>
        </section>
      ))}
      <div ref={end} />
    </div>
  );
}

function PastSentence({ s, parts }: { s: PageSentence; parts: Parts }) {
  return <Sentence s={{ ...s, role: s.threadIds.length === 1 ? "person" : "group" }} parts={{ ...parts }} />;
}
