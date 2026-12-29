import type { BriefState } from "@akatsuki/ai";
import { describe, expect, it, vi } from "vitest";
import { createReplyStore, letterKey, sendProblem } from "../src/reply.ts";
import { brief, delta, done, failure, pipe, REPLIES, tick } from "./fixtures.ts";

const running = (replies = REPLIES): BriefState => ({ status: "running", brief: brief({ replies }) });
const finished = (replies = REPLIES): BriefState => ({ status: "done", brief: brief({ replies }) });
const failedBrief: BriefState = { status: "error", code: "x", message: "No answer.", retryable: true };
const ready = () => {
  const s = createReplyStore();
  s.seed("t", "1", finished());
  return s;
};

describe("a brief streaming in", () => {
  it("mirrors the first reply until it is ready", () => {
    const s = createReplyStore();
    expect(s.get("t")).toMatchObject({ status: "off", text: "", author: "you" });
    s.begin("t");
    expect(s.get("t")).toMatchObject({ status: "writing", author: "akatsuki", hasAkatsuki: true });
    s.seed("t", "1", running([]));
    s.seed("t", "1", running([{ label: "Accept", body: "Hi" }]));
    expect(s.get("t")).toMatchObject({ status: "writing", text: "Hi", chosen: 0, stance: "Accept" });
    s.seed("t", "1", finished());
    expect(s.get("t")).toMatchObject({
      status: "ready",
      text: REPLIES[0]!.body,
      canUndo: false,
      stance: "Accept",
    });
    expect(s.get("t").stances).toHaveLength(3);
  });

  it("keeps the snapshot when nothing changed, and tells nobody", () => {
    const s = ready();
    const before = s.get("t");
    const heard = vi.fn();
    s.subscribe(heard);
    s.seed("t", "1", finished());
    s.seed("t", "1", { status: "idle" });
    expect(s.get("t")).toBe(before);
    expect(s.get("other")).toBe(s.get("another"));
    expect(heard).not.toHaveBeenCalled();
  });

  it("never overwrites an edit, while streaming or after", () => {
    const s = createReplyStore();
    s.seed("t", "1", running([{ label: "Accept", body: "Hi Ra" }]));
    s.edit("t", "My own words");
    expect(s.get("t")).toMatchObject({ status: "ready", edited: true, author: "akatsuki", stance: null });
    s.seed("t", "1", finished());
    expect(s.get("t")).toMatchObject({ text: "My own words", edited: true });
    expect(s.get("t").stances).toHaveLength(3);
    s.seed("t", "2", finished([{ label: "New", body: "New body" }]));
    expect(s.get("t")).toMatchObject({ text: "My own words", chosen: null });
    s.choose("t", 0);
    expect(s.get("t").text).toBe("New body");
  });

  it("replaces an untouched reply when a newer message arrives", () => {
    const s = ready();
    s.choose("t", 2);
    s.seed("t", "2", finished([{ label: "Later", body: "Later body" }]));
    expect(s.get("t")).toMatchObject({ text: "Later body", chosen: 0, canUndo: false });
  });

  it("puts the profile name under an open sign-off", () => {
    const s = createReplyStore();
    s.seed("t", "1", finished([{ label: "Yes", body: "Yes.\n\nBest,\n[Your Name]" }]), { sender: "Sami" });
    expect(s.get("t").text).toBe("Yes.\n\nBest,\nSami");
    expect(s.get("t").stance).toBe("Yes");
  });

  it("shows a failed brief, drops half a reply, keeps a person's text", () => {
    const s = createReplyStore();
    s.seed("t", "1", running([{ label: "A", body: "Half" }]));
    s.seed("t", "1", failedBrief);
    expect(s.get("t")).toMatchObject({
      status: "error",
      text: "",
      error: { message: "No answer.", retryable: true },
    });
    expect(s.retry("t")).toBeNull();
    s.seed("t", "1", running([]));
    expect(s.get("t")).toMatchObject({ status: "writing", error: null });
    s.seed("t", "1", finished());
    s.edit("t", "Mine");
    s.seed("t", "2", failedBrief);
    expect(s.get("t")).toMatchObject({ status: "ready", text: "Mine", error: null });
  });
});

describe("stances", () => {
  it("switches, remembers what was typed into each, and undoes", () => {
    const s = ready();
    s.choose("t", 2);
    expect(s.get("t")).toMatchObject({ chosen: 2, stance: "Decline", canUndo: true });
    s.edit("t", "No, sorry.");
    s.choose("t", 0);
    expect(s.get("t")).toMatchObject({ text: REPLIES[0]!.body, edited: false });
    s.choose("t", 2);
    expect(s.get("t")).toMatchObject({ text: "No, sorry.", edited: true, stance: null });
    s.undo("t");
    expect(s.get("t").chosen).toBe(0);
    s.choose("t", 9);
    expect(s.get("t").chosen).toBe(0);
  });
});

describe("versions", () => {
  it("counts one stretch of typing as one version", () => {
    const s = ready();
    for (const t of ["a", "ab", "abc"]) s.edit("t", t);
    s.undo("t");
    expect(s.get("t")).toMatchObject({ text: REPLIES[0]!.body, canUndo: false, canRedo: true });
    s.redo("t");
    expect(s.get("t")).toMatchObject({ text: "abc", canRedo: false });
    s.undo("t");
    s.edit("t", "x");
    expect(s.get("t").canRedo).toBe(false);
    s.undo("t");
    s.undo("t");
    expect(s.get("t").text).toBe(REPLIES[0]!.body);
  });
});

describe("revise", () => {
  it("streams into the text and can be undone", async () => {
    const s = ready();
    const p = pipe();
    const result = s.revise("t", "shorter", p.run);
    expect(s.get("t")).toMatchObject({ status: "writing", instruction: "shorter", text: REPLIES[0]!.body });
    expect(sendProblem(s.get("t"))).toBe("Akatsuki is still writing.");
    await p.push(delta("Yes"));
    expect(p.draft).toBe(REPLIES[0]!.body);
    expect(s.get("t")).toMatchObject({ text: "Yes", previous: REPLIES[0]!.body });
    await p.push(delta(", gladly."), done("Yes, gladly."));
    expect(await result).toBe("done");
    expect(s.get("t")).toMatchObject({ status: "ready", text: "Yes, gladly.", previous: null, stance: null });
    s.seed("t", "1", finished());
    expect(s.get("t").text).toBe("Yes, gladly.");
    s.undo("t");
    expect(s.get("t")).toMatchObject({ text: REPLIES[0]!.body, stance: "Accept" });
    s.redo("t");
    expect(s.get("t").text).toBe("Yes, gladly.");
  });

  it.each([
    [
      "an error event",
      failure("Too many requests.", false),
      { message: "Too many requests.", retryable: false },
    ],
    ["a thrown error", new Error("offline"), { message: "offline", retryable: true }],
    ["an early end", null, { retryable: true }],
    ["an empty answer", done("  "), { retryable: true }],
  ])("restores the text after %s", async (_, end, error) => {
    const s = ready();
    const p = pipe();
    const result = s.revise("t", "shorter", p.run);
    await p.push(delta("Half a "), end);
    expect(await result).toBe("failed");
    expect(s.get("t")).toMatchObject({ status: "error", text: REPLIES[0]!.body, error, canUndo: false });
    // A brief that renders again does not wipe the message.
    s.seed("t", "1", finished());
    expect(s.get("t").status).toBe("error");
    const again = s.retry("t")!;
    expect(s.get("t")).toMatchObject({ status: "writing", error: null, instruction: "shorter" });
    await p.push(done("Yes."));
    expect(await again).toBe("done");
    expect(s.get("t").text).toBe("Yes.");
  });

  it("stops, and the text is as before", async () => {
    const s = ready();
    const p = pipe();
    const result = s.revise("t", "shorter", p.run);
    await p.push(delta("Ye"));
    s.stop("t");
    expect(p.aborted).toBe(true);
    expect(s.get("t")).toMatchObject({ status: "ready", text: REPLIES[0]!.body, error: null });
    await p.push(delta("s"));
    expect(await result).toBe("stopped");
    expect(s.get("t").text).toBe(REPLIES[0]!.body);
  });

  it("lets the latest win, starting from the last finished text", async () => {
    const s = ready();
    const a = pipe();
    const b = pipe();
    const first = s.revise("t", "shorter", a.run);
    await a.push(delta("Short"));
    const second = s.revise("t", "warmer", b.run);
    expect(a.aborted).toBe(true);
    await b.push(delta("Warm"));
    await a.push(done("Short."));
    expect(b.draft).toBe(REPLIES[0]!.body);
    expect(s.get("t")).toMatchObject({ text: "Warm", instruction: "warmer" });
    await b.push(done("Warm."));
    expect([await first, await second]).toEqual(["replaced", "done"]);
    s.undo("t");
    expect(s.get("t").text).toBe(REPLIES[0]!.body);
  });

  it("gives way to typing, and keeps what was typed", async () => {
    const s = ready();
    const p = pipe();
    const result = s.revise("t", "shorter", p.run);
    await p.push(delta("Yes"));
    s.edit("t", "Yes!");
    await p.push(done("Yes, of course."));
    expect(await result).toBe("replaced");
    expect(s.get("t")).toMatchObject({ text: "Yes!", status: "ready", edited: true });
  });

  it("collects the stances of a brief that finishes meanwhile", async () => {
    const s = createReplyStore();
    s.seed("t", "1", running([{ label: "Accept", body: "Hi" }]));
    const p = pipe();
    const result = s.revise("t", "in German", p.run);
    s.seed("t", "1", finished());
    await p.push(failure("No."));
    expect(await result).toBe("failed");
    expect(s.get("t").stances).toHaveLength(3);
    s.choose("t", 0);
    expect(s.get("t")).toMatchObject({ status: "ready", text: REPLIES[0]!.body });
  });
});

describe("writing by hand", () => {
  it("opens a clean editor and brings the draft back", () => {
    const s = ready();
    s.edit("t", "Edited draft");
    s.writeMyself("t");
    expect(s.get("t")).toMatchObject({
      author: "you",
      text: "",
      status: "ready",
      hasAkatsuki: true,
      chosen: null,
    });
    s.edit("t", "By hand");
    s.letAkatsukiWrite("t");
    expect(s.get("t")).toMatchObject({ author: "akatsuki", text: "Edited draft" });
    s.writeMyself("t");
    expect(s.get("t").text).toBe("By hand");
  });

  it("lets a brief finish in the background", () => {
    const s = createReplyStore();
    s.writeMyself("t");
    s.edit("t", "Mine");
    s.seed("t", "1", finished());
    expect(s.get("t")).toMatchObject({ author: "you", text: "Mine", hasAkatsuki: true });
    s.letAkatsukiWrite("t");
    expect(s.get("t").text).toBe(REPLIES[0]!.body);
  });

  it("moves to Akatsuki when asked to change it, and back when that fails", async () => {
    const s = ready();
    s.writeMyself("t");
    s.edit("t", "my words");
    const p = pipe();
    const result = s.revise("t", "fix the spelling", p.run);
    await tick();
    expect(p.draft).toBe("my words");
    await p.push(done("My words."));
    await result;
    expect(s.get("t")).toMatchObject({ author: "akatsuki", text: "My words." });
    s.undo("t");
    expect(s.get("t").text).toBe("my words");
    s.writeMyself("t");
    const q = pipe();
    const second = s.revise("t", "again", q.run);
    await q.push(null);
    expect(await second).toBe("failed");
    expect(s.get("t")).toMatchObject({ author: "you", text: "my words", status: "error" });
  });

  it("works with AI off", () => {
    const s = createReplyStore();
    s.turnOff("t");
    s.edit("t", "Hello");
    expect(s.get("t")).toMatchObject({ status: "off", author: "you", text: "Hello", hasAkatsuki: false });
    const r = ready();
    r.turnOff("t");
    expect(r.get("t")).toMatchObject({ status: "off", text: REPLIES[0]!.body });
  });
});

describe("sent, discarded, loaded", () => {
  it("does not fill a sent reply again until something new arrives", () => {
    const s = ready();
    s.edit("t", "Final");
    s.sent("t");
    s.seed("t", "1", finished());
    expect(s.get("t")).toMatchObject({ sent: true, text: "" });
    expect(s.restore("t")).toBe(true);
    expect(s.get("t")).toMatchObject({ sent: false, text: "Final" });
    s.sent("t");
    s.seed("t", "2", finished());
    expect(s.get("t")).toMatchObject({ sent: false, text: REPLIES[0]!.body });
  });
  it("discards changes, offers the prepared reply again, and undoes that", () => {
    const s = ready();
    s.edit("t", "Final");
    s.discard("t");
    s.seed("t", "1", finished());
    expect(s.get("t").text).toBe(REPLIES[0]!.body);
    s.restore("t");
    expect(s.get("t").text).toBe("Final");
    expect(s.restore("t")).toBe(false);
  });
  it("opens saved drafts for either author", () => {
    const s = createReplyStore();
    s.load("t", { text: "Saved", author: "akatsuki" });
    s.seed("t", "1", finished());
    expect(s.get("t")).toMatchObject({ text: "Saved", author: "akatsuki", status: "ready" });
    s.load("u", { text: "Mine", author: "you" });
    expect(s.get("u")).toMatchObject({ text: "Mine", author: "you" });
  });
  it("forgets everything on sign-out and stops what runs", async () => {
    const s = ready();
    const p = pipe();
    const result = s.revise("t", "x", p.run);
    await tick();
    s.clear();
    await p.push(done("late"));
    expect(await result).toBe("replaced");
    expect(s.get("t")).toMatchObject({ status: "off", text: "" });
  });
});

describe("new messages and sending", () => {
  it("writes a letter from nothing", async () => {
    const s = createReplyStore();
    const key = letterKey("1");
    const p = pipe();
    const result = s.revise(key, "about dinner", p.run, { sender: "Sami" });
    await tick();
    expect(p.draft).toBe("");
    await p.push(done("Hi Tomas,\n\nDinner on [day]?\n\n[Your name]"));
    await result;
    expect(s.get(key)).toMatchObject({ author: "akatsuki", text: "Hi Tomas,\n\nDinner on [day]?\nSami" });
    expect(sendProblem(s.get(key))).toBe("Fill in the day before you send.");
    s.edit(key, "Hi Tomas, dinner on Friday?");
    expect(sendProblem(s.get(key))).toBeNull();
  });
  it("does not hold a hand-written text for its brackets", () => {
    const s = createReplyStore();
    s.edit("t", "See [appendix].");
    expect(sendProblem(s.get("t"))).toBeNull();
    s.edit("t", " ");
    expect(sendProblem(s.get("t"))).toBe("Write something first.");
  });
});
