import { describe, expect, it } from "vitest";
import type { AaspEvent } from "../src/aasp.ts";
import { briefPlan, briefStamp, createBriefStore, normalizeBrief, proactiveAllowed } from "../src/brief.ts";
import { learn, threadBriefVars, writeVars } from "../src/features.ts";
import {
  EMPTY_MEMORY,
  type Memory,
  normalizeMemory,
  renderContext,
  renderEvidence,
  renderMemory,
  shouldLearn,
} from "../src/memory.ts";
import { validateVars } from "../src/validate.ts";
import { mockModel } from "./helpers.ts";

const consent = { grantedAt: 1, version: 2, autoTriage: false, syncVoiceProfile: false };
const person = { name: "Sam Placeholder", addresses: ["sam@example.org"] };
const memory: Memory = {
  ...EMPTY_MEMORY,
  about: "Operations lead at a design studio.",
  voice: "Opens with 'Hi <first name>,'. Signs 'Sam'.",
  people: [{ email: "mia@example.com", note: "Books venues. Informal." }],
  facts: ["The offsite is in November 2026."],
};
const thread = {
  timezone: "Europe/Zurich",
  messages: [
    {
      from: { name: "Mia", email: "mia@example.com" },
      to: [{ email: "sam@example.org" }],
      date: Date.UTC(2026, 9, 14, 8),
      text: "Could you confirm the head count?",
    },
  ],
};

describe("memory", () => {
  it("clamps whatever a model or a synced blob holds", () => {
    const m = normalizeMemory({
      about: "a".repeat(5000),
      voice: 7,
      people: [
        { email: "MIA@Example.com", note: " Books\nvenues " },
        { email: "mia@example.com", note: "duplicate" },
        { email: "not an address", note: "x" },
        { email: "lee@example.net", note: "" },
      ],
      facts: ["one", "one", "", 3],
    });
    expect(m.about).toHaveLength(1200);
    expect(m.voice).toBe("");
    expect(m.people).toEqual([{ email: "mia@example.com", note: "Books venues" }]);
    expect(m.facts).toEqual(["one"]);
    expect(normalizeMemory("garbage")).toEqual(EMPTY_MEMORY);
  });

  it("renders the context: identity, style, only the people of this conversation, facts", () => {
    const text = renderContext({
      person,
      memory,
      correspondents: [
        { email: "Mia@example.com", name: "Mia", sentCount: 12, receivedCount: 9, vip: true },
        { email: "sam@example.org" },
        { email: "new@example.net" },
      ],
    });
    expect(text).toBe(
      [
        "Name: Sam Placeholder",
        "Addresses: sam@example.org",
        "About: Operations lead at a design studio.",
        "Writing style: Opens with 'Hi <first name>,'. Signs 'Sam'.",
        "People in this conversation:",
        "- Mia <mia@example.com>: Books venues. Informal. Marked as VIP by the user. 12 sent to them, 9 received from them.",
        "- new@example.net: No earlier mail with them.",
        "Things to remember:",
        "- The offsite is in November 2026.",
      ].join("\n"),
    );
    expect(renderContext({ person })).toBe("Name: Sam Placeholder\nAddresses: sam@example.org");
  });

  it("cuts the context from the end, keeping identity", () => {
    const big = { ...memory, facts: Array.from({ length: 40 }, (_, i) => `${i} ${"x".repeat(150)}`) };
    const text = renderContext({
      person,
      memory: { ...big, about: "a".repeat(1200), voice: "v".repeat(2000) },
    });
    expect(Array.from(text).length).toBeLessThanOrEqual(8000);
    expect(text.startsWith("Name: Sam Placeholder")).toBe(true);
  });

  it("renders memory and evidence for learn", () => {
    expect(renderMemory(EMPTY_MEMORY)).toBeNull();
    expect(renderMemory(memory)).toContain("People:\n- mia@example.com: Books venues. Informal.");
    const evidence = renderEvidence([
      { to: ["Mia@example.com"], date: 1, text: "older" },
      { to: ["lee@example.net"], date: 2, text: "newer" },
    ]);
    expect(evidence).toBe("Sample 1\nTo: lee@example.net\n\nnewer\n\nSample 2\nTo: mia@example.com\n\nolder");
  });

  it("learns once at first, then at most daily and only from new sent mail", () => {
    const day = 24 * 60 * 60 * 1000;
    expect(shouldLearn(null, 0, 10)).toBe(false);
    expect(shouldLearn(null, 5, 10)).toBe(true);
    const m = { ...memory, learnedAt: 1000, seenUntil: 900 };
    expect(shouldLearn(m, 900, 1000 + 2 * day)).toBe(false);
    expect(shouldLearn(m, 950, 1000 + day / 2)).toBe(false);
    expect(shouldLearn(m, 950, 1000 + day)).toBe(true);
  });

  it("learn returns a clamped memory and sets its own bookkeeping", async () => {
    const answer = JSON.stringify({
      about: "Runs operations.",
      voice: "Short.",
      people: [{ email: "MIA@example.com", note: "Venue contact." }],
      facts: ["Offsite in November."],
    });
    const { model, captured } = mockModel([answer]);
    const now = new Date(Date.UTC(2026, 9, 14));
    const out = await learn(
      {
        userName: "Sam",
        timezone: "UTC",
        memory: null,
        samples: [{ to: ["mia@example.com"], date: 4242, text: "Hi Mia" }],
        now,
      },
      {
        settings: {
          profiles: [{ profileId: "p", label: "p", kind: "anthropic", models: {}, keyOnDevices: [] }],
          routes: [{ feature: "default", profileId: "p", enabled: true }],
          consent,
        },
        keyFor: () => "k",
        languageModelFor: () => model,
      },
    );
    expect(out).toEqual({
      v: 1,
      about: "Runs operations.",
      voice: "Short.",
      people: [{ email: "mia@example.com", note: "Venue contact." }],
      facts: ["Offsite in November."],
      learnedAt: now.getTime(),
      seenUntil: 4242,
    });
    expect(JSON.stringify(captured.calls[0]!.prompt)).toContain("Sample 1");
  });
});

describe("brief", () => {
  it("builds valid vars for brief and write", () => {
    const b = threadBriefVars({
      thread,
      replies: true,
      person,
      memory,
      now: new Date(Date.UTC(2026, 9, 14, 9)),
    });
    expect(b.today).toBe("2026-10-14");
    expect(b.replies).toBe("yes");
    expect(validateVars("thread_brief", b).ok).toBe(true);
    const w = writeVars({ instruction: "yes, 14 people", thread, person });
    expect(w.draft).toBeNull();
    expect(validateVars("write", w).ok).toBe(true);
    expect(validateVars("write", writeVars({ instruction: "hello", person })).ok).toBe(true);
  });

  it("needs the newer consent, and can be turned off", () => {
    expect(proactiveAllowed(consent)).toBe(true);
    expect(proactiveAllowed({ ...consent, version: 1 })).toBe(false);
    expect(proactiveAllowed({ ...consent, proactive: false })).toBe(false);
    expect(proactiveAllowed({ autoTriage: false, syncVoiceProfile: false })).toBe(false);
  });

  it("prepares mail that wants an answer or is long, and skips the rest", () => {
    const base = { consent, messageCount: 1, lastFromSelf: false, textChars: 200 };
    expect(briefPlan(base)).toEqual({ run: true, replies: true });
    expect(briefPlan({ ...base, lastFromSelf: true })).toEqual({ run: false, replies: false });
    expect(briefPlan({ ...base, lastFromSelf: true, messageCount: 4 })).toEqual({
      run: true,
      replies: false,
    });
    expect(briefPlan({ ...base, lastFromSelf: true, textChars: 3000 })).toEqual({
      run: true,
      replies: false,
    });
    const news = { category: "newsletters", needsReply: false };
    expect(briefPlan({ ...base, triage: news, textChars: 9000 })).toEqual({ run: false, replies: false });
    expect(briefPlan({ ...base, triage: { ...news, needsReply: true } })).toEqual({
      run: true,
      replies: true,
    });
    expect(briefPlan({ ...base, consent: { ...consent, version: 1 } }).run).toBe(false);
  });

  it("normalizes partial answers", () => {
    expect(
      normalizeBrief({ tldr: "Mia asks", replies: [{ label: "Yes" }, { label: "", body: "Hi" }] }),
    ).toEqual({
      tldr: "Mia asks",
      points: [],
      asks: [],
      deadlines: [],
      replies: [{ label: "Reply", body: "Hi" }],
    });
  });

  it("runs once per stamp, streams partials, stores the result and reuses it", async () => {
    const saved = new Map<string, string>();
    const storage = {
      get: async (k: string) => saved.get(k) ?? null,
      set: async (k: string, v: string) => void saved.set(k, v),
    };
    const store = createBriefStore({ storage });
    const stamp = briefStamp({ lastMessageId: "m1", messageCount: 1 }, true);
    let runs = 0;
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const run = async function* (): AsyncGenerator<AaspEvent> {
      runs++;
      yield { event: "partial", data: { object: { tldr: "Mia asks for" } } };
      await gate;
      yield {
        event: "done",
        data: {
          text: null,
          object: {
            tldr: "Mia asks for the head count.",
            points: [],
            asks: ["Confirm"],
            deadlines: [],
            replies: [],
          },
          usage: { inputTokens: 1, outputTokens: 1 },
          finishReason: "stop",
        },
      };
    };
    expect(store.get("t", stamp)).toEqual({ status: "idle" });
    store.ensure("t", stamp, run);
    store.ensure("t", stamp, run);
    await new Promise((r) => setTimeout(r, 5));
    expect(store.get("t", stamp)).toMatchObject({ status: "running", brief: { tldr: "Mia asks for" } });
    release();
    await new Promise((r) => setTimeout(r, 5));
    expect(store.get("t", stamp)).toMatchObject({ status: "done", brief: { asks: ["Confirm"] } });
    expect(runs).toBe(1);
    // Another stamp (a new message) is a different brief.
    expect(store.get("t", `${stamp}x`)).toEqual({ status: "idle" });

    const second = createBriefStore({ storage });
    second.ensure("t", stamp, run);
    await new Promise((r) => setTimeout(r, 5));
    expect(second.get("t", stamp).status).toBe("done");
    expect(runs).toBe(1);
  });

  it("reports an error and retries", async () => {
    const store = createBriefStore();
    let fail = true;
    const run = async function* (): AsyncGenerator<AaspEvent> {
      if (fail)
        yield {
          event: "error",
          data: { code: "quota_exceeded", message: "Out of budget.", retryable: false },
        };
      else
        yield {
          event: "done",
          data: {
            text: null,
            object: { tldr: "ok" },
            usage: { inputTokens: 0, outputTokens: 0 },
            finishReason: "stop",
          },
        };
    };
    store.ensure("t", "s", run);
    await new Promise((r) => setTimeout(r, 5));
    expect(store.get("t", "s")).toMatchObject({ status: "error", code: "quota_exceeded" });
    fail = false;
    store.retry("t", "s", run);
    await new Promise((r) => setTimeout(r, 5));
    expect(store.get("t", "s")).toMatchObject({ status: "done", brief: { tldr: "ok" } });
  });
});
