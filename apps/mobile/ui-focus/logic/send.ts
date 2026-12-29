// Send, from the paper to the queue. It holds what must not go out yet and says why; once it lets go, the text can
// always come back: Undo and a failed send both put the reply on the paper again, word for word.
import { findBlanks, type ReplyStore, sendProblem } from "@akatsuki/pilot";
import type { SendOptions, SendResult } from "../../src/state/sendQueue";
import { type ComposeState, validateCompose } from "../../src/vm/compose";
import type { Letters } from "./letters";

/** Why a letter does not go out yet. `blank`: fill it in; `writing`, `text`, `letter`, `offline`: the sentence says it. */
export interface Hold {
  kind: "blank" | "writing" | "text" | "letter" | "offline";
  sentence: string;
}

export function holdOf(
  replies: Pick<ReplyStore, "get">,
  letters: Pick<Letters, "complete">,
  key: string,
  online = true,
): Hold | null {
  const r = replies.get(key);
  const problem = sendProblem(r);
  // A forwarded message says something even without a word of one's own.
  const bare = !r.text.trim() && r.status !== "writing" && !!letters.complete(key)?.forwardOfMessageId;
  if (problem && !bare) {
    if (r.status === "writing") return { kind: "writing", sentence: problem };
    if (r.author === "akatsuki" && r.text.trim() && findBlanks(r.text).length > 0)
      return { kind: "blank", sentence: problem };
    return { kind: "text", sentence: problem };
  }
  const state = letters.complete(key);
  if (!state) return { kind: "letter", sentence: "The conversation is still loading." };
  const wrong = validateCompose(state).errors[0];
  if (wrong) return { kind: "letter", sentence: wrong };
  if (!online) return { kind: "offline", sentence: "No connection. Your text is saved on this device." };
  return null;
}

export interface SendDeps {
  replies: ReplyStore;
  letters: Letters;
  start(
    state: ComposeState,
    opts: Pick<SendOptions, "onReopen" | "onOutcome" | "onPhase" | "sendAt" | "baseVersion">,
  ): {
    undo: () => void;
  };
}

export interface SendHooks {
  online?: boolean;
  sendAt?: number;
  onPhase?: SendOptions["onPhase"];
  /** The message left the paper: move on. */
  onGone?: () => void;
  /** It is back on the paper, after Undo or because it could not be sent. */
  onBack?: (why: "undone" | "failed") => void;
  onSent?: () => void;
  /** The person asked to see a message that failed. */
  onOpen?: () => void;
}

/** Sends the letter for `key`, or returns what holds it. */
export function sendLetter(
  deps: SendDeps,
  key: string,
  hooks: SendHooks = {},
): { hold: Hold; undo?: undefined } | { hold: null; undo: () => void } {
  const { replies, letters } = deps;
  const hold = holdOf(replies, letters, key, hooks.online);
  if (hold) return { hold };
  const state = letters.complete(key)!;
  let back = false;
  const bringBack = (why: "undone" | "failed") => {
    if (back) return;
    back = true;
    // The person may have started another answer in this conversation meanwhile: that one is not overwritten.
    const r = replies.get(key);
    if (r.sent || !r.text.trim() || r.stance !== null) {
      if (!replies.restore(key)) replies.load(key, { text: state.text, author: "you" });
      letters.restore(key, state);
    }
    hooks.onBack?.(why);
  };
  const handle = deps.start(state, {
    ...(hooks.sendAt !== undefined && { sendAt: hooks.sendAt }),
    onPhase: hooks.onPhase,
    baseVersion: () => letters.version(state),
    onReopen: () => (back ? hooks.onOpen?.() : bringBack("undone")),
    onOutcome: (result: SendResult) => {
      if (result === "sent") hooks.onSent?.();
      else if (result === "failed") bringBack("failed");
    },
  });
  replies.sent(key);
  letters.sent(key);
  hooks.onGone?.();
  return { hold: null, undo: handle.undo };
}
