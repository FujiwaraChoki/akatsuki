import { validateOutput, validateVars } from "@akatsuki/ai";
import { describe, expect, it } from "vitest";
import { READY_MAILBOX, SHOWCASE_NOW } from "../src/index.ts";
import { briefOf, context, homeVars, memoryStore, object, store, transcriptOf, write } from "./helpers.ts";

const FIVE = ["ravi-portfolio", "ines-contract", "lena-kickoff", "tomas-launch", "mara-christmas"];
/** What no letter may contain, whatever was asked for. */
const BROKEN =
  /[{}]|<date>|undefined|null| {2}|\.\.|\byou (?:you|is|has|was)\b|\bi\b|One more thing: (?:I|you)\b/;

describe("thread_brief", () => {
  it("answers in the shape of the prompt for every conversation", () => {
    for (const c of READY_MAILBOX.conversations) {
      const vars = {
        transcript: transcriptOf(c.id),
        context: context(),
        today: "2026-12-23",
        replies: "yes",
      };
      expect(validateVars("thread_brief", vars), c.id).toMatchObject({ ok: true });
      expect(validateOutput("thread_brief", briefOf(c.id)), c.id).toMatchObject({ ok: true });
      expect(briefOf(c.id).tldr, c.id).toBe(c.brief.tldr);
    }
  });

  it("offers three different letters in Sami's voice", () => {
    for (const id of FIVE) {
      const { replies, asks } = briefOf(id);
      expect(asks.length).toBeGreaterThan(0);
      expect(new Set(replies.map((r) => r.label)).size).toBe(3);
      expect(new Set(replies.map((r) => r.body)).size).toBe(3);
      for (const r of replies) {
        expect(r.body).toMatch(/^(?:Hi|Dear) [\w ]+,\n\n/);
        expect(r.body).toMatch(/\nSami$/);
        expect(r.body).not.toMatch(BROKEN);
      }
    }
    expect(briefOf("lena-kickoff").replies[0]!.body).toContain("[time]");
  });

  it("knows when Sami has answered, and prepares nothing then", () => {
    const transcript = transcriptOf("ravi-portfolio", [
      { from: "me", text: "Hi Ravi,\n\nYes, gladly.\n\nSami" },
    ]);
    const b = object("thread_brief", { transcript, context: context(), today: "2026-12-23", replies: "yes" });
    expect(b).toMatchObject({ asks: [], deadlines: [], replies: [] });
  });

  it("stays with the text of a message it does not know", () => {
    const transcript =
      "From: Pat Doe <pat@example.com>\nDate: 2026-12-23T09:00:00+01:00\nTo: Sami Brandt <sami@northlight.example.com>\n\nHi Sami,\n\nThe keys are at the front desk. Can you collect them before six?\n\nPat";
    const b = object("thread_brief", {
      transcript,
      context: context(),
      today: "2026-12-23",
      replies: "yes",
    }) as ReturnType<typeof briefOf>;
    expect(b.tldr).toBe("Pat writes: “The keys are at the front desk.”");
    expect(b.asks).toEqual(["Answer: “Can you collect them before six?”"]);
    expect(b.replies).toHaveLength(3);
  });
});

describe("write", () => {
  const draft = (id: string) => briefOf(id).replies[0]!.body;

  it("never breaks a letter, whatever it is asked", () => {
    const instructions = [
      "make it shorter",
      "warmer",
      "more formal",
      "decline",
      "yes",
      "yes, but after the 5th",
      "add that I am away Friday",
      "ask for a call",
      "I need more time",
      "ask if she can send the files by Monday",
      "tell them I will be ten minutes late",
      "say thanks",
      "make it better",
      "in German",
      "remove the part about lunch",
      "make it Thursday instead",
      "wish them a happy new year",
      "asdf",
    ];
    for (const c of READY_MAILBOX.conversations.filter((x) => !x.at?.includes("spam")))
      for (const i of instructions) {
        expect(write(c.id, i), `${c.id}: ${i}`).not.toMatch(BROKEN);
        const b = briefOf(c.id).replies[0]?.body;
        if (b) expect(write(c.id, i, b), `${c.id}, draft: ${i}`).not.toMatch(BROKEN);
      }
  });

  it("makes a letter shorter, warmer and more formal", () => {
    for (const id of FIVE) {
      const d = draft(id);
      expect(write(id, "make it shorter", d).length).toBeLessThan(d.length);
      expect(write(id, "a bit warmer", d).length).toBeGreaterThan(d.length);
      expect(write(id, "more formal", d)).toMatch(/Kind regards,\nSami Brandt$/);
    }
    expect(write("lena-kickoff", "make it shorter", draft("lena-kickoff"))).toContain("[time]");
  });

  it("follows decisions", () => {
    expect(write("ravi-portfolio", "decline")).toContain("I have to say no this time");
    expect(write("ravi-portfolio", "yes, but after the 5th")).toContain("until after 5 January");
    expect(write("ravi-portfolio", "ask for a call")).toContain("Could we speak");
    expect(write("tomas-launch", "wait for the 18th")).toContain("18 January");
    expect(write("tomas-launch", "launch on the 11th")).toContain("11 January");
  });

  it("adds, combines and fills in", () => {
    const d = draft("ravi-portfolio");
    expect(write("ravi-portfolio", "add that I am away Friday", d)).toContain("I am away on Friday.");
    const both = write("ravi-portfolio", "make it shorter, and add that I am away on Friday", d);
    expect(both).toContain("I am away on Friday.");
    expect(both).not.toContain("Forty minutes");
    expect(write("lena-kickoff", "10:30", draft("lena-kickoff"))).toContain("10:30 on Tuesday 5 January");
    expect(write("lena-kickoff", "make it at eleven", draft("lena-kickoff"))).not.toContain("[time]");
  });

  it("writes new letters", () => {
    const kwame = ["Kwame Mensah <kwame.mensah@example.net>"];
    expect(write(null, "dinner on Saturday at eight", null, kwame)).toContain(
      "dinner with me on Saturday at eight?",
    );
    expect(write(null, "introduce Hanna and Ravi")).toMatch(/^Hi Hanna, hi Ravi,/);
    expect(
      write(null, "follow up on the invoice", null, ["Aiko Sato <aiko.sato@kumo.example.net>"]),
    ).toContain("2026-134");
    expect(write(null, "follow up on the invoice", null, ["Pat <pat@example.com>"])).toContain(
      "[invoice number]",
    );
    expect(
      write(null, "tell her I am away from 11 to 15 February", null, [
        "Lena Fischer <lena.fischer@brightwater.example.org>",
      ]),
    ).toContain("I am away from 11 to 15 February.");
    for (const i of [
      "thank them for the photos",
      "cancel lunch",
      "sorry for the late reply",
      "the poster",
      "happy birthday",
      "coffee next week",
      "move dinner to Friday",
      "asdf",
      "ask when the shop opens",
    ])
      expect(write(null, i, null, kwame), i).not.toMatch(BROKEN);
  });
});

describe("write, where it once said the wrong thing", () => {
  const draft = (id: string) => briefOf(id).replies[0]!.body;
  const change = (id: string, instruction: string) => write(id, instruction, draft(id));

  it("does not contradict the letter it changes", () => {
    const only = change("ravi-portfolio", "I can only do Wednesday");
    expect(only).toContain("Thank you for asking me. I can only do Wednesday.");
    expect(only).not.toContain("Both days work");
    expect(change("ines-contract", "say I will sign today")).not.toContain("cannot agree");
    expect(change("mara-christmas", "say I can come at eleven")).toMatch(/there at eleven/);
  });

  it("changes the right date, fills the time and drops what is named", () => {
    const moved = change("ravi-portfolio", "change the 13th to the 12th");
    expect(moved).toContain("decks by 12 January");
    expect(moved).toContain("first on Wednesday");
    expect(change("lena-kickoff", "say 10:00 is good")).toMatch(/^10:00 on Tuesday/m);
    expect(change("lena-kickoff", "ten o'clock")).toMatch(/^Ten on Tuesday/m);
    const lunch = change("lena-kickoff", "no lunch");
    expect(lunch).toContain("Tuesday 5 January works well");
    expect(lunch).not.toMatch(/lunch|vegetarian/i);
    expect(change("kwame-lunch", "fix the grammar")).toBe(draft("kwame-lunch"));
    expect(change("sofia-photos", "send her my love")).toContain("I am sending you my love.");
  });

  it("treats a change to an empty sheet as a change to the first reply", () => {
    expect(write("ravi-portfolio", "remove the part about the decks")).not.toContain("decks");
    expect(write("ravi-portfolio", "shorter")).not.toContain("Forty minutes");
  });

  it("answers every unread person in German with their own letter", () => {
    for (const id of [...FIVE, "noah-demo", "aiko-budget", "kwame-lunch", "sofia-photos"])
      expect(change(id, "in German"), id).not.toContain("ausführlichen Antwort");
  });

  it("tells news as news in a new letter", () => {
    const to = ["Tomas Novak <tomas@northlight.example.com>"];
    const dinner = write(null, "dinner moves to eight", null, to);
    expect(dinner).toContain("Dinner moves to eight.");
    expect(dinner).not.toContain("Would you like");
    expect(write(null, "the train leaves at 9:02, meet at the station", null, to)).toContain(
      "The train leaves",
    );
    const keys = write(null, "ask for the keys back, and say thanks for watering the plants", null, to);
    expect(keys).toContain("Thank you for watering the plants.");
    expect(keys).toContain("Could you send me the keys back?");
  });
});

describe("the other features", () => {
  it("writes the page, one line for each item", () => {
    const { vars } = homeVars(store);
    const b = object("brief", vars) as {
      brief: { text: string; key: string | null }[];
      items: { key: string; what: string }[];
    };
    expect(validateVars("brief", vars)).toMatchObject({ ok: true });
    expect(validateOutput("brief", b)).toMatchObject({ ok: true });
    expect(b.brief[0]!.text).toBe("Five people are waiting on you. ");
    expect(
      b.brief
        .filter((s) => s.key)
        .map((s) => s.text)
        .sort(),
    ).toEqual(["Ines", "Lena", "Mara", "Ravi", "Tomas"]);
    expect(b.items).toHaveLength(vars.reasons!.split("\n").length);
  });

  it("sorts, searches, learns and rewrites in the shapes of the prompts", () => {
    const { vars } = homeVars(store);
    expect(validateOutput("triage", object("triage", { items: vars.items }))).toMatchObject({ ok: true });
    expect(validateOutput("learn", object("learn", {}))).toMatchObject({ ok: true });
    expect(validateOutput("voice_profile", object("voice_profile", {}))).toMatchObject({ ok: true });
    const t = { transcript: transcriptOf("ines-contract"), today: "2026-12-23" };
    expect(validateOutput("summarize", object("summarize", t))).toMatchObject({ ok: true });
    expect(validateOutput("extract_actions", object("extract_actions", t))).toMatchObject({ ok: true });
    expect(validateOutput("instant_reply", object("instant_reply", t))).toMatchObject({ ok: true });
  });

  it("turns sentences into searches that find the mail", () => {
    const labels = "Clients\nContracts\nReceipts\nTravel\nFamily\nFlat";
    for (const [query, id] of [
      ["who is waiting for an answer", "ravi-portfolio"],
      ["the contract from Halden", "ines-contract"],
      ["photos from Sofia", "sofia-photos"],
      ["train tickets to Basel", "rail-basel"],
      ["unread newsletters", "margins-41"],
      ["newsletters from today", "daybreak-wed"],
      ["mail from Lena last week", "lena-migration"],
      ["PDFs from Ines", "ines-contract"],
      ["what did I send to Clara", "clara-brief"],
      ["invoices that were paid", "ledgerly-halden"],
      ["my flight to Lisbon", "flight-lisbon"],
      ["grandma's recipe", "mum-recipe"],
      ["starred mail", "clara-brief"],
      ["everything from Kumo since November", "aiko-budget"],
      ["receipts this month", "books-order"],
      ["heating", "heating-check"],
    ] as const) {
      const vars = { query, today: "2026-12-23", timezone: "Europe/Zurich", labels, splits: "" };
      const a = object("nl_search", vars) as { query: string; explanation: string };
      expect(validateOutput("nl_search", a)).toMatchObject({ ok: true });
      const found = store.search(a.query, SHOWCASE_NOW);
      expect(found.unsupported, query).toEqual([]);
      expect(
        found.rows.map((r) => r._id),
        `${query} -> ${a.query}`,
      ).toContain(id);
      expect(a.explanation).toMatch(/^[A-Z].*\.$/);
    }
  });

  it("streams words at a pace one can see, or all at once", async () => {
    const run = async (instant: boolean) => {
      const s = memoryStore("ready", { instant });
      const events = [];
      const start = performance.now();
      for await (const e of s.extras.api().streamFeature("write", {
        vars: {
          context: context(),
          instruction: "yes",
          transcript: transcriptOf("kwame-lunch"),
          draft: null,
        },
        promptVersion: 2,
      } as never))
        events.push(e.event);
      return { deltas: events.filter((e) => e === "delta").length, ms: performance.now() - start };
    };
    const slow = await run(false);
    expect(slow.deltas).toBeGreaterThan(8);
    expect(slow.ms).toBeGreaterThan(500);
    expect((await run(true)).deltas).toBe(1);
  });
});
