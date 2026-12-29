// Focus: what must never happen. A letter with a gap goes out, typed text is lost, Undo gives back something else.
import type { ThreadBrief } from "@akatsuki/ai";
import { createReplyStore, type ReplyStore } from "@akatsuki/pilot";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type ComposeState, emptyCompose } from "../../src/vm/compose";
import { createLetters, type Letters, savedKey } from "../../ui-focus/logic/letters";
import { holdOf, sendLetter } from "../../ui-focus/logic/send";

const T = "thread";
const brief = (bodies: string[]): ThreadBrief => ({
  tldr: "",
  points: [],
  asks: [],
  deadlines: [],
  replies: bodies.map((body, i) => ({ label: `Reply ${i + 1}`, body })),
});
const reply = (over: Partial<ComposeState> = {}): ComposeState => ({
  ...emptyCompose("draft-1", "account", "me@example.com"),
  kind: "reply",
  threadId: T,
  to: [{ name: "Lena", email: "lena@example.com" }],
  subject: "Re: Kickoff",
  ...over,
});

let saved: Map<string, unknown>;
let replies: ReplyStore;
let letters: Letters;
let drafts: ComposeState[];
let discarded: string[];
/** What the provider says the draft's version is. */
let atProvider = 0;

function setUp() {
  drafts = [];
  discarded = [];
  replies = createReplyStore();
  letters = createLetters({
    replies,
    storage: {
      get: async (k) => (saved.get(k) as never) ?? null,
      set: async (k, v) => void saved.set(k, structuredClone(v)),
      remove: async (k) => void saved.delete(k),
    },
    putDraft: async (s) => {
      drafts.push(s);
      return { version: s.baseVersion + 1 };
    },
    conflictVersion: () => null,
    currentVersion: async () => atProvider,
    discardDraft: async (id) => discarded.push(id),
  });
}
const settle = () => vi.advanceTimersByTimeAsync(5000);
const written = (...bodies: string[]) =>
  replies.seed(T, "1", { status: "done", brief: brief(bodies) } as never);

/** A queue that is told what happens. */
function queue() {
  const calls: {
    state: ComposeState;
    opts: Record<string, (x?: unknown) => unknown> & { sendAt?: number };
  }[] = [];
  const undo = vi.fn();
  return {
    calls,
    undo,
    start: (state: ComposeState, opts: unknown) => {
      calls.push({ state, opts: opts as never });
      return { undo };
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  saved = new Map();
  setUp();
});
afterEach(() => vi.useRealTimers());

describe("Send is held", () => {
  it("by a blank, and says which", () => {
    letters.open(T, reply());
    written("Hi Lena, [time] works for me.");
    const q = queue();
    const r = sendLetter({ replies, letters, start: q.start }, T);
    expect(r.hold).toEqual({ kind: "blank", sentence: "Fill in the time before you send." });
    expect(q.calls).toHaveLength(0);

    replies.edit(T, "Hi Lena, 10:30 works for me.");
    expect(sendLetter({ replies, letters, start: q.start }, T).hold).toBeNull();
    expect(q.calls[0]!.state.text).toBe("Hi Lena, 10:30 works for me.");
  });
  it("while it is being written, when there is nothing to send, and without a connection", () => {
    letters.open(T, reply());
    replies.begin(T);
    expect(holdOf(replies, letters, T)?.kind).toBe("writing");
    written("Yes.");
    expect(holdOf(replies, letters, T)).toBeNull();
    expect(holdOf(replies, letters, T, false)?.kind).toBe("offline");
    replies.writeMyself(T);
    expect(holdOf(replies, letters, T)?.kind).toBe("text");
  });
  it("without anyone to send it to, and by an address that is not one", () => {
    letters.open(T, reply({ to: [] }));
    written("Yes.");
    expect(holdOf(replies, letters, T)?.kind).toBe("letter");
    letters.update(T, (s) => ({ ...s, pending: { ...s.pending, to: "not an address" } }));
    expect(holdOf(replies, letters, T)?.kind).toBe("letter");
    letters.update(T, (s) => ({ ...s, pending: { ...s.pending, to: "lena@example.com" } }));
    expect(holdOf(replies, letters, T)).toBeNull();
  });
});

describe("a forwarded message", () => {
  it("goes out without a word of one's own, but not to nobody", () => {
    letters.open(T, { ...reply({ to: [] }), kind: "forward", forwardOfMessageId: "m1" });
    replies.writeMyself(T);
    expect(holdOf(replies, letters, T)?.kind).toBe("letter");
    letters.update(T, (s) => ({ ...s, to: [{ email: "noah@example.com" }] }));
    expect(holdOf(replies, letters, T)).toBeNull();
  });
});

describe("a draft from the provider", () => {
  it("is not written back until something changes", async () => {
    letters.take("letter:d", {
      ...emptyCompose("d", "account", "me@example.com"),
      text: "Half a",
      baseVersion: 3,
    });
    await settle();
    expect(drafts).toHaveLength(0);
    expect(replies.get("letter:d")).toMatchObject({ text: "Half a", author: "you" });
    replies.edit("letter:d", "Half a letter");
    await settle();
    expect(drafts.at(-1)).toMatchObject({ text: "Half a letter", baseVersion: 3 });
  });
});

describe("typed text", () => {
  it("survives the end of the app, by whoever it was written", async () => {
    letters.open(T, reply());
    written("Yes.");
    replies.writeMyself(T);
    replies.edit(T, "Lena, call me at noon.");
    await settle();
    expect(drafts.at(-1)?.text).toBe("Lena, call me at noon.");

    setUp();
    letters.open(T, reply());
    written("Yes.");
    await settle();
    expect(replies.get(T)).toMatchObject({ text: "Lena, call me at noon.", author: "you" });
    // The written reply is still one press away.
    replies.letAkatsukiWrite(T);
    expect(replies.get(T).text).toBe("Yes.");
  });
  it("is saved at once when the app goes away", async () => {
    letters.open(T, reply());
    written("Yes.");
    replies.edit(T, "Yes, gladly.");
    await letters.flush();
    expect(saved.get(savedKey(T))).toMatchObject({ compose: { text: "Yes, gladly." } });
  });
  it("is not replaced by a newer written reply", async () => {
    letters.open(T, reply());
    written("Yes.");
    replies.edit(T, "Yes, gladly.");
    replies.seed(T, "2", { status: "done", brief: brief(["No."]) } as never);
    expect(replies.get(T).text).toBe("Yes, gladly.");
  });
  it("is not kept when nobody touched the letter, or when it was deleted again", async () => {
    letters.open(T, reply());
    written("Yes.");
    await settle();
    expect(saved.size).toBe(0);
    expect(drafts).toHaveLength(0);
    replies.writeMyself(T);
    replies.edit(T, "Lena");
    await settle();
    expect(saved.size).toBe(1);
    replies.edit(T, "");
    await settle();
    expect(saved.size).toBe(0);
  });
  it("goes along when only a recipient changed", async () => {
    letters.open(T, reply());
    written("Yes.");
    letters.update(T, (s) => ({ ...s, cc: [{ email: "theo@example.com" }] }));
    await settle();
    expect(drafts.at(-1)).toMatchObject({ text: "Yes.", cc: [{ email: "theo@example.com" }] });
  });
});

describe("write it myself, and back", () => {
  it("gives an empty sheet and keeps both texts", () => {
    letters.open(T, reply());
    written("Yes.", "No.");
    replies.choose(T, 1);
    replies.writeMyself(T);
    expect(replies.get(T)).toMatchObject({ text: "", author: "you", hasAkatsuki: true });
    replies.edit(T, "By hand");
    replies.letAkatsukiWrite(T);
    expect(replies.get(T)).toMatchObject({ text: "No.", author: "akatsuki" });
    replies.writeMyself(T);
    expect(replies.get(T).text).toBe("By hand");
  });
  it("sends brackets that a person typed", () => {
    letters.open(T, reply());
    replies.writeMyself(T);
    replies.edit(T, "See [appendix].");
    expect(holdOf(replies, letters, T)).toBeNull();
  });
});

describe("after Send", () => {
  function send(hooks = {}) {
    letters.open(T, reply({ cc: [{ email: "theo@example.com" }] }));
    written("Yes.", "No.");
    replies.edit(T, "Yes, at ten.");
    const q = queue();
    const r = sendLetter({ replies, letters, start: q.start }, T, hooks);
    return { q, r };
  }
  it("moves on at once, and Undo puts back exactly what was sent", () => {
    const [onGone, onBack] = [vi.fn(), vi.fn()];
    const { q, r } = send({ onGone, onBack });
    expect(onGone).toHaveBeenCalledOnce();
    expect(replies.get(T).text).toBe("");
    r.undo!();
    expect(q.undo).toHaveBeenCalledOnce();
    q.calls[0]!.opts.onReopen!();
    expect(onBack).toHaveBeenCalledExactlyOnceWith("undone");
    expect(letters.complete(T)).toMatchObject({ text: "Yes, at ten.", cc: [{ email: "theo@example.com" }] });
  });
  it("can be sent again right after Undo, on the version the provider made of the first try", async () => {
    const { q } = send();
    expect(await q.calls[0]!.opts.baseVersion!()).toBe(0);
    q.calls[0]!.opts.onReopen!();
    atProvider = 1;
    expect(sendLetter({ replies, letters, start: q.start }, T).hold).toBeNull();
    expect(await q.calls[1]!.opts.baseVersion!()).toBe(1);
    atProvider = 0;
  });
  it("waits for a draft that is being saved", async () => {
    letters.open(T, reply());
    written("Yes.");
    replies.edit(T, "Yes, at ten.");
    await vi.advanceTimersByTimeAsync(2000);
    const q = queue();
    sendLetter({ replies, letters, start: q.start }, T);
    expect(await q.calls[0]!.opts.baseVersion!()).toBe(1);
  });
  it("comes back when it could not be sent, once", () => {
    const [onBack, onOpen] = [vi.fn(), vi.fn()];
    const { q } = send({ onBack, onOpen });
    q.calls[0]!.opts.onOutcome!("failed");
    q.calls[0]!.opts.onReopen!();
    expect(onBack).toHaveBeenCalledExactlyOnceWith("failed");
    expect(onOpen).toHaveBeenCalledOnce();
    expect(replies.get(T).text).toBe("Yes, at ten.");
  });
  it("does not overwrite an answer that was started meanwhile", () => {
    const { q } = send();
    letters.open(T, reply({ clientDraftId: "draft-2" }));
    replies.writeMyself(T);
    replies.edit(T, "One more thing");
    q.calls[0]!.opts.onReopen!();
    expect(replies.get(T).text).toBe("One more thing");
  });
  it("keeps nothing of a letter that left, and a discarded draft is removed at the provider", async () => {
    send();
    await settle();
    expect(saved.size).toBe(0);
    letters.open("new", emptyCompose("draft-3", "account", "me@example.com"));
    replies.writeMyself("new");
    replies.edit("new", "Hello");
    await settle();
    letters.discard("new");
    expect(discarded).toEqual(["draft-3"]);
  });
});
