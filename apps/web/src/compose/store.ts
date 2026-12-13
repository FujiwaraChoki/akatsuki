// Composer state shared by the overlay, the shortcuts (c, r, a, f, z) and the palette: which draft is open,
// whether the composer owns the keyboard, replies waiting for their thread, and sends inside their undo window.
import { useSyncExternalStore } from "react";
import { notifyExtensions } from "../app/extensions.ts";
import type { ThreadId } from "../backend/types.ts";
import type { LocalDraft } from "./model.ts";

export interface PendingSend {
  clientSendId: string;
  draft: LocalDraft;
  kind: "undo" | "later";
  sendAt: number;
  /** Undo is offered until this instant (the undo window, or 10 s after scheduling a later send). */
  undoUntil: number;
}

export interface ComposerState {
  draft: LocalDraft | null;
  /** Bumped when another draft replaces the open one (the editor remounts). */
  session: number;
  /** Focus is inside the composer: its keys (compose scope) win over the mail list's. */
  focused: boolean;
  /** A reply, reply-all or forward waiting for its thread to load. `inline`: open it inside Home's item. */
  pending: {
    threadId: ThreadId;
    mode: "reply" | "reply_all" | "forward";
    body?: string;
    inline?: boolean;
  } | null;
  /**
   * The thread whose Home item shows the open draft inline (D-140), or null when the draft is in the regular
   * composer. "Open in composer" (`compose.expand`) clears it; the editor keeps its state either way.
   */
  inline: ThreadId | null;
  /** Where Home wants the inline composer (the selected item's slot). */
  slot: HTMLElement | null;
  /** Only the thread a draft belongs to may host its quick bar. */
  replySlot: { threadId: ThreadId; element: HTMLElement } | null;
  expanded: boolean;
  minimized: boolean;
  /** A new message waiting for the accounts to load (deep link, `c` on a cold start). */
  pendingNew: { to?: string; subject?: string; body?: string } | null;
  sends: PendingSend[];
  /** One-shot requests to the open composer (insert text from an AI reply, open the snippet picker). */
  request: {
    kind:
      | "snippet"
      | "ai_write"
      | "manual"
      | "dictate_prompt"
      | "send_later"
      | "insert"
      | "recipients"
      | "more"
      | "attach"
      | "reply"
      | "reply_all"
      | "forward";
    text?: string;
    seq: number;
  } | null;
}

let state: ComposerState = {
  draft: null,
  session: 0,
  focused: false,
  pending: null,
  pendingNew: null,
  sends: [],
  request: null,
  inline: null,
  slot: null,
  replySlot: null,
  expanded: false,
  minimized: false,
};
const listeners = new Set<() => void>();
type SendListener = (send: PendingSend, state: "sent" | "scheduled") => void;
const sendListeners = new Set<SendListener>();
let seq = 0;

function set(patch: Partial<ComposerState>) {
  state = { ...state, ...patch };
  for (const l of [...listeners]) l();
  // The mail shell re-reads extension commands (compose shortcuts, scopes) on change.
  notifyExtensions();
}

export const composer = {
  get: () => state,
  subscribe(cb: () => void) {
    listeners.add(cb);
    return () => {
      listeners.delete(cb);
    };
  },
  open(draft: LocalDraft) {
    const inline = state.pending?.inline && draft.threadId ? (draft.threadId as ThreadId) : null;
    set({
      draft,
      expanded: false,
      minimized: false,
      session: state.session + 1,
      pending: null,
      pendingNew: null,
      request: null,
      inline,
    });
  },
  /** Keeps the open draft object in sync with the editor (no remount). */
  update(draft: LocalDraft) {
    if (state.draft?.clientDraftId === draft.clientDraftId) state = { ...state, draft };
  },
  close() {
    set({ draft: null, expanded: false, minimized: false, focused: false, request: null, inline: null });
  },
  requestReply(
    threadId: ThreadId,
    mode: "reply" | "reply_all" | "forward",
    body?: string,
    opts: { inline?: boolean } = {},
  ) {
    if (body === undefined && state.draft?.threadId === threadId && state.draft.mode !== "new") {
      composer.ask(mode);
      return;
    }
    set({
      pending: { threadId, mode, ...(body !== undefined && { body }), ...(opts.inline && { inline: true }) },
    });
  },
  /** Moves an inline draft into the regular composer (the editor is not remounted). */
  expand() {
    set({ inline: null, expanded: !state.expanded, minimized: false });
  },
  minimize() {
    set({ minimized: true, focused: false });
  },
  restore() {
    if (state.minimized) set({ minimized: false });
  },
  setReplySlot(replySlot: ComposerState["replySlot"]) {
    set({ replySlot });
  },
  setSlot(slot: HTMLElement | null) {
    if (state.slot !== slot) set({ slot });
  },
  requestNew(p: { to?: string; subject?: string; body?: string } = {}) {
    set({ pendingNew: p });
  },
  clearPending() {
    set({ pending: null, pendingNew: null });
  },
  setFocused(focused: boolean) {
    if (state.focused !== focused) set({ focused });
  },
  ask(kind: NonNullable<ComposerState["request"]>["kind"], text?: string) {
    set({ minimized: false, request: { kind, seq: ++seq, ...(text !== undefined && { text }) } });
  },
  addSend(s: PendingSend) {
    set({ sends: [...state.sends.filter((x) => x.clientSendId !== s.clientSendId), s] });
  },
  /** A confirmed reply can outlive the undo window. Publish it once without keeping the draft. */
  onSendConfirmed(listener: SendListener) {
    sendListeners.add(listener);
    return () => {
      sendListeners.delete(listener);
    };
  },
  confirmSend(send: PendingSend, outcome: "sent" | "scheduled") {
    for (const listener of [...sendListeners]) listener(send, outcome);
  },
  removeSend(clientSendId: string) {
    if (state.sends.some((s) => s.clientSendId === clientSendId))
      set({ sends: state.sends.filter((s) => s.clientSendId !== clientSendId) });
  },
  /** The newest send that can still be undone. */
  undoable(now = Date.now()): PendingSend | null {
    const live = state.sends.filter((s) => s.undoUntil > now);
    return live.length ? live[live.length - 1]! : null;
  },
  /** Test seam. */
  reset() {
    state = {
      draft: null,
      session: 0,
      focused: false,
      pending: null,
      pendingNew: null,
      sends: [],
      request: null,
      inline: null,
      slot: null,
      replySlot: null,
      expanded: false,
      minimized: false,
    };
    for (const l of [...listeners]) l();
  },
};

export function useComposer(): ComposerState {
  return useSyncExternalStore(composer.subscribe, composer.get, composer.get);
}
