// Writing and sending. The reply store writes (packages/pilot), the desk keeps, compose/sendFlow sends with its undo
// window. These hooks tie the three to the mailbox and the run.

import { markdownToHtml } from "@akatsuki/mail-model";
import { firstNameOf, listSome, onPhrase, subjectFor } from "@akatsuki/pilot";
import { errorMessage } from "@akatsuki/ui";
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { correspondentsFor, otherAddresses } from "../../ai/memory.ts";
import { loadAi } from "../../ai/module.ts";
import { ensureBodies, threadForAi, visibleText } from "../../ai/thread.ts";
import { navigate } from "../../app/router.tsx";
import type { DraftMeta, MessageMeta, ThreadDetail, ThreadId, ThreadRow } from "../../backend/types.ts";
import { htmlToMarkdown } from "../../compose/editorMarkdown.ts";
import {
  attachmentBytes,
  type ComposeAttachment,
  draftFor,
  forwardBlock,
  type LocalDraft,
  MAX_ATTACHMENT_BYTES,
  newDraft,
  replyQuote,
  replyRecipients,
  replyTarget,
  switchReplyMode,
} from "../../compose/model.ts";
import { type SendDeps, sendDraft, undoSend } from "../../compose/sendFlow.ts";
import { composer } from "../../compose/store.ts";
import type { Addr } from "../../compose/text.ts";
import { deviceId, uuidv7 } from "../../lib/ids.ts";
import { leave } from "../stage/motion.ts";
import { type DeskDraft, keyOf, type Letter } from "./desk.ts";
import { desk, draftStore, type Mailbox, useMailbox } from "./mailbox.tsx";
import { knownPeople, peopleOf } from "./prepare.tsx";
import { type RunView, useRun } from "./run.ts";
import { replies } from "./stores.ts";

export function useLetter(key: string | null): Letter | null {
  const get = useCallback(() => (key ? desk.get(key) : null), [key]);
  return useSyncExternalStore(desk.subscribe, get, get);
}

const context = (mb: Mailbox) => ({
  accounts: mb.accounts,
  identities: mb.identities,
  myEmails: mb.myEmails,
});

/** Everyone who wrote or was addressed gets the answer, unless there is only one of them. */
function replyDraft(detail: ThreadDetail, mb: Mailbox): DeskDraft {
  const m = replyTarget(detail.messages);
  const all = m ? replyRecipients(m, "reply_all", mb.myEmails) : null;
  return draftFor(detail, all?.cc.length ? "reply_all" : "reply", context(mb));
}

/** The provider's copy of a draft (written on another device), opened for editing here. */
async function adopt(base: DeskDraft, messageId: MessageMeta["_id"], mb: Mailbox): Promise<DeskDraft> {
  const r = await mb.backend.worker.adoptDraft(base.clientDraftId, messageId);
  return {
    ...base,
    accountId: r.draft.accountId,
    identityEmail: r.draft.identityEmail,
    to: r.draft.to,
    cc: r.draft.cc,
    bcc: r.draft.bcc,
    showCc: r.draft.cc.length > 0,
    showBcc: r.draft.bcc.length > 0,
    subject: r.draft.subject,
    body: r.draft.html ? htmlToMarkdown(r.draft.html) : r.draft.text,
    // An adopted draft carries its quote in the text.
    quoted: null,
    quoteOf: undefined,
    ...(r.draft.inReplyToMessageId && { inReplyToMessageId: r.draft.inReplyToMessageId }),
    version: r.version,
    author: "you",
    ownSubject: true,
  };
}

const adopting = new Set<string>();

/** Whether a conversation has a draft already: from this device, or from another one. */
export function hasDraft(detail: ThreadDetail): boolean {
  const key = detail.thread._id;
  return !!desk.get(key)?.touched || keptFor(detail) || detail.messages.some((x) => x.isDraft);
}

/** A kept draft counts until an answer newer than it has been sent. */
function keptFor(detail: ThreadDetail): boolean {
  const kept = desk.kept(detail.thread._id);
  const sent = detail.messages.findLast((x) => x.isOutbound && !x.isDraft);
  return !!kept && (!sent || sent.date < kept.updatedAt);
}

/** The letter that answers a conversation; put on the desk the first time it is asked for. */
export function useReplyLetter(detail: ThreadDetail | null | undefined, open: boolean): Letter | null {
  const mb = useMailbox();
  const key = detail?.thread._id ?? null;
  const letter = useLetter(key);
  const latest = useRef(mb);
  latest.current = mb;
  const missing = open && !letter && detail && !replies.get(detail.thread._id).sent;
  useEffect(() => {
    if (!missing || !detail || !key) return;
    const at = latest.current;
    const elsewhere = detail.messages.findLast((x) => x.isDraft);
    if (elsewhere && !keptFor(detail)) {
      if (adopting.has(key)) return;
      adopting.add(key);
      const base: DeskDraft = { ...replyDraft(detail, at), clientDraftId: uuidv7() };
      adopt(base, elsewhere._id, at)
        .then((d) => {
          desk.place(key, d, true);
          replies.load(key, { text: d.body, author: "you" });
        })
        .catch((e) => {
          at.toast({
            title: `The draft in this conversation can’t be opened. ${errorMessage(e)}`,
            tone: "error",
          });
          desk.open(key, () => base);
        })
        .finally(() => adopting.delete(key));
      return;
    }
    desk.open(key, () => replyDraft(detail, at));
  }, [missing, detail, key]);
  return letter;
}

/** Opens a new message, or the one still being written. Returns its key. */
export function openLetter(mb: Mailbox, over: Parameters<typeof newDraft>[1] = {}): string {
  const draft: DeskDraft = newDraft(context(mb), over);
  const key = keyOf(draft);
  desk.open(key, () => draft);
  if (over.body) replies.load(key, { text: over.body, author: "you" });
  return key;
}

/** A draft that is a message of its own (no conversation around it), opened as a new message. */
export async function adoptLetter(mb: Mailbox, detail: ThreadDetail): Promise<string> {
  const m = detail.messages.findLast((x) => x.isDraft)!;
  const known = desk.all().find((l) => l.draft.threadId === detail.thread._id);
  if (known) return known.key;
  const base: DeskDraft = { ...newDraft(context(mb), { accountId: detail.account._id }) };
  const d = await adopt(base, m._id, mb);
  const key = keyOf(d);
  desk.place(key, d, true);
  replies.load(key, { text: d.body, author: "you" });
  return key;
}

export const openLetterPage = (key: string): void =>
  navigate(`/compose?letter=${key.replace(/^letter:/, "")}`);

/**
 * The letter behind a scheduled message, open for writing again. Its words are only at the provider: in the
 * conversation the draft belongs to, or in the drafts, where its message id tells it apart.
 */
export async function fetchedDraft(
  mb: Mailbox,
  meta: DraftMeta,
  drafts: readonly ThreadRow[],
): Promise<string> {
  const near = drafts.filter((r) => r.accountId === meta.accountId && r.subject === meta.subject);
  for (const id of [...(meta.threadId ? [meta.threadId] : []), ...near.slice(0, 8).map((r) => r._id)]) {
    const t = await mb.backend.fetchThread(id);
    const m = t?.messages.find((x) => x.isDraft && x.rfcMessageId === meta.rfcMessageId);
    if (!t || !m) continue;
    const answers = t.messages.some((x) => !x.isDraft);
    const base: DeskDraft = answers
      ? replyDraft(t, mb)
      : newDraft(context(mb), { accountId: meta.accountId });
    const d = await adopt({ ...base, clientDraftId: meta.clientDraftId }, m._id, mb);
    const key = keyOf(d);
    desk.place(key, d, true);
    replies.load(key, { text: d.body, author: "you" });
    return key;
  }
  throw new Error("not_found");
}

// ───────────── saying what to change ─────────────

/** Writes or rewrites a letter by instruction, with the conversation and the people as context. */
export function useWriter() {
  const mb = useMailbox();
  const latest = useRef(mb);
  latest.current = mb;
  return useCallback(async (key: string, instruction: string, detail: ThreadDetail | null) => {
    const { ai, mem, loader, tz } = latest.current;
    const result = await replies.revise(
      key,
      instruction,
      async function* (signal, draft) {
        if (detail) await ensureBodies(loader, detail);
        const mod = ai.ai ?? (await loadAi());
        const to = desk.get(key)?.draft;
        const people = detail
          ? peopleOf(detail, latest.current)
          : otherAddresses([...(to?.to ?? []), ...(to?.cc ?? [])], mem.person.addresses);
        yield* ai.run(
          "write",
          mod.writeVars({
            instruction,
            thread: detail ? threadForAi(detail, loader, tz) : null,
            draft: draft.trim() ? draft : null,
            person: mem.person,
            memory: mem.memory,
            correspondents: correspondentsFor(
              people,
              detail ? knownPeople.get(detail.thread._id) : undefined,
            ),
          }) as Record<string, unknown>,
          signal,
        );
      },
      { sender: mem.person.name },
    );
    if (result === "done") {
      const { text, author } = replies.get(key);
      desk.patch(key, (d) => ({
        body: text,
        author,
        ...(d.mode === "new" &&
          !d.ownSubject && { subject: d.subject || subjectFor(d.instruction ?? instruction, text) }),
      }));
    }
    return result;
  }, []);
}

// ───────────── recipients, files ─────────────

export type ReplyMode = "reply" | "reply_all" | "forward";

export function changeMode(key: string, mode: ReplyMode, detail: ThreadDetail, mb: Mailbox): void {
  desk.patch(key, (d) => switchReplyMode(d, mode, detail, context(mb)));
  if (mode !== "forward") return;
  const of = desk.get(key)?.draft.forwardOfMessageId;
  void ensureBodies(mb.loader, detail).then(() => {
    const body = of && mb.loader.cache.peek(of);
    if (!body) return;
    const parts = body.attachments
      .filter((a) => !a.inline)
      .map<ComposeAttachment>((a) => ({
        key: `fwd-${a.partId}`,
        filename: a.filename,
        size: a.size,
        mimeType: a.mimeType,
        status: "ready",
        fromMessageId: of,
        partId: a.partId,
      }));
    desk.patch(key, (d) => ({
      attachments: [...parts, ...d.attachments.filter((a) => !parts.some((p) => p.key === a.key))],
    }));
  });
}

export function attach(key: string, files: readonly File[], mb: Mailbox): void {
  for (const file of files) {
    const letter = desk.get(key);
    if (!letter) return;
    if (attachmentBytes(letter.draft) + file.size > MAX_ATTACHMENT_BYTES) {
      mb.toast({ title: `${file.name} is too large. A message can carry 25 MB.`, tone: "error" });
      continue;
    }
    const id = uuidv7();
    const set = (change: Partial<ComposeAttachment>) =>
      desk.patch(key, (d) => ({
        attachments: d.attachments.map((a) => (a.key === id ? { ...a, ...change } : a)),
      }));
    desk.patch(key, (d) => ({
      attachments: [
        ...d.attachments,
        {
          key: id,
          filename: file.name,
          size: file.size,
          mimeType: file.type || "application/octet-stream",
          status: "uploading",
        },
      ],
    }));
    mb.backend.worker.upload(file, file.name).then(
      (r) => set({ status: "ready", uploadId: r.uploadId }),
      (e) => set({ status: "error", error: errorMessage(e) }),
    );
  }
}

export const namesOf = (to: readonly Addr[]): string => listSome(to.map(firstNameOf), 2) || "nobody";

// ───────────── sending ─────────────

/** What follows a reply that comes back: the run shows it again, or its own page does. */
function comeBack(key: string, d: DeskDraft, run: RunView, place: () => void): void {
  leave("back");
  place();
  if (!replies.restore(key)) replies.load(key, { text: d.body, author: d.author ?? "you" });
  if (!d.threadId) {
    navigate(`/compose?letter=${d.clientDraftId}`);
    return;
  }
  const mine = run.run.handled.includes(d.threadId);
  run.undone([d.threadId]);
  if (!mine) navigate(`/all/t/${encodeURIComponent(d.threadId)}`);
  else if (window.location.pathname !== "/") navigate("/");
}

let sent = 0;
const OPEN_AGAIN = "Your message is open again.";

export function useSending() {
  const mb = useMailbox();
  const run = useRun();
  const latest = useRef({ mb, run });
  latest.current = { mb, run };
  return useMemo(() => {
    const again = (d: LocalDraft) => {
      const key = keyOf(d);
      comeBack(key, d, latest.current.run, () => desk.place(key, d, true));
    };
    const depsFor = (draft: DeskDraft, line: string, sendAt?: number): SendDeps => {
      const { backend, m, toast, dismiss, tz } = latest.current.mb;
      const who = namesOf([...draft.to, ...draft.cc, ...draft.bcc]);
      const key = keyOf(draft);
      let resolve: ((version: number | null) => void) | null = null;
      /**
       * Undo gives the words back at once and asks the server meanwhile (sendFlow answers after its save, which can
       * take seconds). If it was too late the letter goes away again; anything written since is kept as a new draft.
       */
      const undo = () => {
        const send = composer.get().sends.find((s) => s.draft.clientDraftId === draft.clientDraftId);
        if (!send || resolve) return;
        const confirmed = new Promise<number | null>((r) => (resolve = r));
        comeBack(key, draft, latest.current.run, () => desk.placeHeld(key, draft, confirmed));
        toast({ id: line, title: "Taking it back", durationMs: null });
        void undoSend(send.clientSendId, deps).then((stopped) => {
          if (stopped) return;
          resolve?.(null);
          dismiss(line);
          tooLate(key, draft);
        });
      };
      const deps: SendDeps = {
        worker: backend.worker,
        mutations: m,
        fetchDraft: backend.fetchDraft,
        sendOutcome: backend.sendOutcome,
        dismiss: () => resolve || dismiss(line),
        local: draftStore(),
        deviceId: deviceId(),
        html: markdownToHtml,
        timezone: tz,
        reopen: (d) => (resolve ? resolve(d.version) : again(d)),
        // sendFlow's words, with the name of who it goes to.
        toast: (o) => {
          const say = (title: string, description?: string) =>
            toast({
              ...o,
              id: line,
              title,
              description,
              action: o.action?.shortcut === "undo" ? { ...o.action, onAction: undo } : o.action,
            });
          if (o.title === "Sending…") return say(`Sending to ${who}`);
          if (o.title === "Sent.") return say(`Sent to ${who}`);
          if (o.title === "Scheduling…") return say(`Scheduling for ${who}`);
          if (o.title.startsWith("Scheduled for") && sendAt)
            return say(`Goes to ${who} ${onPhrase(sendAt, Date.now(), tz)}`);
          if (/cancelled\.$/.test(o.title)) return say("Not sent", o.description && OPEN_AGAIN);
          return toast({ ...o, ...(!/undo/i.test(o.title) && { id: line }) });
        },
      };
      return deps;
    };
    const tooLate = (key: string, was: DeskDraft) => {
      const now = desk.get(key);
      if (!now) return;
      const { text } = replies.get(key);
      desk.remove(key);
      if (text.trim() === was.body.trim()) {
        replies.sent(key);
        if (was.threadId) latest.current.run.done([was.threadId as ThreadId], "answered");
        else navigate("/", { replace: true });
        return;
      }
      const draft: DeskDraft = { ...now.draft, body: text, clientDraftId: uuidv7(), version: 0 };
      const next = keyOf(draft);
      desk.place(next, draft, true);
      desk.patch(next, {});
      if (next !== key) {
        replies.load(next, { text, author: "you" });
        navigate(`/compose?letter=${draft.clientDraftId}`, { replace: true });
      }
    };
    /** Sends what is on the desk. The screen moves on at once; the undo line follows. */
    return async (key: string, detail: ThreadDetail | null, sendAt?: number) => {
      const { mb, run } = latest.current;
      const r = replies.get(key);
      desk.patch(key, { body: r.text, author: r.author }, { system: true });
      const to = desk.get(key)?.draft;
      const taken = desk.take(key);
      if (!to || !taken) return;
      replies.sent(key);
      // Passing something on is not an answer, and the sentence at the end must not say so.
      const deed = to.mode === "forward" ? "read" : sendAt === undefined ? "answered" : "scheduled";
      if (detail) run.done([detail.thread._id], deed);
      // A save that is still on its way holds the request up, never the Undo: one line from the press to "Sent".
      const line = `send:${++sent}`;
      let back = false;
      mb.toast({
        id: line,
        title: `${sendAt === undefined ? "Sending to" : "Scheduling for"} ${namesOf([...to.to, ...to.cc, ...to.bcc])}`,
        durationMs: null,
        action: {
          label: "Undo",
          shortcut: "undo",
          onAction: () => {
            back = true;
            comeBack(key, to, latest.current.run, taken.back);
            mb.toast({ id: line, title: "Not sent", description: OPEN_AGAIN, durationMs: 2500 });
          },
        },
      });
      let draft = await taken.ready;
      if (back) return;
      const of = draft.quoteOf && detail?.messages.find((x) => x._id === draft.quoteOf);
      if (of && detail && draft.quoted === null) {
        await ensureBodies(mb.loader, detail);
        const text = visibleText(mb.loader.cache.peek(of._id), of);
        draft = {
          ...draft,
          quoted: draft.mode === "forward" ? forwardBlock(of, text, mb.tz) : replyQuote(of, text, mb.tz),
        };
      }
      if (back) return;
      sendDraft(
        draft,
        { undoSeconds: mb.prefs.undoSendSeconds, ...(sendAt !== undefined && { sendAt }) },
        depsFor(draft, line, sendAt),
      );
    };
  }, []);
}

/** Throws a letter away, with an Undo that brings back every word. */
export function throwAway(key: string, mb: Mailbox, run?: RunView): void {
  const d = desk.remove(key);
  if (!d) return;
  replies.discard(key);
  // The provider's copy goes when the Undo has passed.
  const t = setTimeout(() => {
    if (d.version > 0)
      void mb.m.discardDraft({ clientOpId: uuidv7(), clientDraftId: d.clientDraftId }).catch(() => undefined);
  }, 10_000);
  mb.toast({
    id: `drop:${key}`,
    title: d.threadId ? "Threw the reply away" : "Threw the message away",
    durationMs: 10_000,
    action: {
      label: "Undo",
      shortcut: "undo",
      onAction: () => {
        clearTimeout(t);
        desk.remove(key);
        if (!replies.restore(key)) replies.load(key, { text: d.body, author: d.author ?? "you" });
        desk.place(key, d, true);
        if (!d.threadId) navigate(`/compose?letter=${d.clientDraftId}`);
        else run?.jump(d.threadId);
      },
    },
  });
}

/** "Use the other one": the draft as another device saved it. */
export async function adoptCopy(key: string, mb: Mailbox): Promise<void> {
  const l = desk.get(key);
  if (!l) return;
  const meta = await mb.backend.fetchDraft(l.draft.clientDraftId);
  const t = meta?.threadId ? await mb.backend.fetchThread(meta.threadId) : null;
  const msg = t?.messages.find((x) => x.isDraft && x.rfcMessageId === meta?.rfcMessageId);
  if (!msg) throw new Error("not_found");
  desk.replaceWith(key, await adopt(l.draft, msg._id, mb));
}
