// The reply on every conversation, already written. One store, keyed by thread id (or any key for a new
// message), holds what the sheet shows: the text, the three stances, the versions behind it, and whether
// Akatsuki or the person is writing. Rules it guarantees:
// - text the person has touched is never overwritten by a brief that streams in or runs again, and what they typed
//   into another stance, or before an undo, stays reachable with `undo`;
// - a revision that fails, is stopped, or is overtaken by a newer one leaves the text as it was;
// - "Write it myself" and "Let Akatsuki write it" switch between two texts, and neither is lost.
import type { BriefState } from "@akatsuki/ai";
import { finishSignOff } from "@akatsuki/ai/sender";
import type { AaspEvent } from "@akatsuki/wire/aasp";
import { type BlankOptions, findBlanks, missingSentence } from "./blanks.ts";

export type Author = "akatsuki" | "you";
export type ReplyStatus = "writing" | "ready" | "error" | "off";

export interface Stance {
  /** 1 to 4 words: "Accept", "Ask for a new date". */
  label: string;
  body: string;
}

export interface ReplyError {
  code: string;
  message: string;
  retryable: boolean;
}

export interface ReplyState {
  author: Author;
  /** `off`: Akatsuki does not write here (no consent, turned off, no key). The text is still editable. */
  status: ReplyStatus;
  stances: readonly Stance[];
  /** Index of the stance the text came from. */
  chosen: number | null;
  /** The stance's label while the text is still exactly that stance: safe to say "You told Ravi yes." */
  stance: string | null;
  text: string;
  /** The person typed into the text on screen. */
  edited: boolean;
  /** While a revision runs: what was asked for, and the text it started from. */
  instruction: string | null;
  previous: string | null;
  canUndo: boolean;
  canRedo: boolean;
  /** There is an Akatsuki text (or one is being written) to go back to: show "Let Akatsuki write it". */
  hasAkatsuki: boolean;
  /** Set on `status: "error"`. After a failed revision the text is still there, as it was before it. */
  error: ReplyError | null;
  /** The last message was sent from here; the text is empty until something new arrives. */
  sent: boolean;
}

/** Runs the `write` feature. `draft` is the text to change ("" when there is none yet). */
export type WriteRun = (signal: AbortSignal, draft: string) => AsyncIterable<AaspEvent>;

/** `failed` and `stopped` restored the text; `replaced` means a newer revision or an edit took over. */
export type ReviseResult = "done" | "failed" | "stopped" | "replaced";

export interface ReplyStore {
  /** The same object until something changes. An unknown key reads as `off` and empty. */
  get(key: string): ReplyState;
  subscribe(listener: () => void): () => void;
  /** Something is about to be written for this key: shows `writing` before the first `seed`. */
  begin(key: string): void;
  /**
   * Feeds the thread brief as it streams (`briefStore.get(threadId, stamp)`; `idle` is ignored). Safe to call on
   * every change. A new `stamp` (a newer message) replaces a text nobody touched. `sender` is the profile name,
   * for a sign-off the model left open.
   */
  seed(key: string, stamp: string, state: BriefState, options?: { sender?: string }): void;
  /** Akatsuki cannot write here. Text that exists stays. */
  turnOff(key: string): void;
  /** Puts a stance's text on the sheet, or the person's edited version of it. Undo goes back. */
  choose(key: string, index: number): void;
  /** The person typed. Call it for input only; the same text again is ignored. */
  edit(key: string, text: string): void;
  /** Changes the text by instruction, or writes it when there is none. Streams; the newest call wins. */
  revise(
    key: string,
    instruction: string,
    run: WriteRun,
    options?: { sender?: string },
  ): Promise<ReviseResult>;
  /** Runs the last failed revision again. Null when the error was the brief's: retry that in its own store. */
  retry(key: string): Promise<ReviseResult> | null;
  /** Stops a running revision and puts the text back. */
  stop(key: string): void;
  undo(key: string): void;
  redo(key: string): void;
  /** A clean manual editor (or the manual text from before). Akatsuki's text is kept. */
  writeMyself(key: string): void;
  letAkatsukiWrite(key: string): void;
  /** Opens a draft saved earlier. */
  load(key: string, draft: { text: string; author: Author }): void;
  /** The message left. The same brief will not fill the reply again; `restore` (undo send) brings it back. */
  sent(key: string): void;
  /** Throws the reply away; seeding again shows the prepared one. `restore` brings back what was thrown away. */
  discard(key: string): void;
  /** Undoes `sent` or `discard`. What was typed since then is one `undo` away. */
  restore(key: string): boolean;
  /** Stops everything and forgets it (sign-out). */
  clear(): void;
}

interface Version {
  text: string;
  /** `written` is a stance, `revised` came from an instruction; `edit` and `yours` hold the person's words. */
  kind: "written" | "revised" | "edit" | "yours";
  chosen: number | null;
}

/** One author's text with its history. Never mutated: snapshots are how a revision is taken back. */
interface Side {
  versions: readonly Version[];
  at: number;
}

interface Entry {
  author: Author;
  /** The person decided who writes (pressed a button or typed): a brief no longer switches it. */
  decided: boolean;
  /** Akatsuki cannot write here, or nothing asked it to yet. */
  off: boolean;
  /** Where the thread brief is. */
  brief: "none" | "writing" | "ready" | "error";
  stamp: string | null;
  stances: readonly Stance[];
  /** The `stamp` that `akatsuki` and `kept` belong to: behind `stamp` while a revision runs. */
  textStamp: string | null;
  /** The person's edited stance texts, by index. */
  kept: Readonly<Record<number, string>>;
  akatsuki: Side;
  you: Side;
  /** Akatsuki's text no longer mirrors its stance. */
  touched: boolean;
  /** The running revision. */
  revision: { instruction: string; previous: string } | null;
  briefError: ReplyError | null;
  /** The last revision failed. */
  failure: ReplyError | null;
  sent: boolean;
}

const NO_SIDE: Side = { versions: [], at: -1 };
const NEW: Entry = {
  author: "you",
  decided: false,
  off: true,
  brief: "none",
  stamp: null,
  stances: [],
  textStamp: null,
  kept: {},
  akatsuki: NO_SIDE,
  you: NO_SIDE,
  touched: false,
  revision: null,
  briefError: null,
  failure: null,
  sent: false,
};

const currentOf = (side: Side): Version | undefined => side.versions[side.at];
const textOf = (side: Side) => currentOf(side)?.text ?? "";
/** Words of the person's own, which no version after them may drop. */
const isTyped = (v: Version) => (v.kind === "edit" || v.kind === "yours") && v.text.trim() !== "";
/** The text of a stance as it was written: nobody touched it. */
const isStance = (v: Version | undefined) => v?.kind === "written" && v.chosen !== null;
/** A new version after the current one; of what could be redone, only what was typed stays (to be undone to). */
const push = (side: Side, version: Version): Side => {
  const typed = side.versions.slice(side.at + 1).filter((v) => isTyped(v) && v.text !== version.text);
  const versions = [...side.versions.slice(0, side.at + 1), ...typed, version];
  return { versions, at: versions.length - 1 };
};
const replaceCurrent = (side: Side, version: Version): Side => ({
  versions: side.versions.map((v, i) => (i === side.at ? version : v)),
  at: side.at,
});

/** Puts versions behind the current one, except texts that are there already. */
function behind(side: Side, versions: readonly Version[]): Side {
  const have = new Set(side.versions.map((v) => v.text));
  const more = versions.filter((v) => isTyped(v) && !have.has(v.text) && !!have.add(v.text));
  if (more.length === 0) return side;
  const cut = Math.max(side.at, 0);
  return {
    versions: [...side.versions.slice(0, cut), ...more, ...side.versions.slice(cut)],
    at: side.at < 0 ? more.length - 1 : side.at + more.length,
  };
}

const typedInto = (kept: Entry["kept"]): Version[] =>
  Object.values(kept).map((text) => ({ text, kind: "edit", chosen: null }));

/**
 * Akatsuki's side once its stances are gone: they answered an older message, or are half written. Every typed text
 * is a version, and none belongs to a stance.
 */
const loosen = (side: Side, kept: Entry["kept"]): Side => {
  const all = behind(side, typedInto(kept));
  const stays = (v: Version) => !isStance(v);
  return {
    versions: all.versions.filter(stays).map((v) => ({ ...v, chosen: null })),
    at: all.versions.slice(0, all.at + 1).filter(stays).length - 1,
  };
};

const UNWRITTEN: Version = { text: "", kind: "written", chosen: 0 };

/** Brings Akatsuki's text in line with the brief as it is now. Not while a revision runs. */
function sync(e: Entry): Entry {
  const fresh = e.textStamp !== e.stamp;
  if (!e.touched && e.brief === "error") {
    // Half a reply is not a reply. What the person typed into it earlier is.
    const { versions } = loosen(e.akatsuki, e.kept);
    const at = versions.findLastIndex(isTyped);
    return {
      ...e,
      stances: [],
      kept: {},
      textStamp: e.stamp,
      akatsuki: at < 0 ? NO_SIDE : { versions: versions.slice(0, at + 1), at },
      touched: at >= 0,
    };
  }
  let { akatsuki, kept } = e;
  if (fresh) {
    akatsuki = loosen(akatsuki, kept);
    kept = {};
  }
  if (e.touched) {
    // The person typed while the stance was still arriving: undo leads to the whole stance, not to half of it.
    if (!fresh && e.brief === "ready")
      akatsuki = {
        ...akatsuki,
        versions: akatsuki.versions.map((v) => {
          const body = isStance(v) ? e.stances[v.chosen!]?.body : undefined;
          return body?.startsWith(v.text) ? { ...v, text: body } : v;
        }),
      };
    return { ...e, akatsuki, kept, textStamp: e.stamp };
  }
  if (fresh) akatsuki = akatsuki.versions.some(isTyped) ? push(akatsuki, UNWRITTEN) : NO_SIDE;
  const index = currentOf(akatsuki)?.chosen ?? 0;
  const body = e.stances[index]?.body;
  if (body !== undefined) {
    const version: Version = { text: body, kind: "written", chosen: index };
    akatsuki = akatsuki.at < 0 ? push(akatsuki, version) : replaceCurrent(akatsuki, version);
  }
  return { ...e, akatsuki, kept, textStamp: e.stamp };
}

/** `restore`: the reply that was taken away, with what was typed since then behind it. */
function rejoin(back: Entry, now: Entry | undefined): Entry {
  if (!now) return back;
  const since = [...now.akatsuki.versions, ...typedInto(now.kept)].map((v) => ({ ...v, chosen: null }));
  const theirs = back.akatsuki.at < 0 && since.some(isTyped) ? push(NO_SIDE, UNWRITTEN) : back.akatsuki;
  return { ...back, akatsuki: behind(theirs, since), you: behind(back.you, now.you.versions) };
}

function statusOf(e: Entry): ReplyStatus {
  if (e.revision) return "writing";
  if (e.failure) return "error";
  if (e.off) return "off";
  if (e.author === "you" || e.touched || e.brief === "none") return "ready";
  return e.brief;
}

function view(e: Entry): ReplyState {
  const side = e[e.author];
  const current = currentOf(side);
  const text = current?.text ?? "";
  const chosen =
    e.author === "akatsuki" && (e.textStamp === e.stamp || !e.revision) ? (current?.chosen ?? null) : null;
  const stance = chosen === null ? undefined : e.stances[chosen];
  const status = statusOf(e);
  return {
    author: e.author,
    status,
    stances: e.stances,
    chosen,
    stance: stance && stance.body === text && !e.revision ? stance.label : null,
    text,
    edited: current?.kind === "edit",
    instruction: e.revision?.instruction ?? null,
    previous: e.revision?.previous ?? null,
    canUndo: !e.revision && side.at > 0,
    canRedo: !e.revision && side.at < side.versions.length - 1,
    hasAkatsuki: e.akatsuki.versions.length > 0 || (!e.off && e.brief === "writing"),
    error: status === "error" ? (e.failure ?? e.briefError) : null,
    sent: e.sent,
  };
}

const EMPTY_VIEW: ReplyState = view(NEW);

const EARLY_END: ReplyError = {
  code: "provider_unavailable",
  message: "The answer stopped before it was finished.",
  retryable: true,
};

function errorOf(e: unknown): ReplyError {
  const x = (e ?? {}) as { code?: unknown; message?: unknown; retryable?: unknown };
  return {
    code: typeof x.code === "string" ? x.code : "provider_unavailable",
    message:
      typeof x.message === "string" && x.message ? x.message : "Akatsuki AI is not available right now.",
    retryable: typeof x.retryable === "boolean" ? x.retryable : true,
  };
}

/** Whether two moments of a streaming brief carry the same replies. */
const sameStances = (a: readonly Stance[], b: readonly Stance[]) =>
  a.length === b.length && a.every((s, i) => s.label === b[i]!.label && s.body === b[i]!.body);

/** What a revision changes, and so what taking it back restores. */
const snapshot = ({ author, decided, off, akatsuki, you, touched, sent }: Entry): Partial<Entry> => ({
  author,
  decided,
  off,
  akatsuki,
  you,
  touched,
  sent,
});

interface Running {
  abort: AbortController;
  before: ReturnType<typeof snapshot>;
  stopped: boolean;
}

export function createReplyStore(): ReplyStore {
  const entries = new Map<string, Entry>();
  const views = new Map<string, ReplyState>();
  /** What `sent` and `discard` took away, for `restore`: newest last, and a sent text below a discarded one. */
  const gone = new Map<string, Entry[]>();
  const running = new Map<string, Running>();
  const failed = new Map<string, { instruction: string; run: WriteRun; sender: string }>();
  const listeners = new Set<() => void>();

  const read = (key: string) => entries.get(key) ?? NEW;
  const emit = () => {
    for (const l of [...listeners]) l();
  };
  const put = (key: string, entry: Entry | null) => {
    if (entry) {
      entries.set(key, entry);
      views.set(key, view(entry));
    } else {
      entries.delete(key);
      views.delete(key);
    }
    emit();
  };
  const patch = (key: string, change: Partial<Entry>) => put(key, { ...read(key), ...change });

  /** Ends a running revision, with the text as it was before it or as far as it got. */
  const halt = (key: string, text: "restore" | "keep", stopped = false) => {
    const r = running.get(key);
    if (!r) return;
    running.delete(key);
    r.stopped = stopped;
    r.abort.abort();
    put(key, sync({ ...read(key), ...(text === "restore" && r.before), revision: null }));
  };

  async function revise(
    key: string,
    instruction: string,
    run: WriteRun,
    sender: string,
  ): Promise<ReviseResult> {
    halt(key, "restore");
    const e = read(key);
    const draft = textOf(e[e.author]);
    const me: Running = { abort: new AbortController(), before: snapshot(e), stopped: false };
    running.set(key, me);
    failed.delete(key);
    const mine = () => running.get(key) === me;
    // A text written by hand moves to Akatsuki's side to be changed there; the original stays on the other side.
    const base =
      e.author === "you" && draft.trim()
        ? push(e.akatsuki, { text: draft, kind: "yours", chosen: null })
        : e.akatsuki;
    const chosen = currentOf(base)?.chosen ?? null;
    patch(key, {
      author: "akatsuki",
      decided: true,
      off: false,
      akatsuki: base,
      touched: true,
      revision: { instruction, previous: draft },
      failure: null,
      sent: false,
    });
    const written = (text: string) => push(base, { text, kind: "revised", chosen });
    const giveUp = (failure: ReplyError): ReviseResult => {
      running.delete(key);
      failed.set(key, { instruction, run, sender });
      put(key, sync({ ...read(key), ...me.before, revision: null, failure }));
      return "failed";
    };
    const overtaken = (): ReviseResult => (me.stopped ? "stopped" : "replaced");
    try {
      let text = "";
      for await (const event of run(me.abort.signal, draft)) {
        if (!mine()) return overtaken();
        if (event.event === "delta") {
          text += event.data.text;
          // The old text stays on screen until there are words to replace it with.
          if (text.trim()) patch(key, { akatsuki: written(text.trimStart()) });
        } else if (event.event === "error") return giveUp(errorOf(event.data));
        else if (event.event === "done") {
          const final = finishSignOff((event.data.text ?? text).trim(), sender);
          if (!final) return giveUp(EARLY_END);
          running.delete(key);
          put(key, sync({ ...read(key), akatsuki: written(final), revision: null }));
          return "done";
        }
      }
      return mine() ? giveUp(EARLY_END) : overtaken();
    } catch (error) {
      return mine() ? giveUp(errorOf(error)) : overtaken();
    }
  }

  const stop = (key: string) => halt(key, "restore", true);

  /** Moves through the versions of the text on screen. */
  const step = (key: string, by: 1 | -1) => {
    const e = read(key);
    const side = e[e.author];
    const at = side.at + by;
    if (at < 0 || at >= side.versions.length) return;
    failed.delete(key);
    const next: Entry = {
      ...e,
      [e.author]: { ...side, at },
      failure: null,
      ...(e.author === "akatsuki" && { touched: !isStance(side.versions[at]) }),
    };
    // Back at a stance that has grown since: show all of it.
    put(key, next.brief === "error" ? next : sync(next));
  };

  return {
    get: (key) => views.get(key) ?? EMPTY_VIEW,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    begin(key) {
      const e = read(key);
      if (e.sent || (e.brief !== "none" && !e.off)) return;
      const brief = e.brief === "none" ? "writing" : e.brief;
      patch(key, { off: false, brief, ...(!e.decided && { author: "akatsuki" }) });
    },
    seed(key, stamp, state, options = {}) {
      if (state.status === "idle") return;
      const was = read(key);
      if (was.sent && was.stamp === stamp) return;
      const e = was.sent ? NEW : was;
      const fresh = e.stamp !== stamp;
      const author = e.decided ? e.author : "akatsuki";
      /** The text on Akatsuki's side belongs to the person or to a revision: only the stances may change. */
      const held = e.touched || running.has(key);
      /** While a revision runs its text stays on screen; `sync` catches up when it ends. */
      const settle = (next: Entry) => put(key, running.has(key) ? next : sync(next));
      if (state.status === "error") {
        const { code, message, retryable } = state;
        const known = e.briefError?.code === code && e.briefError.message === message;
        if (e.brief === "error" && !e.off && (!fresh || (held && known))) return;
        settle({
          ...e,
          author,
          off: false,
          brief: "error",
          briefError: { code, message, retryable },
          // A text the person holds stays, with its old stances.
          ...(!held && { stamp }),
        });
        return;
      }
      const done = state.status === "done";
      const incoming = state.brief.replies.map((r) => ({
        label: r.label,
        body: done ? finishSignOff(r.body, options.sender ?? "") : r.body,
      }));
      const stances = sameStances(e.stances, incoming) ? e.stances : incoming;
      const brief = done ? "ready" : "writing";
      if (!fresh && !e.off && stances === e.stances && brief === e.brief && author === e.author) return;
      settle({ ...e, author, off: false, brief, briefError: null, stamp, stances });
    },
    turnOff(key) {
      halt(key, "restore");
      failed.delete(key);
      const e = read(key);
      if (e.off && !e.failure) return;
      patch(key, { off: true, failure: null, ...(!textOf(e.akatsuki) && { author: "you" }) });
    },
    choose(key, index) {
      halt(key, "restore");
      const e = read(key);
      const stance = e.stances[index];
      if (!stance) return;
      const kept = e.kept[index];
      const text = kept ?? stance.body;
      const current = currentOf(e.akatsuki);
      if (e.author === "akatsuki" && current?.chosen === index && current.text === text && !e.failure) return;
      failed.delete(key);
      patch(key, {
        author: "akatsuki",
        decided: true,
        akatsuki: push(e.akatsuki, { text, kind: kept === undefined ? "written" : "edit", chosen: index }),
        touched: kept !== undefined,
        failure: null,
      });
    },
    edit(key, text) {
      const before = read(key);
      const shown = textOf(before[before.author]);
      if (text === shown) return;
      halt(key, "keep");
      failed.delete(key);
      const e = read(key);
      const side = e[e.author];
      const current = currentOf(side);
      const chosen = current?.chosen ?? null;
      const version: Version = { text, kind: "edit", chosen };
      // Typing is one version however long it goes on; the editor has its own undo for single keys.
      const next =
        current?.kind === "edit" && current.text === shown && side.at === side.versions.length - 1
          ? replaceCurrent(side, version)
          : push(side, version);
      patch(key, {
        [e.author]: next,
        decided: true,
        failure: null,
        sent: false,
        ...(e.author === "akatsuki" && {
          touched: true,
          ...(chosen !== null && { kept: { ...e.kept, [chosen]: text } }),
        }),
      });
    },
    revise: (key, instruction, run, options = {}) => revise(key, instruction, run, options.sender ?? ""),
    retry(key) {
      const f = failed.get(key);
      return f ? revise(key, f.instruction, f.run, f.sender) : null;
    },
    stop,
    undo: (key) => (running.has(key) ? stop(key) : step(key, -1)),
    redo: (key) => (running.has(key) ? undefined : step(key, 1)),
    writeMyself(key) {
      halt(key, "restore");
      failed.delete(key);
      patch(key, { author: "you", decided: true, failure: null });
    },
    letAkatsukiWrite(key) {
      if (read(key).author !== "you") return;
      failed.delete(key);
      patch(key, { author: "akatsuki", decided: true, failure: null });
    },
    load(key, draft) {
      halt(key, "restore");
      failed.delete(key);
      const side = read(key)[draft.author];
      patch(key, {
        author: draft.author,
        decided: true,
        // Someone may have started typing before the draft was read.
        [draft.author]: behind(
          push(NO_SIDE, { text: draft.text, kind: "edit", chosen: null }),
          side.versions,
        ),
        failure: null,
        sent: false,
        ...(draft.author === "akatsuki" && { touched: true, off: false }),
      });
    },
    sent(key) {
      halt(key, "restore");
      failed.delete(key);
      const e = read(key);
      if (e.sent) return;
      gone.set(key, [e]);
      put(key, { ...NEW, stamp: e.stamp, textStamp: e.stamp, sent: true });
    },
    discard(key) {
      halt(key, "restore");
      failed.delete(key);
      const e = entries.get(key);
      if (!e || e.sent) return;
      gone.set(key, [...(gone.get(key) ?? []).slice(-1), e]);
      put(key, null);
    },
    restore(key) {
      const taken = gone.get(key);
      const e = taken?.at(-1);
      if (!taken || !e) return false;
      halt(key, "restore");
      if (taken.length > 1) gone.set(key, taken.slice(0, -1));
      else gone.delete(key);
      put(key, rejoin(e, entries.get(key)));
      return true;
    },
    clear() {
      for (const r of running.values()) r.abort.abort();
      for (const m of [running, failed, gone, entries, views]) m.clear();
      emit();
    },
  };
}

/** The store key of a new message (replies use the thread id). */
export const letterKey = (id: string): string => `letter:${id}`;

/**
 * Why Send is held, as a sentence for the UI, or null when it can go. A text the person writes by hand is never
 * held for its brackets: only Akatsuki leaves fill-ins.
 */
export function sendProblem(state: ReplyState, options: BlankOptions = {}): string | null {
  if (state.status === "writing") return "Akatsuki is still writing.";
  if (!state.text.trim()) return "Write something first.";
  return state.author === "akatsuki" ? missingSentence(findBlanks(state.text, options)) : null;
}
