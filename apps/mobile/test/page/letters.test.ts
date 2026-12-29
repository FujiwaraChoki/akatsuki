// Page: what must never happen to a letter. Typed text is lost, a letter with a gap goes out, Undo gives back
// something else, a send is refused because a save was still under way.
import type { ThreadBrief } from "@akatsuki/ai";
import { createReplyStore, type ReplyStore } from "@akatsuki/pilot";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type ComposeState, emptyCompose } from "../../src/vm/compose.ts";
import {
  createLetters,
  DISCARD_MS,
  type Letters,
  LOCAL_SAVE_MS,
  type SavedLetter,
} from "../../ui-page/logic/letters.ts";

const T = "thread";
const brief = (...bodies: string[]): ThreadBrief => ({
  tldr: "",
  points: [],
  asks: [],
  deadlines: [],
  replies: bodies.map((body, i) => ({ label: `Reply ${i + 1}`, body })),
});
const blankLetter = (over: Partial<ComposeState> = {}): ComposeState => ({
  ...emptyCompose("draft-1", "account", "me@example.com"),
  kind: "reply",
  threadId: T,
  to: [{ name: "Lena", email: "lena@example.com" }],
  subject: "Re: Kickoff",
  ...over,
});

let replies: ReplyStore;
let letters: Letters;
let phone: Map<string, SavedLetter>;
let provider: { version: number; text: string | null; dropped: string[] };
/** While set, saves at the provider wait for it. */
let slow: Promise<void> | null;

const start = () => {
  replies = createReplyStore();
  letters = createLetters({
    replies,
    async saveRemote(state) {
      await slow;
      if (state.baseVersion !== provider.version)
        throw Object.assign(new Error("changed"), { version: provider.version });
      provider.version++;
      provider.text = state.text;
      return provider.version;
    },
    saveLocal: async (key, letter) => void phone.set(key, structuredClone(letter)),
    loadLocal: async (key) => phone.get(key) ?? null,
    dropLocal: async (key) => void phone.delete(key),
    dropRemote: (state) => provider.dropped.push(state.clientDraftId),
  });
};
const prepared = (...bodies: string[]) =>
  replies.seed(T, "s1", { status: "done", brief: brief(...bodies) } as never);

beforeEach(() => {
  vi.useFakeTimers();
  phone = new Map();
  provider = { version: 0, text: null, dropped: [] };
  slow = null;
  start();
});
afterEach(() => vi.useRealTimers());

describe("what was typed", () => {
  it("leaves no draft behind when a conversation is only opened", async () => {
    await letters.open(T, blankLetter);
    prepared("Yes.");
    await vi.advanceTimersByTimeAsync(10_000);
    await letters.flush(T);
    expect(phone.size).toBe(0);
    expect(provider.text).toBeNull();
  });

  it("is on the phone within a moment, and there again after the app was closed", async () => {
    await letters.open(T, blankLetter);
    prepared("Yes.");
    replies.edit(T, "Yes, gladly.");
    await vi.advanceTimersByTimeAsync(LOCAL_SAVE_MS);
    expect(phone.get(T)?.state.text).toBe("Yes, gladly.");
    start();
    expect(await letters.open(T, blankLetter)).toBe(true);
    prepared("Something else.");
    expect(replies.get(T).text).toBe("Yes, gladly.");
  });

  it("goes over a newer version of the draft at the first conflict, not at the next change", async () => {
    await letters.open(T, blankLetter);
    replies.edit(T, "Mine");
    provider.version = 4;
    await letters.flush(T);
    expect(provider).toMatchObject({ version: 5, text: "Mine" });
  });

  it("comes back after Discard, until it is gone for good", async () => {
    await letters.open(T, blankLetter);
    replies.edit(T, "A long letter");
    await letters.flush(T);
    const restore = letters.discard(T);
    expect(letters.get(T)).toBeNull();
    await vi.advanceTimersByTimeAsync(DISCARD_MS - 1);
    expect(provider.dropped).toEqual([]);
    restore();
    await vi.advanceTimersByTimeAsync(DISCARD_MS * 2);
    expect(letters.whole(T)?.text).toBe("A long letter");
    expect(provider.dropped).toEqual([]);

    letters.discard(T);
    await vi.advanceTimersByTimeAsync(DISCARD_MS);
    expect(provider.dropped).toEqual(["draft-1"]);
    expect(phone.size).toBe(0);
  });
});

describe("Send", () => {
  it("waits for a blank, and says which", async () => {
    await letters.open(T, blankLetter);
    prepared("[time] works well.");
    expect(letters.problem(T)).toMatch(/time/);
    replies.edit(T, "Ten works well.");
    expect(letters.problem(T)).toBeNull();
  });

  it("does not take brackets in a letter written by hand for a blank", async () => {
    await letters.open(T, blankLetter);
    prepared("[time] works well.");
    replies.writeMyself(T);
    replies.edit(T, "See [1] and [name].");
    expect(letters.problem(T)).toBeNull();
  });

  it("does not go to nobody", async () => {
    await letters.open(T, () => blankLetter({ to: [] }));
    replies.edit(T, "Hello");
    expect(letters.problem(T)).toBeTruthy();
  });

  it("takes an address with it that was typed and not confirmed", async () => {
    await letters.open(T, blankLetter);
    replies.edit(T, "Hello");
    letters.change(T, (s) => ({ ...s, pending: { ...s.pending, cc: "noah@example.com" } }));
    expect(letters.leave(T)?.letter.cc.map((a) => a.email)).toEqual(["noah@example.com"]);
  });

  it("goes on the version of a save that was still under way", async () => {
    await letters.open(T, blankLetter);
    replies.edit(T, "Yes.");
    let arrive = () => {};
    slow = new Promise((r) => {
      arrive = r;
    });
    void letters.flush(T);
    await vi.advanceTimersByTimeAsync(0);
    const ready = letters.leave(T)!.ready();
    arrive();
    expect((await ready).baseVersion).toBe(1);
  });

  it("gives every word back on Undo, and can be sent again", async () => {
    await letters.open(T, blankLetter);
    prepared("Yes.");
    replies.edit(T, "Yes, on both days.");
    const first = letters.leave(T)!;
    expect(replies.get(T)).toMatchObject({ sent: true, text: "" });
    // The send stored the letter: the draft is one version further when it comes back.
    provider.version = 1;
    first.settle("back");
    expect(letters.whole(T)?.text).toBe("Yes, on both days.");
    expect((await letters.leave(T)!.ready()).baseVersion).toBe(provider.version);
  });

  it("forgets the letter only when it was sent", async () => {
    await letters.open(T, blankLetter);
    replies.edit(T, "Yes.");
    const left = letters.leave(T)!;
    expect(phone.get(T)?.state.text).toBe("Yes.");
    left.settle("sent");
    expect(phone.size).toBe(0);
    left.settle("back");
    expect(letters.get(T)).toBeNull();
  });
});

describe("Write it myself", () => {
  it("starts empty, and one press brings Akatsuki's letter back, and the own one after it", async () => {
    await letters.open(T, blankLetter);
    prepared("Yes.");
    replies.writeMyself(T);
    expect(replies.get(T)).toMatchObject({ author: "you", text: "", hasAkatsuki: true });
    replies.edit(T, "In my own words");
    replies.letAkatsukiWrite(T);
    expect(replies.get(T).text).toBe("Yes.");
    replies.writeMyself(T);
    expect(replies.get(T).text).toBe("In my own words");
  });

  it("is still a letter by hand after the app was closed", async () => {
    await letters.open(T, blankLetter);
    prepared("Yes.");
    replies.writeMyself(T);
    replies.edit(T, "By hand");
    await letters.flush(T);
    start();
    await letters.open(T, blankLetter);
    expect(replies.get(T)).toMatchObject({ author: "you", text: "By hand" });
  });
});
