// One conversation: who, what they want, their words, and what you answer. The run, mail worth reading and anything
// opened from All mail use this same stage.
import type { ThreadBrief } from "@akatsuki/ai";
import { cleanSubject, nameOf, personOf } from "@akatsuki/pilot";
import { useReply, useStore } from "@akatsuki/pilot/react";
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { MessageMeta, ThreadRow } from "../../backend/types.ts";
import { type BodyView, useBodyViews } from "../data/bodies.ts";
import { changeMode, hasDraft, useReplyLetter, useSending } from "../data/letters.ts";
import { useMailbox } from "../data/mailbox.tsx";
import type { FocusDecision } from "../data/run.ts";
import { briefs, type Deed, replies, want, wanted } from "../data/stores.ts";
import { dueSentence, sentWhen } from "../data/when.ts";
import { Avatar } from "../kit/Avatar.tsx";
import { Button, IconAction, TextAction } from "../kit/controls.tsx";
import { whenThere } from "../kit/focus.ts";
import { useKeys } from "../kit/keys.tsx";
import { Layer, Menu } from "../kit/Layer.tsx";
import { Sheet, type SheetHandle } from "../reply/Sheet.tsx";
import { SheetDock } from "../reply/SheetDock.tsx";
import { Message } from "./Message.tsx";
import { calm, leave, RISE_MS, useRise, type Way } from "./motion.ts";
import { People } from "./People.tsx";
import { useSwipe } from "./swipe.ts";
import { useVerbs } from "./useVerbs.tsx";

export interface StageProps {
  row: ThreadRow;
  /** Set for someone who needs an answer: the sheet is there from the start. */
  decision?: FocusDecision | null;
  /** The conversation was dealt with. */
  onLeave: (deed: Deed) => void;
  /** Reading only: one "Done" moves on. */
  reading?: boolean;
  /** On a phone the edge of the next conversation shows under this one. */
  stacked?: boolean;
  /** Above the conversation: the way back. */
  above?: ReactNode;
}

export function Stage({ row, decision, onLeave, reading, stacked, above }: StageProps) {
  const mb = useMailbox();
  const id = row._id;
  const detail = mb.backend.useThread(id);
  const root = useRef<HTMLElement>(null);
  const sheet = useRef<SheetHandle>(null);
  const go = useRef<HTMLDivElement>(null);
  useRise(root, id);

  const now = Date.now();
  const person = personOf(row, mb.myEmails);
  const messages = useMemo(() => detail?.messages.filter((x) => !x.isDraft) ?? [], [detail?.messages]);
  // Their newest message: the person's own last words are not what has to be read.
  const main = messages.findLast((x) => !x.isOutbound) ?? messages.at(-1);
  const others = messages.filter((x) => x !== main);
  const last = messages.at(-1);
  const answered = last && last !== main && last.isOutbound ? last : null;
  const bodies = useBodyViews(detail);
  const [images, setImages] = useState(false);
  const [earlier, setEarlier] = useState(false);
  const [short, setShort] = useState(false);
  const [people, setPeople] = useState<Element | null>(null);
  useMarkRead(row);

  // ───── the answer ─────
  const said = useStore(briefs).get(id)?.state;
  const brief = said?.status === "done" || said?.status === "running" ? said.brief : null;
  // Opened from anywhere, somebody who needs an answer has it waiting too.
  const asks = !reading && said?.status === "done" && said.brief.replies.length > 0 && !last?.isOutbound;
  const asked = useStore(wanted).has(id);
  const r = useReply(replies, id);
  const [opened, setOpened] = useState(false);
  const answering = !!decision || asked || opened || asks || (!!detail && hasDraft(detail));
  const letter = useReplyLetter(detail, answering);
  const send = useSending();
  const answer = () => {
    flushSync(() => {
      if (replies.get(id).sent) replies.load(id, { text: "", author: "you" });
      want(id);
      setOpened(true);
    });
    whenThere(
      () => sheet.current,
      (s) => s.focusText(),
    );
  };
  const forward = () => {
    if (!detail) return;
    answer();
    whenThere(
      () => sheet.current,
      () => {
        replies.writeMyself(id);
        changeMode(id, "forward", detail, mb);
      },
    );
  };
  const gone = (way: Way, deed: Deed) => {
    leave(way);
    onLeave(deed);
  };
  const verbs = useVerbs({
    row,
    detail: detail ?? null,
    onLeave: gone,
    showImages: images,
    forward,
    anchor: (what) =>
      what === "later" ? go.current : (root.current?.querySelector(".fo-who__more") ?? null),
  });
  const inbox = row.labelKeys.includes("sys:inbox");
  const showSheet = answering && !!letter && !!detail && !r.sent;
  useKeys({
    "thread.reply": !showSheet && answer,
    "thread.replyAll": () => {
      if (!detail) return;
      if (!showSheet) answer();
      whenThere(
        () => sheet.current,
        (s) => {
          changeMode(id, "reply_all", detail, mb);
          s.focusText();
        },
      );
    },
    "thread.expandAll": others.length > 0 && (() => setEarlier((e) => !e)),
  });
  const swipe = useSwipe(root, { later: () => verbs.later(), done: inbox ? verbs.done : null });

  // ───── the sentence ─────
  const headline = headlineOf(brief, said?.status === "done", decision ?? null, row, now, mb.tz);
  const ask = useGentleHeight(id, headline.text);
  const subject = cleanSubject(row.subject) || "No subject";
  const points = brief && said?.status === "done" && messages.length > 2 ? brief.points : [];

  const verbButtons = (
    <div ref={go} className="fo-verbs">
      <TextAction shortcut="thread.snooze" onClick={() => verbs.later()}>
        Later
      </TextAction>
      {inbox && !reading && (
        <TextAction shortcut="thread.archive" onClick={verbs.done}>
          Done
        </TextAction>
      )}
    </div>
  );
  const mainView: BodyView = main ? bodies.of(main._id) : { status: "loading" };

  if (detail === null)
    return (
      <article ref={root} className="fo-stage">
        {above}
        <h1 className="fo-ask fo-title">This conversation is no longer in your mailbox.</h1>
      </article>
    );
  return (
    <article
      ref={root}
      className="fo-stage"
      data-deck={stacked ? "more" : "one"}
      aria-label={`${nameOf(person)}: ${subject}`}
      {...swipe}
    >
      <div className="fo-stage__words">
        {above}
        <header className="fo-who">
          <span className="fo-who__face">{person && <Avatar name={person.name} email={person.email} />}</span>
          <button
            type="button"
            className="fo-text fo-who__name"
            aria-haspopup="dialog"
            aria-expanded={people !== null}
            onClick={(e) => setPeople(e.currentTarget)}
          >
            <span className="fo-text__label">{nameOf(person)}</span>
          </button>
          {headline.subject && <span className="fo-who__subject">{subject}</span>}
          <time className="fo-who__when" dateTime={new Date(row.lastMessageAt).toISOString()}>
            {sentWhen(main?.date ?? row.lastMessageAt, now, mb.tz)}
          </time>
          <Menu
            label="More for this conversation"
            align="end"
            entries={verbs.menu}
            trigger={(p) => (
              <IconAction className="fo-who__more" icon="more" label="More for this conversation" {...p} />
            )}
          />
        </header>

        <h1 className="fo-ask fo-title" ref={ask} tabIndex={-1}>
          <span key={headline.text} className="fo-ask__text">
            {headline.text}
            {headline.due && (
              <>
                {" "}
                <span className="fo-ask__due">{headline.due}</span>
              </>
            )}
          </span>
        </h1>

        <div className="fo-letter">
          {main ? (
            <Message
              key={main._id}
              meta={main}
              view={mainView}
              retry={bodies.retry}
              clamp={showSheet && !earlier}
              showImages={images}
              onShowImages={() => setImages(true)}
            >
              {answered && (
                <span className="fo-small fo-soft">You answered {sentWhen(answered.date, now, mb.tz)}</span>
              )}
              {others.length > 0 && (
                <TextAction
                  small
                  shortcut="thread.expandAll"
                  aria-expanded={earlier}
                  onClick={() => setEarlier((e) => !e)}
                >
                  {earlier
                    ? "Hide the others"
                    : `${others.length} ${answered ? "other" : "earlier"} ${others.length === 1 ? "message" : "messages"}`}
                </TextAction>
              )}
              {points.length > 1 && (
                <TextAction small aria-expanded={short} onClick={() => setShort((s) => !s)}>
                  In short
                </TextAction>
              )}
            </Message>
          ) : (
            <div className="fo-words" aria-busy="true">
              <p>{row.snippet}</p>
            </div>
          )}
        </div>

        {short && (
          <ul className="fo-points">
            {points.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
        {earlier && detail && (
          <Earlier
            messages={others}
            of={bodies.of}
            retry={bodies.retry}
            images={images}
            onImages={() => setImages(true)}
          />
        )}
      </div>

      {showSheet ? (
        <SheetDock>
          <Sheet
            key={id}
            ref={sheet}
            id={id}
            letter={letter}
            detail={detail}
            verbs={verbButtons}
            onSend={(at) => {
              leave("send");
              void send(id, detail, at);
              if (!decision) onLeave("answered");
            }}
            onGone={() => {
              setOpened(false);
              wanted.set((s) => new Set([...s].filter((x) => x !== id)));
            }}
          />
        </SheetDock>
      ) : answering && !r.sent ? (
        <div className="fo-sheet fo-sheet--blank" aria-hidden="true" />
      ) : (
        <div className="fo-bar">
          <TextAction ink shortcut="thread.reply" onClick={answer}>
            Reply
          </TextAction>
          {verbButtons}
          {reading && (
            <Button shortcut="thread.archive" onClick={verbs.done}>
              Done
            </Button>
          )}
        </div>
      )}

      {verbs.layers}
      <Layer open={people !== null} onClose={() => setPeople(null)} label="People" anchor={people}>
        <People row={row} detail={detail ?? null} onClose={() => setPeople(null)} />
      </Layer>
    </article>
  );
}

/** The most important sentence on screen: what this person wants, and by when. */
function headlineOf(
  brief: ThreadBrief | null,
  done: boolean,
  decision: FocusDecision | null,
  row: ThreadRow,
  now: number,
  tz: string,
): { text: string; due: string | null; subject: boolean } {
  const subject = cleanSubject(row.subject) || "No subject";
  const ask = brief?.asks[0];
  // A sentence that is still arriving would be read twice.
  if (ask && (done || brief.replies.length > 0 || brief.asks.length > 1)) {
    const due = decision?.deadline;
    return { text: ask, due: due ? dueSentence(due, now, tz) : null, subject: true };
  }
  if (done && brief?.tldr) return { text: brief.tldr, due: null, subject: true };
  return { text: subject, due: null, subject: false };
}

/** What follows the sentence slides when the sentence needs another line, instead of jumping. */
function useGentleHeight(id: string, text: string) {
  const ref = useRef<HTMLHeadingElement>(null);
  const was = useRef<{ id: string; height: number } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `text` is what changes the height
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const by = was.current?.id === id ? was.current.height - el.offsetHeight : 0;
    was.current = { id, height: el.offsetHeight };
    if (by === 0 || calm()) return;
    for (let next = el.nextElementSibling; next; next = next.nextElementSibling)
      next.animate([{ transform: `translateY(${by}px)` }, { transform: "none" }], {
        duration: RISE_MS,
        easing: "cubic-bezier(0.16, 1, 0.3, 1)",
      });
  }, [id, text]);
  return ref;
}

function Earlier({
  messages,
  of,
  retry,
  images,
  onImages,
}: {
  messages: readonly MessageMeta[];
  of: (id: MessageMeta["_id"]) => BodyView;
  retry: () => void;
  images: boolean;
  onImages: () => void;
}) {
  const { tz } = useMailbox();
  const now = Date.now();
  return (
    <ol className="fo-earlier" aria-label="The other messages, newest first">
      {[...messages].reverse().map((m) => {
        const view = of(m._id);
        return (
          <li key={m._id} className="fo-earlier__one">
            <p className="fo-earlier__who">
              <span>{m.isOutbound ? "You" : nameOf(m.from)}</span>
              <time dateTime={new Date(m.date).toISOString()}>{sentWhen(m.date, now, tz)}</time>
            </p>
            <Message meta={m} view={view} retry={retry} clamp showImages={images} onShowImages={onImages} />
          </li>
        );
      })}
    </ol>
  );
}

const READ_AFTER_MS = 1000;

/** On screen for a moment is read. Silent, and not something to undo. */
function useMarkRead(row: ThreadRow) {
  const { actions } = useMailbox();
  const unread = row.labelKeys.includes("sys:unread");
  const latest = useRef({ row, actions });
  latest.current = { row, actions };
  const id = row._id;
  useEffect(() => {
    if (!unread || !id) return;
    const t = setTimeout(
      () => latest.current.actions.perform([latest.current.row], (a) => a.markRead(), null),
      READ_AFTER_MS,
    );
    return () => clearTimeout(t);
  }, [id, unread]);
}
