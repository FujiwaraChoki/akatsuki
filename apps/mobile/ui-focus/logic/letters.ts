// What travels with a reply besides its text (who it goes to, from whom, files, the draft at the provider), and the
// promise that typed text is never lost. The text itself lives in the reply store of @akatsuki/pilot; this store
// listens to it and saves whatever the person had a hand in: first on this device, then as a provider draft.
// A reply nobody touched is not saved: it can be written again, and drafts nobody asked for do not belong in Drafts.
import { type Author, createStore, type ReplyStore, type Store } from "@akatsuki/pilot";
import {
  attachmentsOf,
  type ComposeState,
  commitPending,
  draftSignature,
  isBlank,
} from "../../src/vm/compose";

export interface Letter {
  key: string;
  /** Everything but the text, which is filled in by `complete`. */
  compose: ComposeState;
  /** The person changed a recipient, the subject, the sender or a file. */
  touched: boolean;
}

/** A letter as it is kept on this device. */
export interface Saved {
  compose: ComposeState;
  author: Author;
  /** When it was kept. */
  at?: number;
}

export interface LetterDeps {
  replies: ReplyStore;
  storage: {
    get(key: string): Promise<Saved | null>;
    set(key: string, value: Saved): Promise<void>;
    remove(key: string): Promise<void>;
  };
  /** Saves the draft at the provider; resolves to its new version. */
  putDraft(state: ComposeState): Promise<{ version: number }>;
  /** The version the provider has, when `putDraft` failed because another device saved first; else null. */
  conflictVersion(error: unknown): number | null;
  discardDraft(clientDraftId: string): Promise<unknown>;
  /** The version the provider has now, 0 when it has none. */
  currentVersion(clientDraftId: string): Promise<number>;
  localMs?: number;
  remoteMs?: number;
}

export interface Letters {
  store: Store<ReadonlyMap<string, Letter>>;
  get(key: string): Letter | undefined;
  /** Starts the letter for a key, and brings back what was typed for it earlier on this device. */
  open(key: string, compose: ComposeState): void;
  /** A change by the person (`by: "app"` for what the app fills in itself). */
  update(key: string, change: (s: ComposeState) => ComposeState, by?: "person" | "app"): void;
  /** The message as it would go out now, with the text from the reply store. */
  complete(key: string): ComposeState | null;
  /** The version to send on: waits for a save under way, and asks when a send was taken back. */
  version(state: ComposeState): Promise<number>;
  /** Saves now whatever still waits (the app goes to the background, a screen closes). */
  flush(): Promise<void>;
  /** The message left: nothing of it is kept on this device any more. */
  sent(key: string): void;
  /** Takes the letter back after an undone or failed send. */
  restore(key: string, state: ComposeState): void;
  /** Puts a draft that exists elsewhere (another device, the provider) on this one, as it was saved there. */
  take(key: string, state: ComposeState): void;
  discard(key: string): void;
  clear(): void;
}

export const savedKey = (key: string) => `focus:letter:${key}`;

export function createLetters(deps: LetterDeps): Letters {
  const { replies, storage } = deps;
  const store = createStore<ReadonlyMap<string, Letter>>(new Map());
  const localTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const remoteTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** The last text and head seen per letter, to notice changes. */
  const seen = new Map<string, string>();
  const savedLocal = new Set<string>();
  const savedRemote = new Map<string, string>();
  const syncing = new Map<string, Promise<unknown>>();
  /** By draft, because a letter that was sent is no longer in the store. */
  const versions = new Map<string, number>();
  /** Drafts whose send was undone or failed: the provider counted that as a version. */
  const stale = new Set<string>();

  const put = (key: string, letter: Letter | null) =>
    store.set((m) => {
      const next = new Map(m);
      if (letter) next.set(key, letter);
      else next.delete(key);
      return next;
    });

  const complete = (key: string): ComposeState | null => {
    const letter = store.get().get(key);
    return letter ? { ...letter.compose, text: replies.get(key).text } : null;
  };

  /** Whether the person had a hand in this letter. */
  const theirs = (key: string): boolean => {
    const r = replies.get(key);
    if (r.status === "writing" || r.sent) return false;
    return !!store.get().get(key)?.touched || (r.stance === null && r.text.trim() !== "");
  };

  const cancel = (key: string) => {
    for (const timers of [localTimers, remoteTimers]) {
      clearTimeout(timers.get(key));
      timers.delete(key);
    }
  };

  async function saveLocal(key: string) {
    clearTimeout(localTimers.get(key));
    localTimers.delete(key);
    const state = complete(key);
    if (!state || !theirs(key)) return;
    savedLocal.add(key);
    await storage
      .set(savedKey(key), { compose: state, author: replies.get(key).author, at: Date.now() })
      .catch(() => {});
  }

  async function saveRemote(key: string): Promise<void> {
    clearTimeout(remoteTimers.get(key));
    remoteTimers.delete(key);
    const state = complete(key);
    if (!state || !theirs(key) || isBlank(state) || !state.accountId || !state.identityEmail) return;
    const signature = draftSignature(state);
    if (savedRemote.get(key) === signature) return;
    if (syncing.has(key)) return wait(key, "remote");
    const put = version(state).then((baseVersion) => deps.putDraft({ ...state, baseVersion }));
    syncing.set(key, put);
    try {
      const { version } = await put;
      savedRemote.set(key, signature);
      withVersion(key, state.clientDraftId, version);
    } catch (error) {
      // Another device saved this draft meanwhile: the text on this screen wins, on top of the other version.
      const version = deps.conflictVersion(error);
      if (version !== null) {
        withVersion(key, state.clientDraftId, version);
        wait(key, "remote");
      }
    } finally {
      syncing.delete(key);
    }
  }

  async function version(state: ComposeState): Promise<number> {
    const id = state.clientDraftId;
    if (stale.has(id)) {
      const now = await deps.currentVersion(id);
      versions.set(id, now);
      stale.delete(id);
    }
    return versions.get(id) ?? state.baseVersion;
  }

  const withVersion = (key: string, clientDraftId: string, version: number) => {
    versions.set(clientDraftId, version);
    const letter = store.get().get(key);
    if (letter) put(key, { ...letter, compose: { ...letter.compose, baseVersion: version } });
  };

  function wait(key: string, where: "local" | "remote") {
    const [timers, ms, save] =
      where === "local"
        ? ([localTimers, deps.localMs ?? 250, saveLocal] as const)
        : ([remoteTimers, deps.remoteMs ?? 2000, saveRemote] as const);
    clearTimeout(timers.get(key));
    timers.set(
      key,
      setTimeout(() => void save(key), ms),
    );
  }

  function changed(key: string) {
    const state = complete(key);
    if (!state) return;
    const now = draftSignature(state);
    if (seen.get(key) === now) return;
    seen.set(key, now);
    if (!theirs(key)) {
      // Everything was deleted again: the old copy must not come back at the next start.
      if (savedLocal.delete(key) && !replies.get(key).text.trim()) {
        cancel(key);
        void storage.remove(savedKey(key)).catch(() => {});
      }
      return;
    }
    wait(key, "local");
    wait(key, "remote");
  }

  replies.subscribe(() => {
    for (const key of store.get().keys()) changed(key);
  });

  return {
    store,
    get: (key) => store.get().get(key),
    open(key, compose) {
      const before = store.get().get(key);
      if (before) {
        // A newer message in the conversation moves what the reply answers; what the person set stays.
        if (before.compose.inReplyToMessageId !== compose.inReplyToMessageId && !before.touched)
          put(key, {
            ...before,
            compose: {
              ...compose,
              clientDraftId: before.compose.clientDraftId,
              baseVersion: before.compose.baseVersion,
            },
          });
        return;
      }
      put(key, { key, compose, touched: false });
      void storage
        .get(savedKey(key))
        .catch(() => null)
        .then((saved) => {
          const letter = store.get().get(key);
          if (!saved || !letter || theirs(key)) return;
          savedLocal.add(key);
          // An upload does not survive the end of the app.
          const attachments = attachmentsOf(saved.compose).map((a) =>
            a.status === "uploading" ? { ...a, status: "error" as const, error: "Upload stopped." } : a,
          );
          put(key, { key, compose: { ...saved.compose, attachments }, touched: true });
          if (saved.compose.text.trim())
            replies.load(key, { text: saved.compose.text, author: saved.author });
        });
    },
    update(key, change, by = "person") {
      const letter = store.get().get(key);
      if (!letter) return;
      const compose = change(letter.compose);
      if (compose === letter.compose) return;
      put(key, { ...letter, compose, touched: letter.touched || by === "person" });
      changed(key);
    },
    complete(key) {
      let state = complete(key);
      if (state) for (const f of ["to", "cc", "bcc"] as const) state = commitPending(state, f);
      return state;
    },
    async version(state) {
      // Whatever is being saved for this draft has to be over: the provider counts one version after the other.
      for (const [key, put] of syncing)
        if ((store.get().get(key)?.compose.clientDraftId ?? state.clientDraftId) === state.clientDraftId)
          await put.catch(() => {});
      return version(state);
    },
    async flush() {
      const local = [...localTimers.keys()];
      const remote = [...remoteTimers.keys()];
      await Promise.all(local.map(saveLocal));
      await Promise.all(remote.map(saveRemote));
    },
    sent(key) {
      cancel(key);
      seen.delete(key);
      savedRemote.delete(key);
      put(key, null);
      savedLocal.delete(key);
      void storage.remove(savedKey(key)).catch(() => {});
    },
    restore(key, state) {
      stale.add(state.clientDraftId);
      put(key, { key, compose: state, touched: true });
      seen.delete(key);
      changed(key);
    },
    take(key, state) {
      cancel(key);
      versions.set(state.clientDraftId, state.baseVersion);
      put(key, { key, compose: state, touched: true });
      // Nothing is new yet, so nothing is saved until the person changes something.
      const now = draftSignature(state);
      seen.set(key, now);
      savedRemote.set(key, now);
      replies.load(key, { text: state.text, author: "you" });
    },
    discard(key) {
      const letter = store.get().get(key);
      cancel(key);
      seen.delete(key);
      savedRemote.delete(key);
      savedLocal.delete(key);
      put(key, null);
      void storage.remove(savedKey(key)).catch(() => {});
      if (letter && letter.compose.baseVersion > 0)
        void deps.discardDraft(letter.compose.clientDraftId).catch(() => {});
    },
    clear() {
      for (const key of [...localTimers.keys(), ...remoteTimers.keys()]) cancel(key);
      seen.clear();
      savedRemote.clear();
      savedLocal.clear();
      versions.clear();
      stale.clear();
      store.set(new Map());
    },
  };
}
