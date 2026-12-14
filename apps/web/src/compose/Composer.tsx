// The composer: a fast overlay over the mail shell for new mail, replies, reply-all and forwards
// (ARCHITECTURE §10). Plain-text editing (D-280); autosave to the device at once and to the provider draft
// every 2 s (§10.1); send with undo, send later (§10.2–10.3); attachments through the worker's encrypted spool
// (§10.4); snippets with variables; contact autocomplete; identities and signatures; follow-up reminders;
// opt-in read receipts; AI write, rewrite and dictation (§12).
//
// Keys (packages/shortcuts, compose scope): Ctrl/⌘ Enter send, Ctrl/⌘ Shift L send later, Ctrl/⌘ ; snippet,
// Ctrl/⌘ Shift A attach, Ctrl/⌘ Shift C / B cc / bcc, Ctrl/⌘ J write with AI, Ctrl/⌘ Shift , discard, Escape
// close. Every one of them is also in the command palette while the composer is open.
//
// A reply starts on one line at the foot of its own thread. New mail and detached drafts
// use a floating window. Both layouts keep this editor and its one saver mounted.
import { finishSignOff, senderName } from "@akatsuki/ai/sender";
import { markdownToHtml } from "@akatsuki/mail-model";
import {
  type AnchorRect,
  Button,
  errorMessage,
  IconButton,
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
  Spinner,
  useToast,
} from "@akatsuki/ui";
import {
  type ChangeEvent,
  type DragEvent,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { dictationSupported, useDictation } from "../ai/dictation.ts";
import { EgressNote } from "../ai/Egress.tsx";
import { correspondentsFor, otherAddresses, useMemory } from "../ai/memory.ts";
import { loadAi } from "../ai/module.ts";
import { ensureBodies, threadForAi, visibleText } from "../ai/thread.ts";
import { useAi, useAiStream } from "../ai/useAi.ts";
import { notifyExtensions } from "../app/extensions.ts";
import { useBackend, useBodies } from "../backend/context.tsx";
import type { IdentityView, MailAccountView, MessageMeta, MeView } from "../backend/types.ts";
import {
  IconAgent,
  IconArrowRight,
  IconChevronDown,
  IconClose,
  IconCollapse,
  IconDots,
  IconExpand,
  IconMic,
  IconMinimize,
  IconPaperclip,
  IconStop,
} from "../components/Icons.tsx";
import { fileSize } from "../lib/format.ts";
import { deviceId, uuidv7 } from "../lib/ids.ts";
import { defaultStore, type KvStore } from "../lib/kv.ts";
import { ListPicker, type PickerItem } from "../mail/ListPicker.tsx";
import { TimePicker } from "../mail/TimePicker.tsx";
import {
  attachmentBytes,
  type ComposeAttachment,
  type FollowUp,
  forwardBlock,
  hasContent,
  type LocalDraft,
  MAX_ATTACHMENT_BYTES,
  replyQuote,
  sendProblem,
  switchReplyMode,
} from "./model.ts";
import { QuickSend, REPLY_PROMPT, type ReplyMode, ReplyOptions, WritingTools } from "./QuickBar.tsx";
import { RecipientField } from "./RecipientField.tsx";
import { DraftSaver, type SaveStatus } from "./saver.ts";
import { type SendDeps, sendDraft } from "./sendFlow.ts";
import { composer, useComposer } from "./store.ts";
import { type Addr, builtinVariables, expandVariables, htmlToText } from "./text.ts";

let localStore: KvStore<LocalDraft> | null = null;
/** The device's compose store (IndexedDB `drafts`, §10.1 step 4). */
export function draftStore(): KvStore<LocalDraft> {
  localStore ??= defaultStore<LocalDraft>("drafts");
  return localStore;
}
/** Test seam. */
export function setDraftStore(s: KvStore<LocalDraft> | null): void {
  localStore = s;
}

/** Handlers of the open composer, read by the compose extension's `commands()`. */
export const composerCommands: { current: Record<string, () => void> | null } = { current: null };

const MODE_TITLE: Record<LocalDraft["mode"], string> = {
  new: "New message",
  reply: "Reply",
  reply_all: "Reply all",
  forward: "Forward",
};

const STATUS_TEXT: Record<SaveStatus, string> = {
  idle: "",
  pending: "Draft",
  saving: "Saving…",
  saved: "Draft saved",
  error: "Saved on this device only",
  conflict: "Changed on another device",
};

const FOLLOW_UPS: { id: FollowUp | "off"; label: string }[] = [
  { id: "off", label: "Off" },
  { id: "1d", label: "After 1 day" },
  { id: "3d", label: "After 3 days" },
  { id: "1w", label: "After 1 week" },
];

export interface ComposerProps {
  initial: LocalDraft;
  me: MeView;
  accounts: readonly MailAccountView[];
  identities: readonly IdentityView[];
  /** On wide screens replies can use the quick bar on Home or under their conversation. */
  dock: "inline" | "bottom" | null;
  myEmails: ReadonlySet<string>;
}

export function Composer({ initial, me, accounts, identities, myEmails, dock }: ComposerProps) {
  const quick = dock !== null;
  const backend = useBackend();
  const loader = useBodies();
  const m = backend.useMutations();
  const { toast, dismiss } = useToast();
  const ai = useAi();
  // What Akatsuki remembers about the user and the recipients goes into every draft it writes (§12.8).
  const mem = useMemory(ai);
  const state = useComposer();
  const prefs = me.profile.prefs;
  const tz = me.profile.timezone;
  const [d, setD] = useState<LocalDraft>(initial);
  const [status, setStatus] = useState<SaveStatus>(initial.version > 0 ? "saved" : "idle");
  const [problem, setProblem] = useState<string | null>(null);
  const [showQuote, setShowQuote] = useState(false);
  const [picker, setPicker] = useState<null | "snippet" | "later">(null);
  const canWrite = ai.status("write") === "ready";
  // Only a fresh reply starts as an instruction. Never reinterpret a draft or a suggested reply as a prompt.
  const [aiBar, setAiBar] = useState<null | "reply" | "write">(() =>
    canWrite &&
    (initial.mode === "reply" || initial.mode === "reply_all") &&
    !initial.version &&
    !initial.body &&
    !initial.attachments.length &&
    state.request?.kind !== "manual"
      ? "reply"
      : null,
  );
  const prompting = aiBar === "reply";
  const [panel, setPanel] = useState<null | "rewrite" | "more">(null);
  const laterRef = useRef<HTMLButtonElement>(null);
  const [laterAnchor, setLaterAnchor] = useState<AnchorRect | null>(null);
  const [instruction, setInstruction] = useState("");
  const [aiUndo, setAiUndo] = useState<{ body: string; prompt?: string } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState(false);
  const [, setFocusTick] = useState(0);
  const rootRef = useRef<HTMLElement>(null);
  const [details, setDetails] = useState(initial.mode === "forward" || initial.to.length === 0);
  const fields = !quick || details;
  const { expanded, minimized } = state;
  const toRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const aiInputRef = useRef<HTMLTextAreaElement>(null);
  const ccRef = useRef<HTMLInputElement>(null);
  const bccRef = useRef<HTMLInputElement>(null);
  // The field a command acts on takes focus once it is rendered (a palette command closes the palette in the same
  // update, so this runs after the palette gave focus back).
  const focusNext = useRef<"to" | "cc" | "bcc" | "body" | null>(null);
  useEffect(() => {
    const which = focusNext.current;
    if (!which) return;
    const el =
      which === "to"
        ? toRef.current
        : which === "cc"
          ? ccRef.current
          : which === "bcc"
            ? bccRef.current
            : (aiInputRef.current ?? bodyRef.current);
    if (!el) return;
    focusNext.current = null;
    el.focus({ preventScroll: true });
  });
  const fileRef = useRef<HTMLInputElement>(null);
  const stream = useAiStream(ai);
  const recipients = otherAddresses([...d.to, ...d.cc], mem.person.addresses);
  const known = backend.useCorrespondents(recipients.length > 0 ? recipients.map((r) => r.email) : null);
  const voice = mem.memory?.voice || ai.settings.voiceProfile || null;
  const aiTarget = useRef<{ kind: "write" | "rewrite"; start: number; end: number; before: string } | null>(
    null,
  );

  // One saver per composer session (the overlay remounts the composer for another draft).
  const [saver] = useState(
    () =>
      new DraftSaver(initial, {
        worker: backend.worker,
        local: draftStore(),
        deviceId: deviceId(),
        html: markdownToHtml,
        onChange: (s) => {
          setStatus(s.status);
          setD((cur) =>
            cur.version === s.draft.version
              ? cur
              : { ...cur, version: s.draft.version, savedAt: s.draft.savedAt },
          );
        },
      }),
  );
  useEffect(() => {
    saver.activate();
    return () => {
      // Opening another message while this composer is minimized must also save the
      // last keystrokes, even if the local debounce has not fired yet.
      const next = composer.get().draft;
      if (next && next.clientDraftId !== saver.current().clientDraftId && touched.current)
        void saver.flush().finally(() => saver.dispose());
      else saver.dispose();
    };
  }, [saver]);

  // Untouched replies and forwards (r then Escape) leave nothing behind; a pre-filled body counts as content.
  const touched = useRef(initial.body.trim() !== "" || initial.version > 0);
  const edit = useCallback(
    (
      patch: Partial<LocalDraft> | ((cur: LocalDraft) => Partial<LocalDraft>),
      opts: { system?: boolean } = {},
    ) => {
      if (!opts.system) touched.current = true;
      setD((cur) => {
        const next = {
          ...cur,
          ...(typeof patch === "function" ? patch(cur) : patch),
          version: saver.current().version,
        };
        if (touched.current) saver.update(next);
        else saver.sync(next);
        composer.update(next);
        return next;
      });
      setProblem(null);
    },
    [saver],
  );

  // The overlay passes the current draft on each render. Only the opening draft chooses initial focus.
  const startInBody = useRef(
    initial.mode === "reply" || initial.mode === "reply_all" || initial.to.length > 0,
  );
  useEffect(() => {
    if (startInBody.current) {
      const el = aiInputRef.current ?? bodyRef.current;
      el?.focus({ preventScroll: true });
      el?.setSelectionRange(0, 0);
    } else toRef.current?.focus({ preventScroll: true });
  }, []);

  // The reply quote / forwarded message, once the original body is on the device.
  const thread = backend.useThread((d.threadId ?? null) as never);
  const quoteMeta: MessageMeta | undefined = d.quoteOf
    ? thread?.messages.find((x) => x._id === d.quoteOf)
    : undefined;
  const [, bodyTick] = useState(0);
  useEffect(() => {
    const off = loader.subscribe(() => bodyTick((n) => n + 1));
    return () => {
      off();
    };
  }, [loader]);
  useEffect(() => {
    if (thread && d.quoteOf && d.quoted === null) void ensureBodies(loader, thread);
  }, [thread, d.quoteOf, d.quoted, loader]);
  const quoteBody = quoteMeta ? loader.cache.peek(quoteMeta._id) : undefined;
  useEffect(() => {
    if (!quoteMeta || d.quoted !== null || !quoteBody) return;
    const text = visibleText(quoteBody, quoteMeta);
    if (d.mode === "forward") {
      const parts: ComposeAttachment[] = quoteBody.attachments
        .filter((a) => !a.inline)
        .map((a) => ({
          key: `fwd-${a.partId}`,
          filename: a.filename,
          size: a.size,
          mimeType: a.mimeType,
          status: "ready",
          fromMessageId: quoteMeta._id,
          partId: a.partId,
        }));
      edit(
        (cur) => ({
          quoted: forwardBlock(quoteMeta, text, tz),
          attachments: [...parts, ...cur.attachments],
        }),
        { system: true },
      );
    } else edit({ quoted: replyQuote(quoteMeta, text, tz) }, { system: true });
  }, [quoteMeta, quoteBody, d.quoted, d.mode, tz, edit]);

  // ───────────── identity ─────────────
  const fromOptions = useMemo(() => {
    const out: { value: string; label: string; accountId: string; email: string }[] = [];
    for (const a of accounts) {
      if (d.mode !== "new" && a._id !== d.accountId) continue;
      const ids = identities.filter((i) => i.accountId === a._id);
      const emails = ids.length
        ? ids.map((i) => ({ email: i.email, name: i.name }))
        : [{ email: a.email, name: a.displayName }];
      for (const e of emails)
        out.push({
          value: `${a._id}|${e.email}`,
          label: e.name ? `${e.name} <${e.email}>` : e.email,
          accountId: a._id,
          email: e.email,
        });
    }
    return out;
  }, [accounts, identities, d.mode, d.accountId]);
  const identity = identities.find((i) => i.accountId === d.accountId && i.email === d.identityEmail);

  // ───────────── attachments (§10.4) ─────────────
  const addFiles = useCallback(
    (files: readonly File[]) => {
      let total = attachmentBytes(d);
      for (const file of files) {
        if (total + file.size > MAX_ATTACHMENT_BYTES) {
          toast({
            title: `${file.name} is too large. Attachments are limited to 25 MB per message.`,
            tone: "error",
          });
          continue;
        }
        total += file.size;
        const key = uuidv7();
        const att: ComposeAttachment = {
          key,
          filename: file.name,
          size: file.size,
          mimeType: file.type || "application/octet-stream",
          status: "uploading",
        };
        edit((cur) => ({ attachments: [...cur.attachments, att] }));
        backend.worker
          .upload(file, file.name)
          .then((r) =>
            edit((cur) => ({
              attachments: cur.attachments.map((a) =>
                a.key === key ? { ...a, status: "ready", uploadId: r.uploadId } : a,
              ),
            })),
          )
          .catch((e) =>
            edit((cur) => ({
              attachments: cur.attachments.map((a) =>
                a.key === key ? { ...a, status: "error", error: errorMessage(e) } : a,
              ),
            })),
          );
      }
    },
    [d, edit, backend.worker, toast],
  );

  // ───────────── send, schedule, discard, close ─────────────
  const sendDeps = (): SendDeps => ({
    worker: backend.worker,
    mutations: m,
    fetchDraft: backend.fetchDraft,
    sendOutcome: backend.sendOutcome,
    toast,
    dismiss,
    local: draftStore(),
    deviceId: deviceId(),
    html: markdownToHtml,
    reopen: (draft) => composer.open(draft),
    timezone: tz,
  });

  const send = async (sendAt?: number) => {
    if (aiBar || aiBusy || dictating) return;
    // A double click on the idle arrow must never send the original quote on its own.
    if ((d.mode === "reply" || d.mode === "reply_all") && !d.body.trim() && !d.attachments.length) {
      focusEditor();
      return;
    }
    const p = sendProblem(d);
    if (p) {
      setProblem(p);
      if (p.startsWith("Add")) {
        setDetails(true);
        focusNext.current = "to";
      }
      return;
    }
    stream.cancel();
    composer.close();
    focusList();
    // A save in flight bumps the version; send on top of it so the worker's compare-and-set accepts it.
    const latest = { ...d, version: (await saver.settle()).version };
    saver.dispose();
    await draftStore()
      .put(latest.clientDraftId, latest)
      .catch(() => undefined);
    sendDraft(
      latest,
      { undoSeconds: prefs.undoSendSeconds, ...(sendAt !== undefined && { sendAt }) },
      sendDeps(),
    );
  };

  const close = async () => {
    stream.cancel();
    composer.close();
    focusList();
    if (!touched.current || !hasContent(d)) {
      saver.dispose();
      await draftStore()
        .delete(d.clientDraftId)
        .catch(() => undefined);
      if (saver.current().version > 0)
        void m.discardDraft({ clientOpId: uuidv7(), clientDraftId: d.clientDraftId }).catch(() => undefined);
      return;
    }
    await saver.flush().catch(() => undefined);
    const offline = saver.status === "error";
    saver.dispose();
    toast(
      offline
        ? {
            title: "Draft kept on this device.",
            description: "It could not reach your mail provider. Reopen it from the command palette.",
          }
        : { title: "Draft saved.", durationMs: 2000 },
    );
  };

  const discard = async () => {
    stream.cancel();
    saver.dispose();
    composer.close();
    focusList();
    await draftStore()
      .delete(d.clientDraftId)
      .catch(() => undefined);
    if (saver.current().version > 0)
      await m.discardDraft({ clientOpId: uuidv7(), clientDraftId: d.clientDraftId }).catch(() => undefined);
    toast({ title: "Draft discarded.", durationMs: 2500 });
  };

  // Another device saved this draft meanwhile: load its copy (adopt) or keep this one (§10.1 step 3).
  const loadTheirs = async () => {
    try {
      const meta = await backend.fetchDraft(d.clientDraftId);
      const t = meta?.threadId ? await backend.fetchThread(meta.threadId) : null;
      const msg = t?.messages.find((x) => x.isDraft && x.rfcMessageId === meta?.rfcMessageId);
      if (!msg) throw new Error("not_found");
      const r = await backend.worker.adoptDraft(d.clientDraftId, msg._id);
      const next: LocalDraft = {
        ...d,
        to: r.draft.to,
        cc: r.draft.cc,
        bcc: r.draft.bcc,
        subject: r.draft.subject,
        body: r.draft.html ? htmlToText(r.draft.html) : r.draft.text,
        quoted: null,
        quoteOf: undefined,
        version: r.version,
      };
      saver.replace(next);
      setAiBar(null);
      setD(next);
    } catch {
      toast({ title: "Couldn't load the other copy. Keep this one, or discard it.", tone: "error" });
    }
  };

  // ───────────── snippets ─────────────
  const snippets = backend.useSnippets() ?? [];
  const insertAtCursor = useCallback(
    (text: string, replace?: { start: number; end: number }) => {
      setAiBar(null);
      const el = bodyRef.current;
      edit((cur) => {
        const start = replace?.start ?? el?.selectionStart ?? cur.body.length;
        const end = replace?.end ?? el?.selectionEnd ?? cur.body.length;
        const body = cur.body.slice(0, start) + text + cur.body.slice(end);
        queueMicrotask(() => {
          el?.focus();
          el?.setSelectionRange(start + text.length, start + text.length);
        });
        return { body };
      });
    },
    [edit],
  );
  const applySnippet = (snippetId: string, replace?: { start: number; end: number }) => {
    const s = snippets.find((x) => x._id === snippetId);
    if (!s) return;
    const { text, missing } = expandVariables(htmlToText(s.bodyHtml), builtinVariables(d.to, Date.now(), tz));
    if (s.subject && !d.subject.trim()) edit({ subject: s.subject });
    insertAtCursor(text, replace);
    void m.markSnippetUsed({ snippetId: s._id }).catch(() => undefined);
    if (missing.length) toast({ title: `Fill in ${missing.map((v) => `{{${v}}}`).join(", ")}.` });
  };
  const snippetItems: PickerItem[] = snippets.map((s) => ({
    id: s._id,
    label: s.name,
    ...(s.shortcut && { detail: `;${s.shortcut}` }),
  }));

  // `;shortcut` then Tab expands a snippet in place.
  const onBodyKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Tab" || e.shiftKey) return;
    const el = e.currentTarget;
    const before = el.value.slice(0, el.selectionStart);
    const hit = /;([a-z0-9_-]{1,32})$/i.exec(before);
    const s = hit && snippets.find((x) => x.shortcut?.toLowerCase() === hit[1]!.toLowerCase());
    if (!hit || !s) return;
    e.preventDefault();
    applySnippet(s._id, { start: el.selectionStart - hit[0].length, end: el.selectionStart });
  };

  // ───────────── AI: write, rewrite, dictation (§12) ─────────────
  // Capture the destination when the microphone starts. A late transcription
  // for the prompt must never fall through to the message body.
  const promptRange = useRef<{ start: number; end: number } | null>(null);
  const dictation = useDictation(ai, (text) => {
    const range = promptRange.current;
    if (!range) return insertAtCursor(`${text} `);
    if (!aiInputRef.current) return;
    const before = instruction.slice(0, range.start);
    const after = instruction.slice(range.end);
    const prefix = /\S$/.test(before) ? `${before} ` : before;
    const suffix = /^\S/.test(after) ? ` ${after}` : after;
    setInstruction(prefix + text + suffix);
    focusField(aiInputRef, prefix.length + text.length);
  });
  const mic = dictation.state.status;
  const recording = mic === "recording";
  const dictating = recording || mic === "starting" || mic === "transcribing";
  const [preparing, setPreparing] = useState(false);
  const aiBusy = preparing || stream.state.status === "running";
  const toggleDictation = () => {
    if (aiBusy) return;
    if (recording) return dictation.stop();
    if (dictating) return dictation.cancel();
    const input = aiInputRef.current;
    promptRange.current = input ? { start: input.selectionStart, end: input.selectionEnd } : null;
    void dictation.start();
  };
  const closePrompt = () => {
    dictation.cancel();
    if (stream.state.status === "error") stream.cancel();
    setAiBar(null);
    focusField(bodyRef);
  };
  const sender = mem.person.name || senderName(identity?.name);
  const runWrite = async () => {
    const text = instruction.trim();
    if (!text || !canWrite || aiBusy || dictating) return;
    // A reply may have to fetch the thread before it can start streaming.
    // Keep Stop working throughout that wait, and ignore a cancelled request.
    const target = { kind: "write" as const, start: 0, end: d.body.length, before: d.body };
    aiTarget.current = target;
    setPreparing(true);
    try {
      const detail = d.threadId ? await backend.fetchThread(d.threadId as never) : null;
      if (detail) await ensureBodies(loader, detail);
      const mod = ai.ai ?? (await loadAi());
      if (aiTarget.current !== target || !aiInputRef.current) return;
      const vars = mod.writeVars({
        instruction: text,
        thread: detail ? threadForAi(detail, loader, tz) : null,
        draft: d.body.trim() ? d.body : null,
        person: { ...mem.person, name: sender },
        memory: mem.memory,
        correspondents: correspondentsFor(recipients, known),
      });
      setPreparing(false);
      void stream.start("write", vars);
    } catch (error) {
      if (aiTarget.current !== target || !aiInputRef.current) return;
      aiTarget.current = null;
      setPreparing(false);
      toast({ title: errorMessage(error), tone: "error" });
      focusField(aiInputRef);
    }
  };
  const runRewrite = (style: "shorter" | "friendlier" | "formal" | "fix") => {
    if (aiBar || aiBusy || dictating) return;
    const el = bodyRef.current;
    const hasSel = el && el.selectionEnd > el.selectionStart;
    const start = hasSel ? el.selectionStart : 0;
    const end = hasSel ? el.selectionEnd : d.body.length;
    const text = d.body.slice(start, end);
    if (!text.trim()) return;
    aiTarget.current = { kind: "rewrite", start, end, before: d.body };
    void stream.start("rewrite", { text, style, voice });
  };
  // From the palette: the body is what the rewrite changes, so it has the keyboard afterwards.
  const rewriteFromCommand = (style: "shorter" | "friendlier" | "formal" | "fix") => {
    focusNext.current = "body";
    runRewrite(style);
    setFocusTick((n) => n + 1);
  };
  // Stream into the body as it arrives; offer Undo once done. The body then has the keyboard, with the caret after
  // the new text, so Ctrl/⌘ Enter sends at once (the instruction field it came from is gone).
  useEffect(() => {
    const t = aiTarget.current;
    if (!t || (stream.state.status !== "running" && stream.state.status !== "done")) return;
    const out =
      t.kind === "write" && stream.state.status === "done"
        ? finishSignOff(stream.state.text, sender)
        : stream.state.text;
    const body = t.before.slice(0, t.start) + out + t.before.slice(t.end);
    // Inline prompts preview the stream in place. Only the completed reply enters the draft.
    if (stream.state.status === "running") {
      if (!prompting) setD((cur) => (cur.body === body ? cur : { ...cur, body }));
      return;
    }
    aiTarget.current = null;
    if (!out.trim()) {
      setD((cur) => ({ ...cur, body: t.before }));
      setProblem("No draft was returned. Try again.");
      focusField(t.kind === "write" ? aiInputRef : bodyRef);
      return;
    }
    edit({ body });
    setAiUndo({ body: t.before, ...(prompting && { prompt: instruction }) });
    setAiBar(null);
    setInstruction("");
    focusField(bodyRef, t.start + out.length);
  }, [stream.state, edit, sender, prompting, instruction]);
  // A failed write keeps its instruction field for another try; a failed rewrite returns to the body.
  useEffect(() => {
    if (stream.state.status !== "error") return;
    const t = aiTarget.current;
    aiTarget.current = null;
    if (t) setD((cur) => ({ ...cur, body: t.before }));
    if (t?.kind === "write") queueMicrotask(() => aiInputRef.current?.focus());
    else if (t) focusField(bodyRef);
  }, [stream.state.status]);
  // Stop puts the body back as it was (the partial text was never saved) and returns the keyboard.
  const stopAi = () => {
    const t = aiTarget.current;
    setPreparing(false);
    stream.cancel();
    aiTarget.current = null;
    if (!t) return;
    setD((cur) => (cur.body === t.before ? cur : { ...cur, body: t.before }));
    if (t.kind === "write") queueMicrotask(() => aiInputRef.current?.focus());
    else focusField(bodyRef);
  };
  const canRewrite = !aiBar && ai.status("rewrite") === "ready" && !!d.body.trim();
  const canDictate = !aiBar && (dictating || (dictationSupported() && ai.status("dictation") === "ready"));

  const focusEditor = () => {
    composer.restore();
    setPreview(false);
    if (!aiBar && !d.to.length && fields) {
      focusNext.current = "to";
      setFocusTick((n) => n + 1);
    } else focusField(aiBar ? aiInputRef : bodyRef);
  };
  const changeMode = (mode: ReplyMode) => {
    if (!thread || aiBusy || dictating) return;
    composer.restore();
    setShowQuote(false);
    setPreview(false);
    const updated = switchReplyMode(d, mode, thread, { accounts, identities, myEmails });
    if (updated !== d) {
      if (mode === "forward" && prompting) setAiBar(null);
      if (d.mode === "forward" && canWrite && !d.body && !touched.current) setAiBar("reply");
      edit(updated, { system: true });
      setDetails(mode === "forward" || updated.to.length === 0);
    }
    focusNext.current = mode === "forward" && !updated.to.length ? "to" : "body";
    setFocusTick((n) => n + 1);
  };
  const toggleDetails = () => {
    setDetails(!details);
    focusNext.current = details ? "body" : "to";
  };

  // ───────────── keyboard ─────────────
  const handlers: Record<string, () => void> = {
    ...(aiBar
      ? { "composer:generate": () => void runWrite() }
      : {
          "compose.send": () => void send(),
          "compose.sendLater": openLater,
          "composer:rewrite:shorter": () => rewriteFromCommand("shorter"),
          "composer:rewrite:friendlier": () => rewriteFromCommand("friendlier"),
          "composer:rewrite:formal": () => rewriteFromCommand("formal"),
          "composer:rewrite:fix": () => rewriteFromCommand("fix"),
        }),
    "compose.discard": () => void discard(),
    "compose.close": () => {
      if (picker) return setPicker(null);
      if (dictating && !aiBar) return dictation.cancel();
      if (panel) return setPanel(null);
      if (aiBusy) return stopAi();
      if (aiBar) return closePrompt();
      void close();
    },
    "compose.snippet": () => {
      if (!aiBusy && !dictating) setPicker("snippet");
    },
    "compose.attach": () => fileRef.current?.click(),
    "compose.cc": () => {
      setDetails(true);
      focusNext.current = "cc";
      edit({ showCc: true });
    },
    "compose.bcc": () => {
      setDetails(true);
      focusNext.current = "bcc";
      edit({ showBcc: true });
    },
    "compose.aiWrite": () => {
      if (aiBusy || dictating) return;
      setPanel(null);
      setPreview(false);
      setAiBar((d.mode === "reply" || d.mode === "reply_all") && !d.body ? "reply" : "write");
      focusField(aiInputRef, aiBar ? undefined : instruction.length);
    },
    "compose.expand": () => {
      composer.expand();
      focusEditor();
    },
    "composer:focus": focusEditor,
    ...(dictationSupported() && { [aiBar ? "composer:dictatePrompt" : "composer:dictate"]: toggleDictation }),
  };
  useLayoutEffect(() => {
    composerCommands.current = handlers;
    return () => {
      composerCommands.current = null;
    };
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: the palette must switch with the editor mode
  useEffect(notifyExtensions, [aiBar]);

  // One-shot requests from outside (palette, instant replies).
  const lastReq = useRef(0);
  useEffect(() => {
    const r = state.request;
    if (!r || r.seq === lastReq.current) return;
    lastReq.current = r.seq;
    if (r.kind === "reply" || r.kind === "reply_all" || r.kind === "forward") changeMode(r.kind);
    else if (r.kind === "attach") fileRef.current?.click();
    else if (r.kind === "dictate_prompt" && prompting) {
      // Start after mount so React's development effect replay can't tear down the recording.
      queueMicrotask(() => {
        if (aiInputRef.current && composer.get().request?.seq === r.seq) toggleDictation();
      });
    } else if (r.kind === "more") setPanel("more");
    else if (r.kind === "recipients") {
      focusNext.current = "to";
      setDetails(true);
    } else if (r.kind === "snippet") handlers["compose.snippet"]!();
    else if (r.kind === "send_later") openLater();
    else if (r.kind === "ai_write") handlers["compose.aiWrite"]!();
    else if (r.kind === "insert" && r.text) {
      if (aiBusy) stopAi();
      if (dictating) dictation.cancel();
      insertAtCursor(r.text);
    }
  });

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files.length) addFiles([...e.dataTransfer.files]);
  };

  const onFiles = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.length) addFiles([...e.target.files]);
    e.target.value = "";
  };

  const statusText = status === "pending" && saver.current().version === 0 ? "" : STATUS_TEXT[status];

  function openLater() {
    if (aiBar || aiBusy || dictating) return;
    const r = (
      laterRef.current ?? rootRef.current?.querySelector(".ak-compose__footer")
    )?.getBoundingClientRect();
    setLaterAnchor(r ? { top: r.top, bottom: r.bottom, left: r.left, right: r.right } : null);
    setPicker("later");
  }

  const stacked =
    quick &&
    (fields ||
      preview ||
      aiBar === "write" ||
      aiUndo !== null ||
      (dictating && !prompting) ||
      status === "error" ||
      status === "conflict" ||
      !!problem ||
      d.attachments.length > 0 ||
      stream.state.status === "error" ||
      mic === "error" ||
      panel === "rewrite");
  const promptText =
    prompting && stream.state.status === "running" && stream.state.text ? stream.state.text : instruction;
  useQuickLayout(rootRef, prompting ? aiInputRef : bodyRef, quick, stacked, prompting ? promptText : d.body);

  const statusLabel = (
    <span className="ak-compose__status" aria-live="polite" data-status={status}>
      {statusText}
      {status === "error" && (
        <button type="button" className="ak-link" onClick={() => void saver.retry()}>
          Retry
        </button>
      )}
    </span>
  );
  const options = d.mode !== "new" && (
    <ReplyOptions
      mode={d.mode}
      to={d.to}
      others={d.cc.length + d.bcc.length}
      disabled={!thread || aiBusy || dictating}
      details={details}
      {...(quick && { onDetails: toggleDetails })}
      onSelect={changeMode}
    />
  );
  const blocked = aiBusy || dictating;
  const micStatus = recording ? "Listening…" : mic === "starting" ? "Starting…" : "Transcribing…";
  const generateLabel = aiBusy ? "Stop writing" : prompting ? "Draft reply" : "Write";
  const promptActions = (
    <>
      {!aiBusy && dictationSupported() && (dictating || ai.status("dictation") === "ready") && (
        <IconButton
          className="ak-compose__mic"
          data-recording={recording || undefined}
          label={recording ? "Stop dictation" : dictating ? "Cancel dictation" : "Dictate prompt"}
          icon={recording ? <IconStop /> : dictating ? <IconClose /> : <IconMic />}
          onClick={toggleDictation}
        />
      )}
      {!dictating && (
        <Button
          key={generateLabel}
          className={prompting ? "ak-quick__send" : "ak-compose__generate"}
          variant="ink"
          size="sm"
          icon={
            aiBusy ? (
              <IconStop />
            ) : (
              <IconArrowRight
                className="ak-rot-up"
                width={prompting ? 19 : 16}
                height={prompting ? 19 : 16}
              />
            )
          }
          aria-label={generateLabel}
          title={generateLabel}
          type={aiBusy ? "button" : "submit"}
          form="ak-write-form"
          onClick={(e) => {
            if (e.detail > 1 || aiBusy) e.preventDefault();
            if (e.detail <= 1 && aiBusy) stopAi();
          }}
          disabled={!aiBusy && (!canWrite || !instruction.trim())}
        />
      )}
    </>
  );
  const promptForm = aiBar && (
    <form
      id="ak-write-form"
      className={prompting ? "ak-reply-prompt" : "ak-compose__ai"}
      onSubmit={(e) => {
        e.preventDefault();
        void runWrite();
      }}
    >
      {prompting && <IconAgent />}
      <label className="ak-visually-hidden" htmlFor="ak-compose-ai">
        Write with AI
      </label>
      <textarea
        id="ak-compose-ai"
        ref={aiInputRef}
        className={prompting ? "ak-compose__text" : "ak-compose__ai-input"}
        placeholder={dictating ? "" : prompting ? REPLY_PROMPT : "What should I write?"}
        rows={1}
        value={promptText}
        onChange={(e) => {
          if (mic === "error") dictation.cancel();
          setProblem(null);
          setInstruction(e.target.value);
        }}
        onKeyDown={(e) => {
          // Enter submits the prompt. Never let the mail send shortcut through from here.
          if (e.key !== "Enter") return;
          e.stopPropagation();
          if (e.nativeEvent.isComposing || e.shiftKey) return;
          e.preventDefault();
          if (!e.repeat) e.currentTarget.form?.requestSubmit();
        }}
        readOnly={blocked}
        aria-busy={blocked || undefined}
      />
      {dictating && (
        <span role="status" className="ak-compose__mic-status">
          {micStatus}
        </span>
      )}
      {!prompting && promptActions}
    </form>
  );
  const changePreview = () => {
    setPreview(!preview);
    if (preview) focusField(bodyRef);
  };
  return (
    <section
      ref={rootRef}
      className={quick ? "ak-compose ak-replybox" : "ak-compose"}
      data-docked={dock ?? undefined}
      data-prompt={prompting || undefined}
      data-presentation={minimized ? "minimized" : expanded ? "expanded" : "normal"}
      data-stacked={stacked || undefined}
      role="dialog"
      aria-modal="false"
      aria-label={MODE_TITLE[d.mode]}
      data-dragging={dragging || undefined}
      onFocus={() => composer.setFocused(true)}
      onBlur={(e) => {
        if (!rootRef.current?.contains(e.relatedTarget as Node | null)) composer.setFocused(false);
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      {!quick && (
        <header className="ak-compose__header">
          {minimized ? (
            <button type="button" className="ak-compose__restore" aria-label="Restore" onClick={focusEditor}>
              {d.subject.trim() || MODE_TITLE[d.mode]}
            </button>
          ) : (
            <>
              {d.mode === "new" ? <h2 className="ak-compose__title">{MODE_TITLE[d.mode]}</h2> : options}
              {statusLabel}
              <IconButton
                className="ak-compose__window"
                label="Minimize"
                icon={<IconMinimize />}
                disabled={dictating}
                onClick={() => {
                  setPanel(null);
                  composer.minimize();
                  focusList();
                }}
              />
            </>
          )}
          {!minimized && (
            <IconButton
              className="ak-compose__window"
              label={expanded ? "Collapse composer" : "Expand composer"}
              icon={expanded ? <IconCollapse /> : <IconExpand />}
              shortcut="compose.expand"
              onClick={handlers["compose.expand"]}
            />
          )}
          <IconButton
            className="ak-compose__close"
            label="Close"
            icon={<IconClose />}
            shortcut="compose.close"
            onClick={() => void close()}
          />
        </header>
      )}
      {quick && status === "error" && statusLabel}
      {status === "conflict" && (
        <div className="ak-banner ak-banner--warn ak-compose__conflict" role="alert">
          <span>This draft was changed on another device.</span>
          <Button size="sm" onClick={() => void loadTheirs()}>
            Load that copy
          </Button>
          <Button size="sm" variant="ghost" onClick={() => void saver.keepMine()}>
            Keep this one
          </Button>
        </div>
      )}

      {fields && (
        <div className="ak-compose__fields" data-from={fromOptions.length > 1 || undefined}>
          {fromOptions.length > 1 && (
            <div className="ak-compose__row">
              <label className="ak-compose__label" htmlFor="ak-compose-from">
                From
              </label>
              <select
                id="ak-compose-from"
                className="ak-input ak-input--select ak-compose__from"
                value={`${d.accountId}|${d.identityEmail}`}
                onChange={(e) => {
                  const o = fromOptions.find((x) => x.value === e.target.value);
                  if (o) edit({ accountId: o.accountId as never, identityEmail: o.email });
                }}
              >
                {fromOptions.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
          )}
          <RecipientField label="To" value={d.to} onChange={(to) => edit({ to })} inputRef={toRef} />
          {d.showCc ? (
            <RecipientField label="Cc" value={d.cc} onChange={(cc) => edit({ cc })} inputRef={ccRef} />
          ) : null}
          {d.showBcc ? (
            <RecipientField label="Bcc" value={d.bcc} onChange={(bcc) => edit({ bcc })} inputRef={bccRef} />
          ) : null}
          {(!d.showCc || !d.showBcc) && (
            <div className="ak-compose__more">
              <button
                type="button"
                className="ak-compose__ccbcc"
                onClick={() => {
                  focusNext.current = d.showCc ? "bcc" : "cc";
                  edit({ showCc: true, showBcc: true }, { system: true });
                }}
              >
                {d.showCc ? "Bcc" : d.showBcc ? "Cc" : "Cc, Bcc"}
              </button>
            </div>
          )}
          <div className="ak-compose__row">
            <label className="ak-visually-hidden" htmlFor="ak-compose-subject">
              Subject
            </label>
            <input
              id="ak-compose-subject"
              placeholder="Subject"
              className="ak-compose__subject"
              value={d.subject}
              onChange={(e) => edit({ subject: e.target.value })}
              autoComplete="off"
            />
          </div>
        </div>
      )}

      {quick && options}
      <div className="ak-compose__body">
        {prompting && promptForm}
        <label htmlFor="ak-compose-body" className="ak-visually-hidden">
          Message
        </label>
        {preview && (
          <section
            className="ak-compose__preview"
            aria-label="Preview"
            // The renderer escapes everything and only emits its own tags and http(s)/mailto links (D-141).
            // biome-ignore lint/security/noDangerouslySetInnerHtml: markdownToHtml output, see above
            dangerouslySetInnerHTML={{ __html: markdownToHtml(d.body) || "<p></p>" }}
          />
        )}
        <textarea
          id="ak-compose-body"
          ref={bodyRef}
          hidden={preview || prompting}
          className="ak-compose__text"
          value={d.body}
          readOnly={aiBusy}
          aria-busy={aiBusy || undefined}
          rows={1}
          placeholder={d.mode === "new" || d.mode === "forward" ? "Write your message" : "Write a reply…"}
          onChange={(e) => edit({ body: e.target.value })}
          onKeyDown={onBodyKeyDown}
          onPaste={(e) => {
            const files = [...e.clipboardData.files];
            if (files.length) {
              e.preventDefault();
              addFiles(files);
            }
          }}
        />
        {!prompting && fields && identity?.signatureHtml && (
          <div className="ak-compose__signature" title="Signature">
            {htmlToText(identity.signatureHtml)}
          </div>
        )}
        {!prompting && fields && d.quoteOf && (
          <div className="ak-compose__quote">
            {d.quoted === null ? (
              <span className="ak-compose__hint">
                <Spinner size="sm" label="Loading the original message" /> Loading the original message…
              </span>
            ) : (
              <>
                <button
                  type="button"
                  className="ak-quoted-toggle"
                  aria-expanded={showQuote}
                  onClick={() => setShowQuote((s) => !s)}
                >
                  {showQuote ? "Hide" : "Show"} {d.mode === "forward" ? "forwarded message" : "quoted text"}
                </button>
                {showQuote && <pre className="ak-compose__quoted">{d.quoted}</pre>}
              </>
            )}
          </div>
        )}
      </div>

      {d.attachments.length > 0 && (
        <ul className="ak-compose__files" aria-label="Attachments">
          {d.attachments.map((a) => (
            <li key={a.key} className="ak-compose__file" data-status={a.status}>
              <IconPaperclip />
              <span className="ak-attachment__name">{a.filename}</span>
              <span className="ak-attachment__size">
                {a.status === "uploading" ? "Uploading…" : a.status === "error" ? a.error : fileSize(a.size)}
              </span>
              <button
                type="button"
                className="ak-chip__remove"
                aria-label={`Remove ${a.filename}`}
                onClick={() =>
                  edit((cur) => ({ attachments: cur.attachments.filter((x) => x.key !== a.key) }))
                }
              >
                <IconClose />
              </button>
            </li>
          ))}
        </ul>
      )}

      {problem && (
        <p className="ak-compose__error" role="alert">
          {problem}
        </p>
      )}
      {stream.state.status === "error" && (
        <p className="ak-compose__error" role="alert">
          {errorMessage(stream.state.error)}
        </p>
      )}
      {dictation.state.status === "error" && (
        <p className="ak-compose__error" role="alert">
          {dictation.state.message}
        </p>
      )}

      {aiBar === "write" && promptForm}

      {panel === "rewrite" && canRewrite && (
        <fieldset className="ak-compose__panel">
          <legend className="ak-visually-hidden">Rewrite</legend>
          <RewriteButtons
            disabled={aiBusy || dictating}
            onRewrite={(style) => {
              setPanel(null);
              runRewrite(style);
            }}
          />
          <IconButton label="Close rewrite" icon={<IconClose />} onClick={() => setPanel(null)} />
        </fieldset>
      )}

      <footer className="ak-compose__footer">
        <WritingTools
          onAttach={() => fileRef.current?.click()}
          onManual={prompting ? closePrompt : undefined}
          onWrite={aiBar ? closePrompt : canWrite ? handlers["compose.aiWrite"] : undefined}
          writing={!!aiBar}
          busy={aiBusy || (dictating && !aiBar)}
        >
          <Menu modal={false} open={panel === "more"} onOpenChange={(o) => setPanel(o ? "more" : null)}>
            <MenuTrigger>
              <IconButton label="More" icon={<IconDots />} pressed={panel === "more"} />
            </MenuTrigger>
            <MenuContent
              side="top"
              align={quick ? "end" : "start"}
              className="ak-compose__menu"
              onCloseAutoFocus={(e) => {
                if (panel !== "more") e.preventDefault();
              }}
            >
              {prompting && (
                <MenuItem
                  icon={<IconPaperclip />}
                  shortcut="compose.attach"
                  onSelect={handlers["compose.attach"]}
                >
                  Attach files
                </MenuItem>
              )}
              {quick && (
                <>
                  {!aiBar && (
                    <MenuItem shortcut="compose.sendLater" onSelect={openLater} disabled={blocked}>
                      Send later
                    </MenuItem>
                  )}
                  <MenuItem shortcut="compose.expand" onSelect={handlers["compose.expand"]}>
                    {dock === "inline" ? "Open in composer" : "Expand composer"}
                  </MenuItem>
                </>
              )}
              <MenuItem shortcut="compose.snippet" onSelect={() => setPicker("snippet")} disabled={blocked}>
                Insert snippet
              </MenuItem>
              {(preview || !!d.body.trim()) && (
                <MenuItem onSelect={changePreview}>{preview ? "Edit" : "Preview"}</MenuItem>
              )}
              {canRewrite && (
                <MenuItem
                  disabled={blocked}
                  onSelect={(e) => {
                    e.preventDefault();
                    setPanel("rewrite");
                  }}
                >
                  Rewrite
                </MenuItem>
              )}
              {canDictate && (
                <>
                  <MenuItem disabled={aiBusy} onSelect={toggleDictation}>
                    {recording ? "Stop dictation" : dictating ? "Cancel dictation" : "Dictate"}
                  </MenuItem>
                  <EgressNote ai={ai} feature="dictation" />
                </>
              )}
              <MenuSeparator />
              <label className="ak-compose__followup">
                <span>Remind me if no reply</span>
                <select
                  className="ak-input ak-input--select"
                  aria-label="Follow-up reminder"
                  value={d.followUp ?? "off"}
                  onChange={(e) =>
                    edit({ followUp: e.target.value === "off" ? null : (e.target.value as FollowUp) })
                  }
                >
                  {FOLLOW_UPS.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </label>

              {prefs.readReceipts.enabled && (
                <MenuCheckboxItem
                  checked={d.readReceipt}
                  onCheckedChange={(v) => edit({ readReceipt: v === true })}
                >
                  Read receipt
                </MenuCheckboxItem>
              )}
              <MenuSeparator />
              {quick && (
                <MenuItem shortcut="compose.close" onSelect={() => void close()}>
                  Close
                </MenuItem>
              )}
              <MenuItem destructive shortcut="compose.discard" onSelect={() => void discard()}>
                Discard draft
              </MenuItem>
            </MenuContent>
          </Menu>
        </WritingTools>
        <input ref={fileRef} type="file" multiple hidden onChange={onFiles} aria-label="Attach files" />
        <span className="ak-compose__spacer">
          {preview && (
            <button
              type="button"
              className="ak-textbutton ak-compose__preview-toggle"
              onClick={changePreview}
            >
              Edit
            </button>
          )}
          {aiUndo !== null && !aiBar && !blocked && (
            <button
              type="button"
              className="ak-textbutton ak-compose__undo"
              aria-label="Undo AI change"
              onClick={() => {
                edit({ body: aiUndo.body });
                setAiUndo(null);
                setPreview(false);
                if (aiUndo.prompt && canWrite && (d.mode === "reply" || d.mode === "reply_all")) {
                  setInstruction(aiUndo.prompt);
                  setAiBar("reply");
                  focusField(aiInputRef, aiUndo.prompt.length);
                } else focusField(bodyRef);
              }}
            >
              Undo AI
            </button>
          )}
        </span>
        {aiBar ? (
          prompting && promptActions
        ) : quick ? (
          <QuickSend onSend={() => void send()} disabled={blocked} />
        ) : (
          <div className="ak-compose__send">
            <Button variant="ink" shortcut="compose.send" onClick={() => void send()} disabled={blocked}>
              Send
            </Button>
            <Button
              ref={laterRef}
              variant="ink"
              shortcut="compose.sendLater"
              aria-label="Send later"
              title="Send later"
              icon={<IconChevronDown width={14} height={14} />}
              onClick={openLater}
              disabled={blocked}
            />
          </div>
        )}
      </footer>
      {!aiBar && dictating && (
        <button type="button" className="ak-textbutton ak-compose__mic-status" onClick={toggleDictation}>
          {recording ? "Stop dictation" : "Cancel dictation"}
        </button>
      )}
      <ListPicker
        open={picker === "snippet"}
        width={400}
        anchor={laterAnchor}
        title="Insert snippet"
        placeholder="Snippet"
        items={snippetItems}
        emptyText="No snippets yet. Create them in Settings, Snippets."
        onOpenChange={(o) => {
          if (!o) {
            setPicker(null);
            queueMicrotask(() => (aiInputRef.current ?? bodyRef.current)?.focus());
          }
        }}
        onPick={(item) => applySnippet(item.id)}
      />
      <TimePicker
        open={picker === "later"}
        anchor={laterAnchor}
        mode="send"
        count={1}
        timezone={tz}
        onOpenChange={(o) => !o && setPicker(null)}
        onPick={(at) => void send(at)}
      />
    </section>
  );
}

function RewriteButtons({
  disabled,
  onRewrite,
}: {
  disabled: boolean;
  onRewrite: (style: "shorter" | "friendlier" | "formal" | "fix") => void;
}) {
  return (
    <fieldset className="ak-compose__rewrite">
      <legend className="ak-visually-hidden">Rewrite</legend>
      {(
        [
          ["shorter", "Shorter"],
          ["friendlier", "Friendlier"],
          ["formal", "More formal"],
          ["fix", "Fix grammar"],
        ] as const
      ).map(([style, label]) => (
        <button
          key={style}
          type="button"
          className="ak-compose__panel-item"
          disabled={disabled}
          onClick={() => onRewrite(style)}
        >
          {label}
        </button>
      ))}
    </fieldset>
  );
}

/** Gives a field the keyboard on the next frame (after the update that changed its text), caret optional. */
function focusField(ref: { current: HTMLTextAreaElement | null }, caret?: number) {
  requestAnimationFrame(() => {
    const el = ref.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    if (caret !== undefined) el.setSelectionRange(caret, caret);
  });
}

function focusList() {
  queueMicrotask(() => {
    const el = document.querySelector<HTMLElement>(".ak-listpane [role='listbox'], .ak-listpane .ak-home");
    el?.focus();
  });
}

export type { Addr };

/**
 * Test the real text against the space between the recipient and the actions. On a wrap,
 * give the message the entire row above them. Re-measure after a pane resize too.
 */
function useQuickLayout(
  rootRef: { current: HTMLElement | null },
  bodyRef: { current: HTMLTextAreaElement | null },
  quick: boolean,
  stacked: boolean,
  body: string,
) {
  const measure = useCallback(() => {
    const root = rootRef.current;
    const input = bodyRef.current;
    if (!root || !input) return;
    root.removeAttribute("data-wrap");
    input.style.removeProperty("height");
    if (!quick || input.hidden) return;
    if (!stacked && input.scrollHeight > input.clientHeight + 1) root.setAttribute("data-wrap", "");
    input.style.height = `${input.scrollHeight}px`;
  }, [quick, stacked, rootRef, bodyRef]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: measure after every edit
  useLayoutEffect(measure, [measure, body]);
  // The parent layout effect attaches the host to the correct thread before this runs.
  useEffect(() => {
    const root = rootRef.current;
    const footer = root?.querySelector<HTMLElement>(".ak-compose__footer");
    if (!root || !footer) return;
    const pane = quick ? root.closest<HTMLElement>(".ak-reading") : null;
    const html = document.documentElement;
    const update = () => {
      measure();
      html.style.setProperty("--ak-compose-foot-h", `${footer.offsetHeight}px`);
      pane?.style.setProperty(
        "--ak-reply-h",
        `${root.closest("fieldset")?.offsetHeight ?? root.offsetHeight}px`,
      );
    };
    update();
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(update) : null;
    ro?.observe(root);
    ro?.observe(footer);
    return () => {
      ro?.disconnect();
      html.style.removeProperty("--ak-compose-foot-h");
      pane?.style.removeProperty("--ak-reply-h");
    };
  }, [rootRef, quick, measure]);
}
