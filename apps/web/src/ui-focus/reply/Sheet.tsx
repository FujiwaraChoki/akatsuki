// The paper. What Akatsuki wrote, or what you write, with everything that belongs to it: who it goes to, the three
// stances, "Say what to change", files, and Send. It is the same sheet for a reply and for a new message.
import { findBlanks, firstNameOf, missingSentence, sendProblem } from "@akatsuki/pilot";
import { useReply } from "@akatsuki/pilot/react";
import {
  type DragEvent,
  type ReactNode,
  type Ref,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import type { ThreadDetail } from "../../backend/types.ts";
import { sendProblem as draftProblem, type FollowUp } from "../../compose/model.ts";
import { builtinVariables, expandVariables, htmlToText } from "../../compose/text.ts";
import { fileSize } from "../../lib/format.ts";
import type { Letter } from "../data/desk.ts";
import { adoptCopy, attach, changeMode, namesOf, throwAway, useWriter } from "../data/letters.ts";
import { desk, useMailbox } from "../data/mailbox.tsx";
import { useRun } from "../data/run.ts";
import { replies, retries } from "../data/stores.ts";
import { Button, IconAction, TextAction } from "../kit/controls.tsx";
import { thenFocus } from "../kit/focus.ts";
import { Icon } from "../kit/Icon.tsx";
import { useKeys } from "../kit/keys.tsx";
import { Menu, type MenuEntry } from "../kit/Layer.tsx";
import { Picker } from "../kit/Picker.tsx";
import { TimePicker } from "../kit/TimePicker.tsx";
import { useSwipeAcross } from "../stage/swipe.ts";
import { Editor, type EditorHandle } from "./Editor.tsx";
import { Fields } from "./Fields.tsx";
import { Format } from "./Format.tsx";
import { offerFor } from "./offer.ts";
import { Say, type SayHandle } from "./Say.tsx";
import { mergeStream } from "./settle.ts";

export interface SheetHandle {
  focusText: () => void;
  focusSay: () => void;
  focusTo: () => void;
}

export interface SheetProps {
  ref?: Ref<SheetHandle>;
  /** Thread id, or the key of a new message. */
  id: string;
  letter: Letter;
  detail: ThreadDetail | null;
  /** Everything is in order: send it. */
  onSend: (sendAt?: number) => void;
  /** Later and Done, between the sheet's own actions and Send. */
  verbs?: ReactNode;
  /** After a letter was thrown away. */
  onGone?: () => void;
}

const FOLLOW: { id: FollowUp; label: string }[] = [
  { id: "1d", label: "Tomorrow" },
  { id: "3d", label: "In three days" },
  { id: "1w", label: "In a week" },
];

export function Sheet({ ref, id, letter, detail, onSend, verbs, onGone }: SheetProps) {
  const mb = useMailbox();
  const run = useRun();
  const write = useWriter();
  const r = useReply(replies, id);
  const d = letter.draft;
  const hint = useId();

  const root = useRef<HTMLElement>(null);
  const editor = useRef<EditorHandle>(null);
  const say = useRef<SayHandle>(null);
  const file = useRef<HTMLInputElement>(null);
  const sendMenu = useRef<HTMLSpanElement>(null);
  const [fields, setFields] = useState(d.mode === "new" || d.to.length === 0);
  const showFields = fields || d.mode === "forward";
  // What a press on Send found missing. It holds for the letter as it was then: any change answers it.
  const [found, setFound] = useState<{ text: string; in: readonly unknown[] } | null>(null);
  const now = [r.text, d.to, d.cc, d.bcc, d.attachments];
  const problem = found?.in.every((x, i) => x === now[i]) ? found.text : null;
  const [later, setLater] = useState(false);
  const [templates, setTemplates] = useState(false);
  const [dropping, setDropping] = useState(false);
  const [, redraw] = useState(0);
  const fieldsRef = useRef<{ focus: (which: "to" | "cc" | "bcc") => void }>(null);

  const byHand = r.author === "you";
  const revising = r.instruction !== null;
  const streaming = r.status === "writing";
  const waiting = streaming && !r.text && !revising;
  const failed = r.status === "error";
  const lost = failed && !r.text;
  const offer = r.status === "off" || (waiting && mb.offline) ? offerFor(mb, detail ? id : null) : null;
  const canWrite = mb.ai.status("write") === "ready" && !mb.offline;
  const name = d.to.length ? firstNameOf(d.to[0]) : null;
  const blanks = byHand ? [] : findBlanks(r.text);
  const shown = revising
    ? mergeStream(r.previous ?? "", r.text === r.previous ? "" : r.text)
    : { text: r.text, old: 0 };

  const what = () => {
    if (mb.offline) return "You are offline. Your message is kept, and Send works again when you are back.";
    const words = sendProblem(r);
    // An attachment or a message passed on can speak for itself.
    const enough = d.mode === "forward" || (d.attachments.length > 0 && byHand);
    return words && !(words.startsWith("Write") && enough) ? words : draftProblem(d);
  };
  const held = what();
  const hold = (): boolean => {
    if (!held) return false;
    setFound({ text: held, in: now });
    if (blanks.length > 0 && !streaming) editor.current?.toBlank();
    else if (held.startsWith("Add at least")) {
      thenFocus(
        () => setFields(true),
        () => fieldsRef.current?.focus("to"),
      );
    } else if (held.startsWith("Write")) editor.current?.focus("end");
    return true;
  };
  const send = (at?: number) => {
    // Never send what is not on screen: the first press brings the letter into view.
    const box = root.current?.querySelector(".fo-text-box")?.getBoundingClientRect();
    const end = root.current?.querySelector(".fo-sheet__end")?.getBoundingClientRect();
    if (box && box.height > 0 && (box.top > (end?.top || window.innerHeight) - 24 || box.bottom < 48)) {
      root.current!.scrollIntoView({ block: "center", behavior: "smooth" });
      return;
    }
    if (!hold()) onSend(at);
  };

  const byMyself = () =>
    thenFocus(
      () => replies.writeMyself(id),
      () => editor.current?.focus("end"),
    );
  const change = (instruction: string) => void write(id, instruction, detail);
  const retry = () => {
    if (replies.retry(id) === null) retries.get(id)?.();
  };

  useImperativeHandle(ref, () => ({
    focusText: () => editor.current?.focus("end"),
    focusSay: () => (say.current ? say.current.focus() : editor.current?.focus("end")),
    focusTo: () => fieldsRef.current?.focus("to"),
  }));

  const toFields = (which: "to" | "cc" | "bcc") => {
    thenFocus(
      () => {
        if (which !== "to")
          desk.patch(id, which === "cc" ? { showCc: true } : { showBcc: true }, { system: true });
        setFields(true);
      },
      () => fieldsRef.current?.focus(which),
    );
  };
  useKeys({
    "compose.send": () => send(),
    "compose.sendLater": () => !hold() && setLater(true),
    "compose.attach": () => file.current?.click(),
    "compose.aiWrite":
      canWrite && (() => (byHand && r.hasAkatsuki ? replies.letAkatsukiWrite(id) : say.current?.focus())),
    "compose.dictate": canWrite && (() => say.current?.dictate()),
    "compose.cc": () => toFields("cc"),
    "compose.bcc": () => toFields("bcc"),
    "compose.snippet": () => setTemplates(true),
    "compose.discard": () => discard(),
    "thread.reply": () => {
      if (d.mode === "forward" && detail) changeMode(id, "reply", detail, mb);
      editor.current?.focus("end");
    },
    ...Object.fromEntries(
      byHand || revising ? [] : r.stances.map((_, i) => [`key:${i + 1}`, () => replies.choose(id, i)]),
    ),
  });

  const across = useSwipeAcross((by) => {
    const to = (r.chosen ?? -1) + by;
    if (!byHand && !revising && r.stances[to]) replies.choose(id, to);
  });
  const forwarding = d.mode === "forward";
  useEffect(() => {
    if (forwarding) fieldsRef.current?.focus("to");
  }, [forwarding]);
  const discard = () => {
    throwAway(id, mb, run);
    onGone?.();
  };

  const more = (): MenuEntry[] => {
    const several = detail && d.mode !== "forward";
    const all = detail?.messages.findLast((x) => !x.isDraft);
    const group = all ? new Set([...all.to, ...all.cc].map((a) => a.email.toLowerCase())).size > 1 : false;
    return [
      ...(several && group
        ? [
            {
              label: "Reply to everyone",
              shortcut: "thread.replyAll",
              checked: d.mode === "reply_all",
              onSelect: () => changeMode(id, d.mode === "reply_all" ? "reply" : "reply_all", detail, mb),
            },
          ]
        : []),
      { label: "Change who it goes to", onSelect: () => toFields("to") },
      { label: "Use a template", shortcut: "compose.snippet", onSelect: () => setTemplates(true) },
      ...(mb.prefs.readReceipts.enabled
        ? [
            {
              label: "Ask for a read receipt",
              checked: d.readReceipt,
              onSelect: () => desk.patch(id, { readReceipt: !d.readReceipt }),
            },
          ]
        : []),
      "rule",
      {
        label: detail ? "Throw this reply away" : "Throw this message away",
        shortcut: "compose.discard",
        onSelect: discard,
      },
    ];
  };
  const sendEntries = (): MenuEntry[] => [
    { label: "Send later", shortcut: "compose.sendLater", onSelect: () => !hold() && setLater(true) },
    "rule",
    { title: "Bring it back if nobody answers" },
    ...FOLLOW.map((f) => ({
      label: f.label,
      checked: d.followUp === f.id,
      onSelect: () => desk.patch(id, { followUp: d.followUp === f.id ? null : f.id }),
    })),
  ];

  const drop = (e: DragEvent) => {
    e.preventDefault();
    setDropping(false);
    attach(id, [...e.dataTransfer.files], mb);
  };
  useUnder(root);
  const others = [...d.to.slice(1), ...d.cc, ...d.bcc].length;
  const status = originOf(r.author, mb.ai.egress(detail ? "thread_brief" : "write"), !!r.text);
  const missing = blanks.length > 0 && !streaming ? missingSentence(blanks) : null;
  const sendLabel = missing
    ? missing.replace(/ before you send\.$/, "")
    : d.mode === "forward"
      ? "Forward"
      : "Send";

  return (
    <>
      <section
        ref={root}
        className="fo-sheet"
        aria-label={forwarding ? "Forward" : detail ? `Your reply to ${namesOf(d.to)}` : "New message"}
        data-dropping={dropping || undefined}
        onDragOver={(e) => {
          if (![...e.dataTransfer.types].includes("Files")) return;
          e.preventDefault();
          setDropping(true);
        }}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDropping(false)}
        onDrop={drop}
      >
        <div className="fo-sheet__head">
          {showFields ? (
            <Fields
              ref={fieldsRef}
              id={id}
              draft={d}
              onDone={detail && d.to.length > 0 && d.mode !== "forward" ? () => setFields(false) : undefined}
            />
          ) : (
            <TextAction
              small
              onClick={() => toFields("to")}
              aria-label={`To ${namesOf(d.to)}. Change who it goes to`}
            >
              To {d.to[0] ? (d.to[0].name ?? d.to[0].email) : "nobody"}
              {others > 0 &&
                ` and ${others === 1 ? namesOf([...d.to.slice(1), ...d.cc, ...d.bcc]) : `${others} others`}`}
            </TextAction>
          )}
          {(r.canUndo || r.canRedo) && (
            <span className="fo-sheet__versions">
              <IconAction
                icon="undo"
                label="Previous version"
                disabled={!r.canUndo}
                onClick={() => replies.undo(id)}
              />
              <IconAction
                icon="redo"
                label="Next version"
                disabled={!r.canRedo}
                onClick={() => replies.redo(id)}
              />
            </span>
          )}
        </div>

        <div className="fo-sheet__text" data-hand={byHand || undefined} {...across}>
          {waiting && !mb.offline && (
            <p className="fo-sheet__wait" role="status">
              Writing{name ? ` to ${name}` : ""}
            </p>
          )}
          {lost ? (
            <div className="fo-sheet__lost" role="alert">
              <p>Akatsuki could not write this {detail ? "reply" : "message"}.</p>
              <p className="fo-soft">{r.error?.message}</p>
              <p className="fo-sheet__lost-actions">
                {r.error?.retryable && (
                  <TextAction ink underline onClick={retry}>
                    Try again
                  </TextAction>
                )}
                <TextAction ink underline onClick={byMyself}>
                  Write it myself
                </TextAction>
              </p>
            </div>
          ) : (
            <Editor
              key={id}
              ref={editor}
              text={shown.text}
              old={shown.old}
              streaming={streaming}
              readOnly={revising}
              blanks={!byHand}
              label={detail && !forwarding ? `Reply to ${namesOf(d.to)}` : "Message"}
              placeholder={
                waiting && !mb.offline
                  ? ""
                  : forwarding
                    ? "Add a few words, or none"
                    : `Write ${detail ? `to ${name ?? "them"}` : "your message"}`
              }
              describedBy={hint}
              onChange={(text) => replies.edit(id, text)}
              onFiles={(files) => attach(id, files, mb)}
              onEscape={() => (editor.current?.view?.dom as HTMLElement | undefined)?.blur()}
              onSelection={() => byHand && redraw((n) => n + 1)}
            />
          )}
        </div>

        {d.attachments.length > 0 && (
          <ul className="fo-files" aria-label="Attached">
            {d.attachments.map((a) => (
              <li key={a.key} className="fo-file" data-error={a.status === "error" || undefined}>
                <span className="fo-file__name">{a.filename}</span>
                <span className="fo-small fo-faint">
                  {a.status === "uploading"
                    ? "Uploading"
                    : a.status === "error"
                      ? "Not uploaded"
                      : fileSize(a.size)}
                </span>
                <IconAction
                  icon="close"
                  label={`Remove ${a.filename}`}
                  onClick={() =>
                    desk.patch(id, (x) => ({ attachments: x.attachments.filter((y) => y.key !== a.key) }))
                  }
                />
              </li>
            ))}
          </ul>
        )}

        {forwarding && <p className="fo-sheet__note">The message goes with it, below your words.</p>}
        {failed && !lost && (
          <p className="fo-sheet__note" role="alert">
            The text could not be changed. {r.error?.message}{" "}
            <TextAction small ink underline onClick={retry}>
              Try again
            </TextAction>
          </p>
        )}
        {offer && (
          <p className="fo-sheet__note">
            <span>{offer.text}</span>
            {offer.run && (
              <TextAction small ink underline onClick={offer.run}>
                {offer.action}
              </TextAction>
            )}
          </p>
        )}

        {/* What you decide with stays in view together, however long the text or low the window is. */}
        <div className="fo-sheet__end">
          {!byHand && !lost && (r.stances.length > 1 || (waiting && !offer)) && (
            <fieldset className="fo-stances" aria-busy={waiting || undefined}>
              <legend className="fo-sr">What to answer</legend>
              {r.stances.map((s, i) => (
                <TextAction
                  // biome-ignore lint/suspicious/noArrayIndexKey: stances are positional
                  key={i}
                  className="fo-stance"
                  shortcut={`key:${i + 1}`}
                  aria-pressed={r.chosen === i}
                  disabled={revising}
                  onClick={() => replies.choose(id, i)}
                >
                  {s.label}
                </TextAction>
              ))}
            </fieldset>
          )}

          {byHand || (mb.offline && !r.text) ? (
            !lost && <Format editor={editor} />
          ) : mb.offline ? null : (
            <Say
              ref={say}
              label="Say what to change"
              placeholder={r.text ? "Say what to change" : "Say what you want to answer"}
              running={r.instruction && `${r.previous ? "Changing" : "Writing"}: ${r.instruction}`}
              onSay={change}
              onStop={() => replies.stop(id)}
              onLeave={() => (document.activeElement as HTMLElement | null)?.blur()}
            />
          )}

          <footer className="fo-sheet__foot">
            <div className="fo-sheet__own">
              {byHand
                ? r.hasAkatsuki && (
                    <TextAction className="fo-hand" onClick={() => replies.letAkatsukiWrite(id)}>
                      Let Akatsuki write it
                    </TextAction>
                  )
                : !lost &&
                  (r.text || !mb.offline) && (
                    <TextAction className="fo-hand" onClick={byMyself}>
                      Write it myself
                    </TextAction>
                  )}
              {byHand && !r.hasAkatsuki && canWrite && (
                <TextAction
                  className="fo-hand"
                  // Nothing was written yet: the instruction field is where that starts.
                  onClick={() =>
                    thenFocus(
                      () => replies.load(id, { text: r.text, author: "akatsuki" }),
                      () => say.current?.focus(),
                    )
                  }
                >
                  Let Akatsuki write it
                </TextAction>
              )}
              <IconAction
                icon="clip"
                label="Attach a file"
                shortcut="compose.attach"
                onClick={() => file.current?.click()}
              />
              <Menu
                label="More for this message"
                entries={more}
                trigger={(p) => <IconAction icon="more" label="More for this message" {...p} />}
              />
            </div>
            <div className="fo-sheet__go">
              {verbs}
              <span ref={sendMenu} className="fo-split">
                <Button
                  className="fo-send"
                  shortcut="compose.send"
                  held={held !== null && !missing}
                  aria-describedby={hint}
                  onClick={() => send()}
                >
                  {sendLabel}
                </Button>
                <Menu
                  label="More ways to send"
                  align="end"
                  entries={sendEntries}
                  trigger={(p) => (
                    <Button
                      className="fo-send__more"
                      aria-label="More ways to send"
                      held={held !== null && !missing}
                      {...p}
                    >
                      <Icon name="down" width={18} height={18} />
                    </Button>
                  )}
                />
              </span>
            </div>
          </footer>
        </div>
        <input
          ref={file}
          type="file"
          multiple
          hidden
          aria-label="Attach a file"
          onChange={(e) => {
            attach(id, [...(e.target.files ?? [])], mb);
            e.target.value = "";
          }}
        />
      </section>

      <p
        id={hint}
        className="fo-sheet__under"
        data-problem={(problem !== null && problem !== missing) || undefined}
      >
        {letter.conflict ? (
          <Conflict id={id} />
        ) : (
          <>
            {/* The button names the blank already: here it is only said aloud. */}
            {problem && problem === missing && (
              <span className="fo-sr" role="alert">
                {problem}
              </span>
            )}
            <span role={problem && problem !== missing ? "alert" : undefined}>
              {problem && problem !== missing
                ? problem
                : d.followUp
                  ? `Comes back ${followPhrase(d.followUp)} if nobody answers.`
                  : status}
            </span>
            <span className="fo-sheet__saved">{savedLine(letter)}</span>
            {letter.status === "error" && letter.touched && !mb.offline && (
              <TextAction small underline onClick={() => desk.retry(id)}>
                Save again
              </TextAction>
            )}
          </>
        )}
      </p>

      <TimePicker
        open={later}
        onClose={() => setLater(false)}
        onPick={(at) => send(at)}
        label="When to send"
        tz={mb.tz}
        anchor={sendMenu.current}
        align="end"
      />
      <Templates
        open={templates}
        onClose={() => setTemplates(false)}
        anchor={root.current?.querySelector(".fo-sheet__own") ?? null}
        onPick={(text, subject, missingVars) => {
          if (subject && !d.subject) desk.patch(id, { subject });
          editor.current?.insert(text);
          if (missingVars.length) mb.toast({ title: `Fill in ${missingVars.join(", ")}` });
        }}
        letter={letter}
      />
    </>
  );
}

/** Marks the paper while some of its text lies under the last rows. */
function useUnder(root: { current: HTMLElement | null }) {
  useEffect(() => {
    const el = root.current;
    const words = el?.querySelector(".fo-sheet__text");
    const end = el?.querySelector(".fo-sheet__end");
    if (!el || !words || !end) return;
    let frame = 0;
    const look = () => {
      frame = 0;
      const last = words.getBoundingClientRect().bottom;
      el.toggleAttribute("data-under", last > end.getBoundingClientRect().top + 4);
    };
    const soon = () => {
      frame ||= requestAnimationFrame(look);
    };
    look();
    // The paper scrolls with the page, and on a phone inside its dock.
    window.addEventListener("scroll", soon, { passive: true, capture: true });
    window.addEventListener("resize", soon);
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(soon);
    ro?.observe(el);
    ro?.observe(words);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", soon, { capture: true });
      window.removeEventListener("resize", soon);
      ro?.disconnect();
    };
  }, [root]);
}

const followPhrase = (f: FollowUp) => (f === "1d" ? "tomorrow" : f === "3d" ? "in three days" : "in a week");

/** Where the words came from: one quiet sentence, never a badge. */
function originOf(author: "akatsuki" | "you", egress: string | null, text: boolean): string | null {
  if (!text) return null;
  return author === "you" ? "Written by you." : egress && `${egress.replace(/\.$/, "")}.`;
}

function savedLine(l: Letter): string {
  if (!l.touched) return "";
  switch (l.status) {
    case "saved":
      return "Draft saved.";
    case "error":
      return "Draft kept on this device.";
    default:
      return "";
  }
}

function Conflict({ id }: { id: string }) {
  const mb = useMailbox();
  const theirs = async () => {
    try {
      await adoptCopy(id, mb);
    } catch {
      mb.toast({ title: "The other copy can’t be opened. Keep this one.", tone: "error" });
    }
  };
  return (
    <>
      <span role="alert">You changed this draft on another device too.</span>
      <TextAction small ink underline onClick={() => desk.keepMine(id)}>
        Keep this one
      </TextAction>
      <TextAction small ink underline onClick={() => void theirs()}>
        Use the other one
      </TextAction>
    </>
  );
}

function Templates({
  onPick,
  letter,
  ...rest
}: {
  open: boolean;
  onClose: () => void;
  anchor: Element | null;
  letter: Letter;
  onPick: (text: string, subject: string | undefined, missing: string[]) => void;
}) {
  const mb = useMailbox();
  const all = mb.backend.useSnippets() ?? [];
  return (
    <Picker
      {...rest}
      label="Use a template"
      placeholder="Find a template"
      options={(q) =>
        all
          .filter((s) => `${s.name} ${s.shortcut ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()))
          .map((s) => ({
            id: s._id,
            label: s.name,
            hint: s.shortcut && `;${s.shortcut}`,
            onPick: () => {
              const { text, missing } = expandVariables(
                htmlToText(s.bodyHtml),
                builtinVariables(letter.draft.to, Date.now(), mb.tz),
              );
              onPick(text, s.subject, missing);
              void mb.m.markSnippetUsed({ snippetId: s._id }).catch(() => undefined);
            },
          }))
      }
      empty={() =>
        all.length === 0 ? "You have no templates yet. Make one in Settings." : "No template has that name."
      }
    />
  );
}
