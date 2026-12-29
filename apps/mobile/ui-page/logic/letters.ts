// Every letter being written: the reply of each conversation (key: the thread id) and new letters (`letterKey(id)`).
// The words live in the reply store of @akatsuki/pilot; this keeps what surrounds them (recipients, subject, files,
// From), stores both on this phone and at the provider, and hands the whole to the send path. No React, no network of
// its own: `deps` brings them, so that the rules below are tested in Node.
//
// - Nothing is saved until the person did something: opening a conversation leaves no draft behind.
// - What was typed is on this phone within a moment, at the provider two seconds after the last change, and back on
//   screen the next time the conversation opens.
// - After Send the letter waits here until it has left: Undo, or a failure, brings back every word.
import type { ReplyState, ReplyStore } from "@akatsuki/pilot";
import { sendProblem } from "@akatsuki/pilot";
import {
  AUTOSAVE_MS,
  type ComposeState,
  commitPending,
  draftSignature,
  isBlank,
  validateCompose,
} from "../../src/vm/compose.ts";

export interface SavedLetter {
  state: ComposeState;
  author: ReplyState["author"];
}

export interface LettersDeps {
  replies: ReplyStore;
  /** The provider draft; resolves to its new version. A conflict rejects with `{ version }`. */
  saveRemote(state: ComposeState): Promise<number>;
  saveLocal(key: string, letter: SavedLetter): Promise<void>;
  loadLocal(key: string): Promise<SavedLetter | null>;
  dropLocal(key: string): Promise<void>;
  dropRemote(state: ComposeState): void;
}

export const LOCAL_SAVE_MS = 400;
export const DISCARD_MS = 8000;

export interface Leaving {
  letter: ComposeState;
  /** The letter once a save under way is over: sent on an older version, the provider would refuse it. */
  ready(): Promise<ComposeState>;
  settle(result: "sent" | "back"): void;
}

export interface Letters {
  get(key: string): ComposeState | null;
  subscribe(listener: () => void): () => void;
  /**
   * The letter of `key`: the one on screen, else the one stored on this phone, else `make()`. Resolves to true when
   * something the person wrote earlier came back.
   */
  open(key: string, make: () => ComposeState | Promise<ComposeState>): Promise<boolean>;
  /** Recipients, subject, files, From. */
  change(key: string, change: (state: ComposeState) => ComposeState): void;
  /** The letter with its words, as it would be sent now. */
  whole(key: string): ComposeState | null;
  /** Why it cannot be sent, as a sentence, or null. */
  problem(key: string): string | null;
  /** Saves now what still waits (the conversation closes, the app goes to the background). */
  flush(key: string): Promise<void>;
  /** Puts the letter in the bin. Until `DISCARD_MS` have passed the result brings back every word; then it is gone. */
  discard(key: string): () => void;
  /** Takes the letter off the screen. `settle` says how it ended. */
  leave(key: string): Leaving | null;
  /** Something the person did is in it. */
  touched(key: string): boolean;
  /** Forgets every letter on screen, saving nothing (sign-out: the phone was wiped). */
  clear(): void;
}

interface Entry {
  state: ComposeState;
  touched: boolean;
  savedSig: string;
  local?: ReturnType<typeof setTimeout>;
  remote?: ReturnType<typeof setTimeout>;
  saving: Promise<void> | null;
  stop: () => void;
}

/** The person had a hand in these words; a reply that was only prepared is not a draft. */
const handled = (r: ReplyState): boolean =>
  !r.sent &&
  r.text.trim() !== "" &&
  (r.edited || r.author === "you" || (r.canUndo && r.instruction === null) || (r.chosen ?? 0) > 0);

export function createLetters(deps: LettersDeps): Letters {
  const { replies } = deps;
  const entries = new Map<string, Entry>();
  const listeners = new Set<() => void>();
  const emit = () => {
    for (const l of [...listeners]) l();
  };

  const whole = (key: string): ComposeState | null => {
    const e = entries.get(key);
    return e ? { ...e.state, text: replies.get(key).text } : null;
  };

  const storeLocal = async (key: string, e: Entry) => {
    clearTimeout(e.local);
    e.local = undefined;
    const state = whole(key);
    if (state && !isBlank(state)) await deps.saveLocal(key, { state, author: replies.get(key).author });
  };

  const storeRemote = async (key: string, e: Entry): Promise<void> => {
    clearTimeout(e.remote);
    e.remote = undefined;
    // One version at a time: the next one waits for this one's number.
    if (e.saving) {
      await e.saving;
      if (entries.get(key) !== e) return;
    }
    const state = whole(key);
    if (!state?.accountId || !state.identityEmail || isBlank(state)) return;
    const sig = draftSignature(state);
    if (sig === e.savedSig) return;
    const save = async (again: boolean): Promise<void> => {
      try {
        const version = await deps.saveRemote({ ...state, baseVersion: e.state.baseVersion });
        e.savedSig = sig;
        e.state = { ...e.state, baseVersion: version };
      } catch (err) {
        // The draft moved on meanwhile (another device, or a send that was taken back): these words go over it (D-336).
        const version = (err as { version?: unknown } | null)?.version;
        if (typeof version !== "number") return;
        e.state = { ...e.state, baseVersion: version };
        if (again) await save(false);
      }
    };
    e.saving = save(true).finally(() => {
      e.saving = null;
    });
    await e.saving;
  };

  const schedule = (key: string, e: Entry) => {
    e.touched = true;
    if (!e.local) e.local = setTimeout(() => void storeLocal(key, e).catch(() => {}), LOCAL_SAVE_MS);
    clearTimeout(e.remote);
    e.remote = setTimeout(() => void storeRemote(key, e), AUTOSAVE_MS);
  };

  const put = (key: string, state: ComposeState, touched: boolean): Entry => {
    let last = replies.get(key).text;
    const stop = replies.subscribe(() => {
      const r = replies.get(key);
      if (r.text === last || r.instruction !== null) return;
      last = r.text;
      const e = entries.get(key);
      if (e && (handled(r) || e.touched)) schedule(key, e);
    });
    const e: Entry = { state, touched, savedSig: "", saving: null, stop };
    entries.set(key, e);
    return e;
  };

  const remove = (key: string) => {
    const e = entries.get(key);
    if (!e) return;
    clearTimeout(e.local);
    clearTimeout(e.remote);
    e.stop();
    entries.delete(key);
  };

  return {
    get: (key) => entries.get(key)?.state ?? null,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async open(key, make) {
      if (entries.has(key)) return false;
      const saved = await deps.loadLocal(key).catch(() => null);
      if (entries.has(key)) return false;
      if (saved && !isBlank(saved.state)) {
        put(key, saved.state, true);
        if (saved.state.text.trim() && !replies.get(key).edited)
          replies.load(key, { text: saved.state.text, author: saved.author });
        emit();
        return true;
      }
      const made = await make();
      if (entries.has(key)) return false;
      put(key, made, false);
      emit();
      return false;
    },
    change(key, change) {
      const e = entries.get(key);
      if (!e) return;
      const next = change(e.state);
      if (next === e.state) return;
      e.state = next;
      schedule(key, e);
      emit();
    },
    whole,
    problem(key) {
      const words = sendProblem(replies.get(key));
      const state = whole(key);
      if (!state) return "This letter is still loading.";
      const files = (state.attachments ?? []).length > 0;
      // A file, or a letter that is passed on, may travel without words.
      const bare = files || state.kind === "forward";
      if (words && !(bare && !state.text.trim() && replies.get(key).status !== "writing")) return words;
      return validateCompose(state).errors[0] ?? null;
    },
    async flush(key) {
      const e = entries.get(key);
      if (!e?.touched) return;
      await storeLocal(key, e).catch(() => {});
      await storeRemote(key, e);
    },
    discard(key) {
      const e = entries.get(key);
      const state = whole(key);
      const { author } = replies.get(key);
      remove(key);
      replies.discard(key);
      emit();
      const gone = setTimeout(() => {
        // Another letter may stand under this key by now: that one is not to be thrown away.
        if (!entries.get(key)?.touched) void deps.dropLocal(key).catch(() => {});
        if (
          state &&
          (e?.state.baseVersion ?? 0) > 0 &&
          entries.get(key)?.state.clientDraftId !== state.clientDraftId
        )
          deps.dropRemote(state);
      }, DISCARD_MS);
      return () => {
        clearTimeout(gone);
        if (!state || entries.get(key)?.touched) return;
        remove(key);
        put(key, state, true);
        replies.load(key, { text: state.text, author });
        emit();
      };
    },
    leave(key) {
      const e = entries.get(key);
      const text = whole(key);
      if (!e || !text) return null;
      // An address that was typed and not confirmed belongs to the letter.
      const letter = (["to", "cc", "bcc"] as const).reduce(commitPending, text);
      const author = replies.get(key).author;
      // On this phone until it has left, whatever happens to the app meanwhile.
      void deps.saveLocal(key, { state: letter, author }).catch(() => {});
      remove(key);
      replies.sent(key);
      emit();
      let ended = false;
      return {
        letter,
        async ready() {
          await e.saving;
          return { ...letter, baseVersion: e.state.baseVersion };
        },
        settle(result) {
          if (ended) return;
          ended = true;
          if (result === "sent") {
            void deps.dropLocal(key).catch(() => {});
            return;
          }
          // Whatever was started in the meantime gives way to the words that came back.
          remove(key);
          if (!replies.restore(key)) replies.load(key, { text: letter.text, author });
          const back = put(key, { ...letter, baseVersion: e.state.baseVersion }, true);
          emit();
          void storeRemote(key, back);
        },
      };
    },
    touched: (key) => entries.get(key)?.touched ?? false,
    clear() {
      for (const key of [...entries.keys()]) remove(key);
      emit();
    },
  };
}
