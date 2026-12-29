// The answer, already written. It starts where the page starts, in full ink: the letter it answers is the quotation.
// Everything about it is one press away and none of it is a mode: the words can be typed over, changed by saying how,
// swapped for another answer, or written by hand.
import {
  type Addr,
  findBlanks,
  firstNameOf,
  listOf,
  missingSentence,
  nameOf,
  sendProblem as wordsProblem,
} from "@akatsuki/pilot";
import { useReply, useStore } from "@akatsuki/pilot/react";
import { formatKeys, type ShortcutId } from "@akatsuki/shortcuts";
import { firstKeys, useUiConfig } from "@akatsuki/ui";
import { type ReactNode, type Ref, useEffect, useImperativeHandle, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { dictationSupported, useDictation } from "../../ai/dictation.ts";
import { navigate } from "../../app/router.tsx";
import { sendProblem as addressProblem, type LocalDraft } from "../../compose/model.ts";
import { fileSize } from "../../lib/format.ts";
import { Item, Menu, useMenu } from "../kit/Menu.tsx";
import { reducedMotion } from "../kit/motion.ts";
import { Button, Word } from "../kit/Word.tsx";
import { attachFiles, desk, editDraft, isDraft, replies, setSendAt } from "../state/desk.ts";
import { line } from "../state/line.ts";
import { useMail } from "../state/mail.tsx";
import { useSnippetsFor } from "../state/snippets.ts";
import { Editor, type EditorHandle } from "./Editor.tsx";
import { Row } from "./Message.tsx";
import { Offer } from "./Offer.tsx";
import { Recipients } from "./Recipients.tsx";
import { sendLabel, When } from "./When.tsx";

export interface WriterHandle {
  writeMyself(): void;
  focus(): void;
  send(): void;
  sendLater(): void;
  attach(): void;
  dictate(): void;
  snippet(): void;
  address(which?: "cc" | "bcc"): void;
}

export function useKeyHint(): (id: ShortcutId) => string {
  const config = useUiConfig();
  return (id) => {
    const k = firstKeys(id, config);
    return k ? formatKeys(k, config.platform) : "";
  };
}

/** Brings the answer to where it can be read, once the page has parted. */
export function showWriter(delay = 420): void {
  let tries = 0;
  const look = () => {
    const el = document.querySelector<HTMLElement>(".pa-writer");
    if (!el) {
      if (tries++ < 20) setTimeout(look, 100);
      return;
    }
    const { top } = el.getBoundingClientRect();
    if (top < 56 || top > window.innerHeight * 0.45)
      el.scrollIntoView?.({ block: "start", behavior: reducedMotion() ? "auto" : "smooth" });
  };
  setTimeout(look, delay);
}

/**
 * The other answers Akatsuki has ready, as the sentence that follows the reply: "Or say no, or offer one day." Each
 * place in it swaps with what stands above, so the focus stays where it was.
 */
function Others({ replyKey }: { replyKey: string }) {
  const r = useReply(replies, replyKey);
  const others = r.stances.flatMap((s, i) => (i === r.chosen ? [] : [{ label: s.label, i }]));
  if (r.author !== "akatsuki" || others.length === 0) return null;
  return (
    <p className="pa-others">
      {others.map(({ label, i }, slot) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the place in the sentence is what stays
        <span key={slot}>
          {slot === 0 ? "Or " : ", or "}
          <Word inline onClick={() => replies.choose(replyKey, i)}>
            {inSentence(label)}
          </Word>
        </span>
      ))}
      .
    </p>
  );
}

/** "Say no" in the middle of a sentence. Names and "I" keep their capital. */
const inSentence = (label: string): string => {
  const t = label.trim().replace(/[.!]+$/, "");
  return /^(?:I\b|\p{Lu}\p{Lu})/u.test(t) ? t : t.charAt(0).toLowerCase() + t.slice(1);
};

/** The words of a reply or a new letter, with everything that belongs to them. */
export function Writer({
  replyKey,
  to,
  others = [],
  onAddOthers,
  onSend,
  onRetry,
  onAskAkatsuki,
  actions,
  hideAddress,
  placeholder,
  ref,
}: {
  replyKey: string;
  /** Who it is for, in the margin and in the label. */
  to: string;
  /** People of the conversation who would not get this reply. */
  others?: readonly Addr[];
  onAddOthers?: () => void;
  onSend: (sendAt?: number) => void;
  /** Tries again what failed. */
  onRetry: () => void;
  /** Has Akatsuki write it when it has not by itself. */
  onAskAkatsuki: (() => void) | null;
  /** Words after "Write it myself". */
  actions?: ReactNode;
  /** The letter carries its own address line. */
  hideAddress?: boolean;
  placeholder: string;
  ref?: Ref<WriterHandle>;
}) {
  const { ai, me, tz, now } = useMail();
  const r = useReply(replies, replyKey);
  const item = useStore(desk).get(replyKey);
  const editor = useRef<EditorHandle>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const sendRef = useRef<HTMLButtonElement>(null);
  const [addressing, setAddressing] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [later, setLater] = useState(false);
  const about = useMenu();
  const snippets = useSnippetsFor(replyKey);
  const [choosing, setChoosing] = useState(false);
  const snippetWord = useRef<HTMLButtonElement>(null);
  const hint = useKeyHint();
  const dictation = useDictation(ai, (text) => editor.current?.insert(text));
  const d = item?.draft;

  const writing = r.status === "writing";
  const blanks = writing ? [] : findBlanks(r.text);
  const hold = writing
    ? null
    : (wordsProblem(r) ??
      (d ? addressProblem(d) : null) ??
      (d && !r.text.trim() && d.attachments.length === 0 ? "Write something first." : null));
  /** Nothing was written: why, and the two ways on, stand where the words would be. */
  const failed = r.status === "error" && !r.text;
  const status = ai.status("write");
  const canAsk = status === "ready";
  const byHand = r.author === "you";
  /** The empty sheet has the keyboard before the next key: what is typed may not land anywhere else. */
  const writeMyself = () => {
    flushSync(() => replies.writeMyself(replyKey));
    editor.current?.focus();
    showWriter(0);
  };
  const wantsLine = line.want;

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new text is a new chance
  useEffect(() => setRefused(null), [r.text, d?.to, d?.attachments]);

  const send = (at = item?.sendAt ?? undefined) => {
    if (writing) return;
    if (hold) {
      setRefused(hold);
      requestAnimationFrame(() =>
        sendRef.current?.scrollIntoView({ block: "nearest", behavior: reducedMotion() ? "auto" : "smooth" }),
      );
      if (!editor.current?.toBlank()) {
        if (d && d.to.length + d.cc.length + d.bcc.length === 0) setAddressing(true);
        else if (!r.text.trim()) editor.current?.focus();
      }
      return;
    }
    onSend(at);
  };
  const add = (files: Iterable<File>) => setRefused(attachFiles(replyKey, files));

  useImperativeHandle(ref, () => ({
    writeMyself,
    focus: () => editor.current?.focus("end"),
    send: () => send(),
    sendLater: () => setLater(true),
    attach: () => fileInput.current?.click(),
    dictate: () => dictation.toggle(),
    snippet: () => snippets.list.length > 0 && setChoosing(true),
    address: (which) => {
      setAddressing(true);
      if (which === "cc") editDraft(replyKey, { showCc: true });
      if (which === "bcc") editDraft(replyKey, { showBcc: true });
    },
  }));

  const state = writing
    ? r.instruction
      ? "Changing it"
      : "Writing"
    : r.author === "you"
      ? r.text.trim()
        ? "Written by you"
        : null
      : r.status === "error"
        ? null
        : blanks.length > 0
          ? "Almost ready"
          : r.text
            ? r.edited
              ? "Edited by you"
              : "Ready"
            : null;
  const saved = isDraft(replyKey) && item?.status === "error" ? "Kept on this device only" : null;
  const egress = ai.egress("write");
  const speaking = dictation.state.status === "recording";

  return (
    <div className="pa-writer">
      {addressing && !hideAddress && d && (
        <Row>
          <Address replyKey={replyKey} draft={d} onDone={() => setAddressing(false)} />
        </Row>
      )}
      <Row
        left={
          <>
            {!hideAddress && (
              <p>
                <Word
                  full
                  aria-expanded={addressing}
                  onClick={() => {
                    setAddressing(!addressing);
                    if (!addressing) showWriter(0);
                  }}
                >
                  To {to}
                </Word>
              </p>
            )}
            {!hideAddress && others.length > 0 && onAddOthers && (
              <p>
                <Word className="pa-word--wrap" onClick={onAddOthers}>
                  Add {listOf(others.slice(0, 2).map(firstNameOf))}
                  {others.length > 2 ? ` and ${others.length - 2} more` : ""}
                </Word>
              </p>
            )}
            {state && (
              <p aria-live="polite">
                {r.author === "akatsuki" ? (
                  <Word
                    ref={about.anchor}
                    aria-haspopup="dialog"
                    aria-expanded={about.open}
                    onClick={about.toggle}
                  >
                    {state}
                  </Word>
                ) : (
                  state
                )}
              </p>
            )}
            {saved && <p>{saved}</p>}
            {(r.canUndo || r.canRedo) && (
              <p className="pa-row__pair">
                {r.canUndo && <Word onClick={() => replies.undo(replyKey)}>Earlier version</Word>}
                {r.canRedo && <Word onClick={() => replies.redo(replyKey)}>Later version</Word>}
              </p>
            )}
          </>
        }
        right={
          <>
            {d?.attachments.map((a) => (
              <p key={a.key}>
                <span className="pa-file" title={a.filename}>
                  {a.filename}
                </span>
                <span className="pa-file__size" role={a.status === "error" ? "alert" : undefined}>
                  {a.status === "uploading"
                    ? "Adding"
                    : a.status === "error"
                      ? "Could not be added"
                      : fileSize(a.size)}
                </span>{" "}
                <Word
                  aria-label={`Take out ${a.filename}`}
                  onClick={() =>
                    editDraft(replyKey, (x) => ({
                      attachments: x.attachments.filter((y) => y.key !== a.key),
                    }))
                  }
                >
                  Take out
                </Word>
              </p>
            ))}
            <p className="pa-writer__extra">
              <Word onClick={() => fileInput.current?.click()}>Attach a file</Word>
            </p>
            {(byHand || speaking || dictation.state.status === "transcribing") &&
              dictationSupported() &&
              ai.status("dictation") === "ready" && (
                <p className="pa-writer__extra">
                  <Word aria-pressed={speaking} onClick={dictation.toggle}>
                    {speaking
                      ? "Stop and write it down"
                      : dictation.state.status === "transcribing"
                        ? "Writing it down"
                        : "Dictate"}
                  </Word>
                </p>
              )}
            {byHand && snippets.list.length > 0 && (
              <p className="pa-writer__extra">
                <Word ref={snippetWord} aria-haspopup="menu" onClick={() => setChoosing(true)}>
                  Snippet
                </Word>
              </p>
            )}
            {me.profile.prefs.readReceipts.enabled && d && (
              <p className="pa-writer__extra">
                <Word
                  aria-pressed={d.readReceipt}
                  onClick={() => editDraft(replyKey, (x) => ({ readReceipt: !x.readReceipt }))}
                >
                  {d.readReceipt ? "You are told when it is opened" : "Tell me when it is opened"}
                </Word>
              </p>
            )}
            {dictation.state.status === "error" && <p role="alert">{dictation.state.message}</p>}
          </>
        }
      >
        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            add(e.target.files ?? []);
            e.target.value = "";
          }}
        />
        {failed && r.error ? (
          <p className="pa-writer__failed" role="alert">
            Akatsuki could not write this. {r.error.message}{" "}
            {r.error.retryable && (
              <>
                <Word inline onClick={onRetry}>
                  Try again
                </Word>
                , or{" "}
              </>
            )}
            <Word inline onClick={writeMyself}>
              {r.error.retryable ? "write it yourself" : "Write it yourself"}
            </Word>
            .
          </p>
        ) : (
          <Editor
            ref={editor}
            text={r.text}
            writing={writing}
            waiting={r.previous}
            label={`Message to ${to}`}
            placeholder={writing ? "" : placeholder}
            onEdit={(t) => replies.edit(replyKey, t)}
            onFiles={add}
            onSnippet={snippets.byShortcut}
          />
        )}
        {r.status === "error" && r.error && r.text && (
          <p className="pa-quiet" role="alert">
            That change did not work. {r.error.message}{" "}
            <Word inline onClick={onRetry}>
              Try again
            </Word>
          </p>
        )}
        {!canAsk && status !== "loading" && r.author !== "akatsuki" && (
          <p className="pa-quiet">
            <Offer what="Akatsuki can write this for you." />
          </p>
        )}
        {!writing && !failed && <Others replyKey={replyKey} />}
        <div className="pa-writer__least" />
        <div className="pa-writer__foot">
          <p className="pa-hold" role="status">
            {blanks.length > 0 ? (
              <Word inline onClick={() => editor.current?.toBlank()}>
                {missingSentence(blanks)}
              </Word>
            ) : (
              refused
            )}
          </p>
          <div className="pa-acts">
            <Button
              ref={sendRef}
              send
              held={!!hold || writing}
              onClick={() => send()}
              title={hint("compose.send")}
            >
              {sendLabel(item?.sendAt ?? null, now, tz)}
            </Button>
            {item?.sendAt != null && <Word onClick={() => setSendAt(replyKey, null)}>Send now instead</Word>}
            {canAsk && !failed && (r.author === "akatsuki" || r.text.trim()) && (
              <Word disabled={writing && !r.instruction} onClick={() => wantsLine("revise")}>
                Say it differently
              </Word>
            )}
            {writing && r.instruction && <Word onClick={() => replies.stop(replyKey)}>Stop</Word>}
            {failed ? null : r.author === "akatsuki" ? (
              <Word onClick={writeMyself}>Write it myself</Word>
            ) : r.hasAkatsuki ? (
              <Word onClick={() => replies.letAkatsukiWrite(replyKey)}>Let Akatsuki write it</Word>
            ) : (
              onAskAkatsuki && canAsk && <Word onClick={onAskAkatsuki}>Let Akatsuki write it</Word>
            )}
            {actions}
          </div>
        </div>
      </Row>
      {later && (
        <When
          title="Send it when?"
          anchor={sendRef.current}
          onClose={() => setLater(false)}
          onPick={(at) => {
            setSendAt(replyKey, at);
            requestAnimationFrame(() => sendRef.current?.focus());
          }}
        />
      )}
      {choosing && (
        <Menu label="Snippets" anchor={snippetWord.current} onClose={() => setChoosing(false)}>
          <p className="pa-menu__title">Snippets</p>
          {snippets.list.map((x) => (
            <Item
              key={x._id}
              hint={x.shortcut && `;${x.shortcut}`}
              onSelect={() => {
                setChoosing(false);
                editor.current?.insert(snippets.take(x));
              }}
            >
              {x.name}
            </Item>
          ))}
        </Menu>
      )}
      {about.open && (
        <Menu role="dialog" label="How this was written" anchor={about.anchor.current} onClose={about.close}>
          <p className="pa-menu__text">
            Written from this conversation and from how you write.
            {egress ? ` ${egress.replace(/\.?$/, ".")}` : ""} Nothing leaves until you press Send.
          </p>
          <Item
            onSelect={() => {
              about.close();
              navigate("/settings/ai");
            }}
          >
            Settings for writing
          </Item>
        </Menu>
      )}
    </div>
  );
}

/** Who gets it and from which address, as a sentence of which every part can be changed. */
export function Address({
  replyKey,
  draft,
  onDone,
}: {
  replyKey: string;
  draft: LocalDraft;
  onDone?: () => void;
}) {
  const who = useRef<HTMLInputElement>(null);
  return (
    <div className="pa-address">
      To{" "}
      <Recipients
        label="To"
        ref={who}
        people={draft.to}
        autoFocus
        onChange={(to) => editDraft(replyKey, { to })}
      />
      {draft.showCc && (
        <>
          , copy to{" "}
          <Recipients
            label="Copy to"
            people={draft.cc}
            autoFocus={draft.cc.length === 0}
            onChange={(cc) => editDraft(replyKey, { cc })}
          />
        </>
      )}
      {draft.showBcc && (
        <>
          , blind copy to{" "}
          <Recipients
            label="Blind copy to"
            people={draft.bcc}
            autoFocus={draft.bcc.length === 0}
            onChange={(bcc) => editDraft(replyKey, { bcc })}
          />
        </>
      )}
      , from <From replyKey={replyKey} draft={draft} />, about{" "}
      <input
        className="pa-field pa-field--subject"
        aria-label="Subject"
        placeholder="no subject"
        value={draft.subject}
        onChange={(e) => editDraft(replyKey, { subject: e.target.value })}
      />
      .
      <span className="pa-address__more">
        {draft.to.length > 0 && <Word onClick={() => who.current?.focus()}>Add someone</Word>}
        {!draft.showCc && <Word onClick={() => editDraft(replyKey, { showCc: true })}>Add a copy</Word>}
        {!draft.showBcc && (
          <Word onClick={() => editDraft(replyKey, { showBcc: true })}>Add a blind copy</Word>
        )}
        {onDone && <Word onClick={onDone}>Done</Word>}
      </span>
    </div>
  );
}

/** An address that breaks after the @, not in the middle of a name. */
const mail = (email: string): ReactNode => {
  const at = email.indexOf("@") + 1;
  return (
    <>
      {email.slice(0, at)}
      <wbr />
      {email.slice(at)}
    </>
  );
};

export function From({ replyKey, draft }: { replyKey: string; draft: LocalDraft }) {
  const { accounts, identities } = useMail();
  const menu = useMenu();
  // A reply goes out from the mailbox the conversation is in.
  const boxes = draft.mode === "new" ? accounts : accounts.filter((a) => a._id === draft.accountId);
  const choices = boxes.flatMap((a) => {
    const own = identities.filter((i) => i.accountId === a._id);
    return own.length > 0
      ? own.map((i) => ({ accountId: a._id, email: i.email }))
      : [{ accountId: a._id, email: a.email }];
  });
  if (choices.length < 2) return <span>{mail(draft.identityEmail ?? "")}</span>;
  return (
    <>
      <Word inline ref={menu.anchor} aria-haspopup="menu" aria-expanded={menu.open} onClick={menu.toggle}>
        {draft.identityEmail ? mail(draft.identityEmail) : "choose an address"}
      </Word>
      {menu.open && (
        <Menu label="Send from" anchor={menu.anchor.current} onClose={menu.close}>
          <p className="pa-menu__title">Send from</p>
          {choices.map((c) => (
            <Item
              key={c.email}
              hint={c.email === draft.identityEmail ? "Now" : undefined}
              onSelect={() => {
                menu.close();
                editDraft(replyKey, { accountId: c.accountId, identityEmail: c.email });
              }}
            >
              {c.email}
            </Item>
          ))}
        </Menu>
      )}
    </>
  );
}

export const whoFor = (draft: LocalDraft | undefined, fallback: Addr | null): string => {
  const all = draft ? [...draft.to, ...draft.cc, ...draft.bcc] : fallback ? [fallback] : [];
  if (all.length === 0) return "nobody yet";
  if (all.length === 1) return firstNameOf(all[0]!) || nameOf(all[0]!);
  return listOf([...all.slice(0, 2).map(firstNameOf), ...(all.length > 2 ? [`${all.length - 2} more`] : [])]);
};
