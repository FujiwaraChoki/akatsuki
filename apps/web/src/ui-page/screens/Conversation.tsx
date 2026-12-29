// An open conversation, in the place of the sentence it belongs to: what was written, the answer, and what else can
// be done, in that order.
import { SYS } from "@akatsuki/mail-model";
import {
  capitalize,
  countOf,
  firstNameOf,
  listSome,
  nameOf,
  onPhrase,
  parseWhen,
  personOf,
} from "@akatsuki/pilot";
import { useReply, useStore } from "@akatsuki/pilot/react";
import { errorMessage } from "@akatsuki/ui";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { visibleText } from "../../ai/thread.ts";
import { navigate } from "../../app/router.tsx";
import { useBackend, useBodies, useSyncOrigin } from "../../backend/context.tsx";
import type { MessageMeta, ThreadDetail, ThreadId } from "../../backend/types.ts";
import { htmlToMarkdown } from "../../compose/editorMarkdown.ts";
import {
  draftFor,
  forwardBlock,
  replyQuote,
  replyRecipients,
  replyTarget,
  switchReplyMode,
} from "../../compose/model.ts";
import { isTextInput } from "../../keyboard/useShortcuts.ts";
import { uuidv7 } from "../../lib/ids.ts";
import { openOriginalTab, originalPage } from "../../mail/original.ts";
import { Item, Menu, useMenu } from "../kit/Menu.tsx";
import { notify } from "../kit/notices.tsx";
import { Sheet } from "../kit/Sheet.tsx";
import { fullStamp, stamp } from "../kit/text.ts";
import { Button, Word } from "../kit/Word.tsx";
import { useThreadBodies } from "../state/bodies.ts";
import { desk, editDraft, flushDraft, openDraft, putBack, replies } from "../state/desk.ts";
import { isLetter, openLetterThread } from "../state/drafts.ts";
import { useKeys } from "../state/keys.ts";
import { open as openThing, passOn } from "../state/line.ts";
import { useMail } from "../state/mail.tsx";
import { reviseReply, usePrepared } from "../state/prepare.tsx";
import { type UnsubscribePlan, unsubscribePlan } from "../state/unsubscribe.ts";
import { Labels } from "./Labels.tsx";
import { MessageRow, Row } from "./Message.tsx";
import { showWriter, useKeyHint, Writer, type WriterHandle, whoFor } from "./Reply.tsx";
import { When } from "./When.tsx";

export function Conversation({
  threadId,
  onDone,
  named,
}: {
  threadId: string;
  onDone: () => void;
  /** The line it opened from already says who wrote and what about. */
  named?: boolean;
}) {
  const detail = useBackend().useThread(threadId as ThreadId);
  if (detail === undefined)
    return (
      <div className="pa-conv" aria-busy="true">
        <p className="pa-quiet pa-conv__wait">Opening</p>
      </div>
    );
  if (detail === null)
    return (
      <div className="pa-conv">
        <p className="pa-quiet pa-conv__wait">
          This conversation no longer exists.{" "}
          <Word inline onClick={onDone}>
            Back to the page
          </Word>
        </p>
      </div>
    );
  if (isLetter(detail)) return <Unfinished detail={detail} />;
  return <Open detail={detail} onDone={onDone} named={!!named} />;
}

/** Only a draft is in it. It is not read, it is written on: the letter opens in place of the conversation. */
function Unfinished({ detail }: { detail: ThreadDetail }) {
  const backend = useBackend();
  const { accounts, identities, myEmails } = useMail();
  const metas = backend.useDrafts();
  const [error, setError] = useState<string | null>(null);
  const begun = useRef(false);
  useEffect(() => {
    if (begun.current || metas === undefined || accounts.length === 0) return;
    begun.current = true;
    openLetterThread(detail, { accounts, identities, myEmails, backend }, metas).then(
      () => navigate("/compose", { replace: true }),
      (e) => setError(errorMessage(e)),
    );
  }, [detail, metas, accounts, identities, myEmails, backend]);
  return (
    <div className="pa-conv" aria-busy={!error}>
      <p className="pa-quiet pa-conv__wait" role={error ? "alert" : undefined}>
        {error ? `Your letter could not be opened. ${error}` : "Opening your letter"}
      </p>
    </div>
  );
}

function Open({ detail, onDone, named }: { detail: ThreadDetail; onDone: () => void; named: boolean }) {
  const { thread } = detail;
  const id = thread._id;
  const { ai, mem, tz, now, myEmails, accounts, identities, act, snooze, remind, send, block, actions } =
    useMail();
  const backend = useBackend();
  const loader = useBodies();
  const syncOrigin = useSyncOrigin();
  const bodies = useThreadBodies(detail);
  const prepared = usePrepared(detail);
  const r = useReply(replies, id);
  const item = useStore(desk).get(id);
  const writer = useRef<WriterHandle>(null);
  const root = useRef<HTMLElement>(null);
  const hint = useKeyHint();

  const messages = useMemo(() => detail.messages.filter((x) => !x.isDraft), [detail.messages]);
  const last = messages[messages.length - 1];
  const earlier = messages.slice(0, -1);
  const mine = !!last?.isOutbound;
  const person = personOf(thread, myEmails);
  const sender = last && !last.isOutbound ? last.from : undefined;
  const pref = backend.useSenderPref(sender?.email.toLowerCase() ?? null);
  const [showImages, setShowImages] = useState(false);
  const images = showImages || !!pref?.allowRemoteImages;

  // The conversation has the focus now, unless the person is already typing somewhere.
  useEffect(() => {
    if (!isTextInput(document.activeElement)) root.current?.focus({ preventScroll: true });
  }, []);

  // Opening it is reading it.
  const read = useRef(false);
  useEffect(() => {
    if (read.current || thread.unreadCount === 0) return;
    read.current = true;
    actions.perform([thread], (a) => a.markRead(), null);
  }, [thread, actions]);

  // ───────────── the reply ─────────────

  // A person who wrote gets an answer without asking. For machines, and after one's own words, it is one press away.
  const answers = !mine && !thread.isBulk;
  const [asked, setAsked] = useState(false);
  const writes = answers || asked || r.text !== "" || !!item;
  const ctx = useMemo(() => ({ accounts, identities, myEmails }), [accounts, identities, myEmails]);
  const stale =
    !!item &&
    item.draft.mode !== "new" &&
    !!last &&
    item.draft.quoteOf !== undefined &&
    item.draft.quoteOf !== last._id;
  useEffect(() => {
    if (writes && accounts.length > 0) openDraft(id, () => answerTo(detail, ctx));
  }, [writes, accounts.length, id, detail, ctx]);
  // The quotation that goes along, once the letter is on this device.
  const target = replyTarget(detail.messages);
  const targetBody = target ? bodies.of(target._id) : null;
  const quoteBody = targetBody?.status === "ready" ? targetBody.body : null;
  const mode = item?.draft.mode;
  const quoted = item?.draft.quoted;
  useEffect(() => {
    if (!mode || !target || !quoteBody || quoted != null || item?.draft.quoteOf !== target._id) return;
    const text = visibleText(quoteBody, target);
    if (mode === "forward")
      editDraft(
        id,
        (d) => ({
          quoted: forwardBlock(target, text, tz),
          attachments: [
            ...quoteBody.attachments
              .filter((a) => !a.inline)
              .map((a) => ({
                key: uuidv7(),
                filename: a.filename,
                size: a.size,
                mimeType: a.mimeType,
                status: "ready" as const,
                fromMessageId: target._id,
                partId: a.partId,
              })),
            ...d.attachments,
          ],
        }),
        true,
      );
    else editDraft(id, { quoted: replyQuote(target, text, tz) }, true);
  }, [mode, quoted, quoteBody, target, id, tz, item?.draft.quoteOf]);
  useEffect(() => () => void flushDraft(id), [id]);

  // A draft from another device or mail program is part of this conversation too.
  const kept = detail.messages.findLast((x) => x.isDraft);
  const adopting = useRef(false);
  useEffect(() => {
    if (!kept || adopting.current || desk.get().get(id)?.draft.version) return;
    adopting.current = true;
    const clientDraftId = uuidv7();
    backend.worker.adoptDraft(clientDraftId, kept._id).then(
      (a) => {
        const body = a.draft.html ? htmlToMarkdown(a.draft.html) : a.draft.text;
        putBack(id, {
          ...draftFor(detail, "reply", ctx),
          clientDraftId,
          accountId: a.draft.accountId,
          identityEmail: a.draft.identityEmail,
          to: a.draft.to,
          cc: a.draft.cc,
          bcc: a.draft.bcc,
          showCc: a.draft.cc.length > 0,
          showBcc: a.draft.bcc.length > 0,
          subject: a.draft.subject,
          body,
          quoted: null,
          quoteOf: undefined,
          version: a.version,
        });
        replies.load(id, { text: body, author: "you" });
      },
      (e) => notify({ title: errorMessage(e), tone: "error" }),
    );
  }, [kept, id, backend.worker, detail, ctx]);

  const revise = useCallback(
    (instruction: string) => reviseReply(id, instruction, { ai, mem, detail, loader, tz }),
    [id, ai, mem, detail, loader, tz],
  );
  const reply = () => {
    flushSync(() => setAsked(true));
    if (!writes && ai.status("thread_brief") === "ready") {
      if (mine) void revise("Write a short, friendly follow-up to my last message.");
      else prepared.ask();
    }
    // The sheet has the keyboard before the next key.
    writer.current?.focus();
    showWriter(0);
  };
  const setMode = (to: "reply" | "reply_all" | "forward") => {
    setAsked(true);
    openDraft(id, () => draftFor(detail, to, ctx));
    editDraft(id, (d) => switchReplyMode(d, to, detail, ctx));
    // The answer to the sender is not a note to someone else. It waits until this is an answer again.
    if (to === "forward" && replies.get(id).author === "akatsuki") replies.writeMyself(id);
    if (to !== "forward" && mode === "forward" && !replies.get(id).text.trim()) replies.letAkatsukiWrite(id);
    if (to === "forward") requestAnimationFrame(() => writer.current?.address());
  };
  const passing = useStore(passOn);
  // biome-ignore lint/correctness/useExhaustiveDependencies: once for each time it was said
  useEffect(() => {
    if (passing?.threadId !== id || accounts.length === 0) return;
    passOn.set(null);
    setMode("forward");
    editDraft(id, { to: [...passing.to] });
    if (passing.unresolved.length > 0)
      notify({
        title: `I do not have an address for ${passing.unresolved.join(" or ")}. Type it into the letter.`,
      });
    if (!passing.note) return;
    if (ai.status("write") === "ready")
      // A note of its own: it answers nobody, so the conversation is not its context.
      void reviseReply(id, passing.note, { ai, mem, detail: null, loader, tz, to: passing.to, fresh: true });
    else replies.edit(id, passing.note);
  }, [passing, id, accounts.length]);

  useEffect(() => {
    const now = { key: id, detail, letter: false };
    openThing.set(now);
    return () => openThing.set((o) => (o === now ? null : o));
  }, [id, detail]);

  // ───────────── what else can be done ─────────────

  const later = useMenu();
  const more = useMenu();
  const [picking, setPicking] = useState<"remind" | "labels" | null>(null);
  const [asking, setAsking] = useState<"block" | "unsubscribe" | null>(null);
  const inInbox = thread.labelKeys.includes(SYS.inbox);
  const starred = thread.labelKeys.includes(SYS.starred);
  const close = (did: Parameters<typeof act>[2], build: Parameters<typeof act>[1]) => {
    if (act([thread], build, did)) onDone();
  };
  const lastBody = last ? bodies.of(last._id) : null;
  const leave = unsubscribePlan(lastBody?.status === "ready" ? lastBody.body : undefined, {
    email: sender?.email,
    listId: last?.listId,
  });
  const archive = () => close({ kind: "archived" }, (a) => a.archive());
  const does = {
    archive: () =>
      inInbox ? archive() : act([thread], (a) => a.moveToInbox(), null, { say: "Back in the inbox." }),
    star: () =>
      starred
        ? act([thread], (a) => a.unstar(), { kind: "unstarred" })
        : act([thread], (a) => a.star(), { kind: "starred" }),
    unread: () => {
      act([thread], (a) => a.markUnread(), { kind: "unread" });
      onDone();
    },
    trash: () => close({ kind: "trashed" }, (a) => a.trash()),
    spam: () => close({ kind: "spam" }, (a) => a.spam()),
    original: () => {
      if (!last || lastBody?.status !== "ready") return;
      openOriginalTab(
        originalPage({
          subject: thread.subject,
          meta: last,
          body: lastBody.body,
          date: fullStamp(last.date, tz),
          showImages: images,
          syncOrigin,
        }),
      );
    },
  };
  const [allOpen, setAllOpen] = useState(false);

  useKeys(
    {
      "nav.back": onDone,
      "thread.reply": reply,
      "thread.replyAll": () => {
        setMode("reply_all");
        reply();
      },
      "thread.forward": () => setMode("forward"),
      "thread.archive": does.archive,
      "thread.trash": does.trash,
      "thread.spam": does.spam,
      "thread.star": does.star,
      "thread.toggleRead": does.unread,
      "thread.snooze": later.show,
      "thread.remind": () => setPicking("remind"),
      "thread.label": () => setPicking("labels"),
      "thread.unsubscribe": () => leave && setAsking("unsubscribe"),
      "thread.showImages": () => setShowImages(true),
      "thread.expandAll": () => setAllOpen(true),
      "thread.openOriginal": does.original,
      "compose.send": () => writer.current?.send(),
      "compose.sendLater": () => writer.current?.sendLater(),
      "compose.attach": () => writer.current?.attach(),
      "compose.dictate": () => writer.current?.dictate(),
      "compose.snippet": () => writer.current?.snippet(),
      "compose.cc": () => writer.current?.address("cc"),
      "compose.bcc": () => writer.current?.address("bcc"),
    },
    2,
    // The arrows may have gone on to another sentence: keys mean that one then.
    () => {
      const on = document.activeElement?.closest<HTMLElement>("[data-thread]")?.dataset.thread;
      return !on || on === id;
    },
  );

  const others = target
    ? [...target.to, ...target.cc].filter(
        (a) =>
          !myEmails.has(a.email.toLowerCase()) &&
          ![...(item?.draft.to ?? []), ...(item?.draft.cc ?? []), ...(item?.draft.bcc ?? [])].some(
            (b) => b.email.toLowerCase() === a.email.toLowerCase(),
          ),
      )
    : [];

  const brief = prepared.state.status === "done" ? prepared.state.brief : null;
  const long = lastBody?.status === "ready" && (lastBody.body.text?.length ?? 0) > 1500;
  // What was sent to many people is put away more often than it is answered.
  const bulk = thread.isBulk && !mine;
  const putAway = (
    <Word full={bulk && !writes} onClick={does.archive}>
      {inInbox ? "Archive" : "Back to the inbox"}
    </Word>
  );
  const words: ReactNode = (
    <>
      <Word ref={later.anchor} aria-haspopup="menu" aria-expanded={later.open} onClick={later.toggle}>
        Later
      </Word>
      {(!bulk || writes) && putAway}
      {leave && thread.isBulk && <Word onClick={() => setAsking("unsubscribe")}>Unsubscribe</Word>}
      <Word ref={more.anchor} aria-haspopup="menu" aria-expanded={more.open} onClick={more.toggle}>
        More
      </Word>
    </>
  );

  return (
    <section
      ref={root}
      className="pa-conv"
      aria-label={`${nameOf(person)}: ${thread.subject || "no subject"}`}
      tabIndex={-1}
      data-pa-nav
    >
      <h2 className="pa-hidden">{thread.subject || "No subject"}</h2>
      {brief && long && brief.points.length > 0 && (
        <Row left={<p>In short</p>}>
          <p className="pa-conv__points">{brief.points.join(" ")}</p>
        </Row>
      )}
      <Earlier
        messages={earlier}
        bodies={bodies}
        images={images}
        onShowImages={() => setShowImages(true)}
        all={allOpen}
      />
      {last && (
        <MessageRow
          key={last._id}
          meta={last}
          body={bodies.of(last._id)}
          onRetry={bodies.retry}
          images={images}
          onShowImages={() => setShowImages(true)}
          {...(!named && { subject: thread.subject })}
          latest
          aside={
            brief && brief.deadlines.length > 0 ? (
              <Deadlines
                deadlines={brief.deadlines}
                onRemind={(at) => remind(thread, at, { always: true })}
                now={now}
                tz={tz}
              />
            ) : undefined
          }
        />
      )}
      {stale && (
        <Row>
          <p className="pa-quiet" role="status">
            {firstNameOf(last?.from)} wrote again while you were answering.{" "}
            <Word inline onClick={() => editDraft(id, { ...pick(answerTo(detail, ctx)), quoted: null })}>
              Answer the new message
            </Word>
          </p>
        </Row>
      )}
      {writes ? (
        <Writer
          ref={writer}
          replyKey={id}
          to={whoFor(item?.draft, person)}
          others={others}
          onAddOthers={() => setMode("reply_all")}
          onSend={(sendAt) => {
            void send(id, { row: thread, ...(sendAt !== undefined && { sendAt }) });
            onDone();
          }}
          onRetry={() => {
            if (!replies.retry(id)) prepared.ask();
          }}
          onAskAkatsuki={
            r.text.trim()
              ? null
              : mine
                ? () => void revise("Write a short, friendly follow-up to my last message.")
                : prepared.ask
          }
          placeholder={person ? `Write to ${firstNameOf(person)}` : "Write"}
          actions={words}
        />
      ) : (
        <Row>
          <div className="pa-acts">
            {bulk && putAway}
            <Word full={!bulk} onClick={reply}>
              {mine ? "Write a follow-up" : "Answer"}
            </Word>
            {words}
          </div>
        </Row>
      )}

      {later.open && (
        <When
          title="Bring it back when?"
          anchor={later.anchor.current}
          onClose={later.close}
          onPick={(until) => {
            snooze([thread], until);
            onDone();
          }}
        />
      )}
      {picking === "remind" && (
        <When
          title="If nobody answers, remind you when?"
          anchor={more.anchor.current}
          onClose={() => setPicking(null)}
          onPick={(at) => remind(thread, at)}
        />
      )}
      {picking === "labels" && (
        <Labels rows={[thread]} anchor={more.anchor.current} onClose={() => setPicking(null)} />
      )}
      {more.open && (
        <Menu label="More" anchor={more.anchor.current} onClose={more.close}>
          {(
            [
              item?.draft.mode === "reply_all" &&
                (item.draft.cc.length > 0 || item.draft.to.length > 1) && [
                  `Answer only ${firstNameOf(last?.from)}`,
                  null,
                  () => setMode("reply"),
                ],
              others.length > 0 && [
                "Answer everyone",
                "thread.replyAll",
                () => {
                  setMode("reply_all");
                  reply();
                },
              ],
              mode === "forward"
                ? ["Answer instead", "thread.reply", () => setMode("reply")]
                : ["Forward", "thread.forward", () => setMode("forward")],
              writes && ["Attach a file", "compose.attach", () => writer.current?.attach()],
              writes && ["Send later", "compose.sendLater", () => writer.current?.sendLater()],
              null,
              ["Remind me", "thread.remind", () => setPicking("remind")],
              [starred ? "Take the star off" : "Star", "thread.star", does.star],
              ["Labels", "thread.label", () => setPicking("labels")],
              ["Mark as unread", "thread.toggleRead", does.unread],
              ["Open the original", "thread.openOriginal", does.original],
              null,
              !!leave && ["Unsubscribe", "thread.unsubscribe", () => setAsking("unsubscribe")],
              !!sender && [`Block ${firstNameOf(sender)}`, null, () => setAsking("block")],
              ["Report spam", "thread.spam", does.spam],
              ["Move to the trash", "thread.trash", does.trash],
            ] as (null | false | undefined | [string, Parameters<typeof hint>[0] | null, () => void])[]
          ).map((x, i) =>
            x ? (
              <Item
                key={x[0]}
                hint={x[1] ? hint(x[1]) : undefined}
                onSelect={() => {
                  more.close();
                  x[2]();
                }}
              >
                {x[0]}
              </Item>
            ) : (
              // biome-ignore lint/suspicious/noArrayIndexKey: fixed places in one menu
              x === null && <div key={i} className="pa-menu__gap" aria-hidden="true" />
            ),
          )}
        </Menu>
      )}
      {asking === "unsubscribe" && leave && (
        <Unsubscribe
          plan={leave}
          name={nameOf(sender)}
          detail={detail}
          onClose={() => setAsking(null)}
          onArchive={archive}
        />
      )}
      {asking === "block" && sender && (
        <Sheet
          title={`Block ${nameOf(sender)}?`}
          onClose={() => setAsking(null)}
          foot={
            <>
              <Button
                onClick={() => {
                  setAsking(null);
                  void block([{ row: thread, sender }]).then((done) => {
                    if (done) onDone();
                  });
                }}
              >
                Block and move to the trash
              </Button>
              <Word onClick={() => setAsking(null)}>Cancel</Word>
            </>
          }
        >
          <p>
            This conversation and everything new from {sender.email} goes to the trash. You can unblock them
            in Settings.
          </p>
        </Sheet>
      )}
    </section>
  );
}

/** Everyone who got it gets the answer, when they are few enough to be one conversation. */
const EVERYONE_MAX = 6;
function answerTo(detail: ThreadDetail, ctx: Parameters<typeof draftFor>[2]) {
  const last = replyTarget(detail.messages);
  const all = last && !detail.thread.isBulk ? replyRecipients(last, "reply_all", ctx.myEmails) : null;
  const n = all ? all.to.length + all.cc.length : 0;
  return draftFor(detail, n > 1 && n <= EVERYONE_MAX ? "reply_all" : "reply", ctx);
}

/** What changes when the reply turns to a newer message: whom it answers, not what it says. */
const pick = (d: ReturnType<typeof draftFor>) => ({
  mode: d.mode,
  to: d.to,
  cc: d.cc,
  showCc: d.showCc,
  inReplyToMessageId: d.inReplyToMessageId,
  quoteOf: d.quoteOf,
});

function Deadlines({
  deadlines,
  onRemind,
  now,
  tz,
}: {
  deadlines: readonly { text: string; due: string | null }[];
  onRemind: (at: number) => void;
  now: number;
  tz: string;
}) {
  return deadlines.slice(0, 3).map((d) => {
    const at = d.due ? parseWhen(d.due, now, tz) : null;
    return (
      <p key={d.text}>
        <span className="pa-row__strong">{d.text}</span>
        <br />
        {at !== null && at > now && (
          <Word onClick={() => onRemind(at)}>Remind me {onPhrase(at, now, tz)}</Word>
        )}
      </p>
    );
  });
}

/** What was said before, folded into one line each. */
function Earlier({
  messages,
  bodies,
  images,
  onShowImages,
  all,
}: {
  messages: readonly MessageMeta[];
  bodies: ReturnType<typeof useThreadBodies>;
  images: boolean;
  onShowImages: () => void;
  all: boolean;
}) {
  const { tz, now } = useMail();
  const [list, setList] = useState(false);
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string) =>
    setShown((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  if (messages.length === 0) return null;
  if (!list && !all) {
    const names = listSome(
      [...new Set(messages.map((x) => (x.isOutbound ? "you" : firstNameOf(x.from))))],
      3,
    );
    return (
      <Row className="pa-earlier">
        <Word onClick={() => setList(true)}>
          {messages.length === 1
            ? `An earlier message from ${names}`
            : `${capitalize(countOf(messages.length, "earlier message", "earlier messages"))}, from ${names}`}
        </Word>
      </Row>
    );
  }
  return messages.map((x) =>
    all || shown.has(x._id) ? (
      <MessageRow
        key={x._id}
        meta={x}
        body={bodies.of(x._id)}
        onRetry={bodies.retry}
        images={images}
        onShowImages={onShowImages}
        latest={false}
        onFold={() => toggle(x._id)}
      />
    ) : (
      <Row key={x._id} className="pa-earlier" left={<p>{stamp(x.date, now, tz)}</p>}>
        <button
          type="button"
          className="pa-earlier__line"
          aria-expanded="false"
          onClick={() => toggle(x._id)}
        >
          <span>{x.isOutbound ? "You" : firstNameOf(x.from)}</span> {x.snippet}
        </button>
      </Row>
    ),
  );
}

function Unsubscribe({
  plan,
  name,
  detail,
  onClose,
  onArchive,
}: {
  plan: NonNullable<UnsubscribePlan>;
  name: string;
  detail: ThreadDetail;
  onClose: () => void;
  onArchive: () => void;
}) {
  const { m } = useMail();
  const go = () => {
    onClose();
    if (plan.method === "link") {
      window.open(plan.url, "_blank", "noopener,noreferrer");
      return;
    }
    m.apply({
      clientOpId: uuidv7(),
      threadIds: [detail.thread._id],
      action: { kind: "unsubscribe", method: plan.method },
    }).then(
      () =>
        notify({
          title: `Asked ${name} to stop writing.`,
          action: { label: "Archive this one", onAction: onArchive },
        }),
      (e) => notify({ title: errorMessage(e), tone: "error" }),
    );
  };
  return (
    <Sheet
      title={`Unsubscribe from ${name}?`}
      onClose={onClose}
      foot={
        <>
          <Button onClick={go}>{plan.method === "link" ? "Open their page" : "Unsubscribe"}</Button>
          <Word onClick={onClose}>Cancel</Word>
        </>
      }
    >
      <p>{plan.label}</p>
    </Sheet>
  );
}
