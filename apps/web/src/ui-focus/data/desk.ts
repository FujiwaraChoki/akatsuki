// The letters being written: one draft per conversation, and one per new message. The words are in the reply store
// (packages/pilot); the desk adds who they go to, what is attached, and saves both through compose/saver.ts, on this
// device at once and at the provider after a moment. A draft nobody touched is never saved: a reply that is only
// prepared leaves nothing behind.
import { letterKey, type ReplyStore } from "@akatsuki/pilot";
import type { WorkerApi } from "../../backend/types.ts";
import type { LocalDraft } from "../../compose/model.ts";
import { DraftSaver, type SaveStatus } from "../../compose/saver.ts";
import type { KvStore } from "../../lib/kv.ts";

/** What is stored on the device: the composer's draft, and who wrote the text. */
export interface DeskDraft extends LocalDraft {
  author?: "akatsuki" | "you";
  /** What a new message was asked to say, for its subject. */
  instruction?: string;
  /** The person wrote the subject: leave it alone. */
  ownSubject?: boolean;
}

export interface Letter {
  key: string;
  draft: DeskDraft;
  /** The person had a hand in it, so it is saved. */
  touched: boolean;
  status: SaveStatus;
  conflict: boolean;
}

export interface DeskDeps {
  worker: Pick<WorkerApi, "putDraft">;
  local: KvStore<LocalDraft>;
  deviceId: string;
  html: (markdown: string) => string;
}

export const keyOf = (d: LocalDraft): string => d.threadId ?? letterKey(d.clientDraftId);

/** A letter on its way out (`Desk.take`). */
export interface Taken {
  ready: Promise<DeskDraft>;
  back: () => void;
}

type Patch = Partial<DeskDraft> | ((d: DeskDraft) => Partial<DeskDraft>);

export class Desk {
  private letters = new Map<string, Letter>();
  private savers = new Map<string, DraftSaver>();
  private listeners = new Set<() => void>();
  private stored = new Map<string, DeskDraft>();
  private deps: DeskDeps | null = null;
  private ready: Promise<void> | null = null;
  /** Letters that came back before the server confirmed it. */
  private held = new Map<string, Promise<number | null>>();

  constructor(private replies: ReplyStore) {
    replies.subscribe(() => this.follow());
  }

  /** Connects the desk to an account's worker and reads the drafts this device kept. */
  connect(deps: DeskDeps): Promise<void> {
    this.deps = deps;
    this.ready ??= deps.local
      .entries()
      .then((all) => {
        for (const [, d] of all) {
          const key = keyOf(d);
          const other = this.stored.get(key);
          if (!other || other.updatedAt < d.updatedAt) this.stored.set(key, d);
        }
      })
      .catch(() => undefined);
    return this.ready;
  }

  get = (key: string): Letter | null => this.letters.get(key) ?? null;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  /** A draft kept from before, not open yet. */
  kept(key: string): DeskDraft | null {
    return this.stored.get(key) ?? null;
  }

  private emit() {
    for (const l of [...this.listeners]) l();
  }
  private put(key: string, letter: Letter | null) {
    if (letter) this.letters.set(key, letter);
    else this.letters.delete(key);
    this.emit();
  }

  /** Puts a draft on the desk, unless one is there. A kept draft wins over a new one and brings its words. */
  open(key: string, make: () => DeskDraft): Letter {
    const open = this.letters.get(key);
    if (open) return open;
    const kept = this.stored.get(key);
    const draft = kept ?? make();
    if (kept) {
      this.stored.delete(key);
      this.replies.load(key, { text: kept.body, author: kept.author ?? "you" });
    }
    return this.place(key, draft, !!kept);
  }

  /** Puts a finished draft (adopted from the provider, reopened after Undo) on the desk with its words. */
  place(key: string, draft: DeskDraft, touched: boolean): Letter {
    this.savers.get(key)?.dispose();
    const letter: Letter = {
      key,
      draft,
      touched,
      status: draft.version > 0 ? "saved" : "idle",
      conflict: false,
    };
    if (this.deps)
      this.savers.set(
        key,
        new DraftSaver(draft, {
          ...this.deps,
          onChange: ({ status, draft: saved }) => {
            const now = this.letters.get(key);
            if (now?.draft.clientDraftId !== saved.clientDraftId) return;
            this.put(key, {
              ...now,
              status,
              conflict: status === "conflict",
              draft: { ...now.draft, version: saved.version, savedAt: saved.savedAt },
            });
          },
        }),
      );
    this.put(key, letter);
    return letter;
  }

  /** Changes fields. `system`: the app did it (a subject it guessed), which alone is no reason to save. */
  patch(key: string, patch: Patch, opts: { system?: boolean } = {}): void {
    const l = this.letters.get(key);
    if (!l) return;
    const saver = this.savers.get(key);
    const draft: DeskDraft = {
      ...l.draft,
      ...(typeof patch === "function" ? patch(l.draft) : patch),
      version: saver?.current().version ?? l.draft.version,
    };
    const touched = l.touched || !opts.system;
    this.letters.set(key, { ...l, draft, touched });
    if (touched) saver?.update(draft);
    else saver?.sync(draft);
    this.emit();
  }

  /** The words changed: they belong into the draft, and into a save once the person had a hand in them. */
  private follow() {
    for (const [key, l] of this.letters) {
      const r = this.replies.get(key);
      if (r.sent || r.status === "writing") continue;
      const mine = r.text.trim() !== "" && (r.edited || r.author === "you" || (l.touched && r.canUndo));
      if (r.text === l.draft.body && r.author === l.draft.author && (l.touched || !mine)) continue;
      this.patch(key, { body: r.text, author: r.author }, { system: !mine });
    }
  }

  /**
   * Takes a letter off the desk to send it. `ready` waits for a save on its way and keeps a copy on the device;
   * `back` puts the letter where it was, at once, also while that save is still running.
   */
  take(key: string): Taken | null {
    const l = this.letters.get(key);
    if (!l) return null;
    const saver = this.savers.get(key);
    const held = this.held.get(key);
    this.savers.delete(key);
    this.put(key, null);
    let kept = false;
    let gone: DeskDraft | null = null;
    const ready = (async () => {
      // An earlier Undo is still being confirmed: its version is the one to send on top of.
      const confirmed = await held;
      const saved = saver ? (await saver.settle()).version : l.draft.version;
      const draft = { ...l.draft, version: Math.max(saved, confirmed ?? 0) };
      if (kept) return draft;
      gone = draft;
      saver?.dispose();
      await this.deps?.local.put(draft.clientDraftId, draft).catch(() => undefined);
      return draft;
    })();
    return {
      ready,
      back: () => {
        kept = true;
        if (gone) return void this.place(key, gone, true);
        if (saver) this.savers.set(key, saver);
        this.put(key, { ...l, touched: true });
        // Settling stopped the clock of the next save: start it again.
        saver?.update({ ...l.draft, version: saver.current().version });
      },
    };
  }

  /**
   * Puts a letter back while the server is still asked to stop it. It can be read and changed at once; nothing is
   * saved until `confirmed` says which version the provider's draft has. `null`: it could not be stopped.
   */
  placeHeld(key: string, draft: DeskDraft, confirmed: Promise<number | null>): void {
    this.savers.get(key)?.dispose();
    this.savers.delete(key);
    const gate = confirmed.catch(() => null);
    this.held.set(key, gate);
    this.put(key, { key, draft, touched: true, status: "idle", conflict: false });
    void gate.then((version) => {
      if (this.held.get(key) !== gate) return;
      this.held.delete(key);
      const now = this.letters.get(key);
      if (version === null || !now) return;
      const { body, ...was } = draft;
      const { body: next, ...is } = now.draft;
      const changed = body !== next || JSON.stringify(was) !== JSON.stringify(is);
      this.place(key, { ...now.draft, version }, true);
      if (changed) this.patch(key, {});
    });
  }

  /** Throws a letter away. Returns it, so that Undo can put it back; `forget` it once that is over. */
  remove(key: string): DeskDraft | null {
    const l = this.letters.get(key);
    if (!l) return null;
    const version = this.savers.get(key)?.current().version ?? l.draft.version;
    this.savers.get(key)?.dispose();
    this.savers.delete(key);
    this.put(key, null);
    void this.deps?.local.delete(l.draft.clientDraftId).catch(() => undefined);
    return { ...l.draft, version };
  }

  /** The other device's copy, or this one: see compose/saver.ts. */
  keepMine(key: string): void {
    void this.savers.get(key)?.keepMine();
  }
  replaceWith(key: string, draft: DeskDraft): void {
    const l = this.letters.get(key);
    if (!l) return;
    this.replies.load(key, { text: draft.body, author: "you" });
    this.letters.set(key, { ...l, draft: { ...draft, author: "you" }, touched: true });
    this.savers.get(key)?.replace(draft);
    this.emit();
  }
  retry(key: string): void {
    void this.savers.get(key)?.retry();
  }

  /** The page closes: what was typed in the last moment reaches the device. */
  flush(): void {
    for (const [key, l] of this.letters) if (l.touched) void this.savers.get(key)?.writeLocal();
  }

  /** Drafts only this device has: written offline, or in the last seconds. Newest first. */
  here(): DeskDraft[] {
    const open = this.all().map((l) => l.draft);
    const known = new Set(open.map((d) => d.clientDraftId));
    return [...open, ...[...this.stored.values()].filter((d) => !known.has(d.clientDraftId))]
      .filter((d) => d.version === 0 && (d.body.trim() || d.subject || d.to.length > 0))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  /**
   * New messages the provider already has a draft of, but whose row may take a while to come back with the mail.
   * Until it does, a letter that was just closed must not look lost. A row with the same subject is that draft.
   */
  onTheWay(rows: readonly { accountId: string; subject: string }[]): DeskDraft[] {
    return this.all()
      .map((l) => l.draft)
      .filter(
        (d) =>
          d.version > 0 &&
          d.mode === "new" &&
          !rows.some((r) => r.accountId === d.accountId && r.subject === d.subject),
      );
  }

  /** Every letter being written, newest first (new messages and replies). */
  all(): Letter[] {
    return [...this.letters.values()].filter((l) => l.touched);
  }

  reset(): void {
    for (const s of this.savers.values()) s.dispose();
    this.savers.clear();
    this.letters.clear();
    this.stored.clear();
    this.held.clear();
    this.deps = null;
    this.ready = null;
    this.emit();
  }
}
