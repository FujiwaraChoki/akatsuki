import { describe, expect, it } from "vitest";
import {
  buildPage,
  type PageInput,
  type PageParagraph,
  type PastEvent,
  pageDate,
  pageOrder,
  paragraphText,
  pastDays,
  pastObject,
  pastTense,
  plainSentence,
  sentenceText,
} from "../src/page.ts";
import { buildRun, NEW_SESSION, type RunMail } from "../src/run.ts";
import { parseWhen } from "../src/time.ts";
import type { Addr, PilotHomeItem, PilotRow } from "../src/types.ts";
import { brief, bulk, DAY, HOUR, ME, NOW, P, row, TZ } from "./fixtures.ts";

const CTX = { now: NOW, timeZone: TZ, myEmails: ME };
const home = (thread: PilotRow, reason: PilotHomeItem["reason"] = "asked"): PilotHomeItem => ({
  thread,
  section: "reply",
  reason,
});
const MAIL: RunMail<PilotRow> = {
  items: [
    home(row("ravi", P.ravi, { snippet: "Hi Sami, can you lead the portfolio review? By Thursday please." })),
    home(row("lena", P.lena, { subject: "Migration", snippet: "Is four weeks eno" }), "unanswered"),
    home(row("mara", P.mara, { subject: "Re: Lease" }), "returned"),
  ],
  inbox: [
    row("tomas", P.tomas, { subject: "Dinner", snippet: "Table is booked for 12:30. See you th" }),
    ...[1, 2, 3, 4, 5, 6].map((i) => bulk(`n${i}`, `Letter ${i}`, "newsletters")),
    bulk("r1", "Digitec", "receipts"),
    bulk("r2", "SBB", "receipts"),
    bulk("g1", "GitHub", "notifications"),
  ],
};
const page = (extra: Partial<PageInput<PilotRow>> = {}, mail = MAIL): PageParagraph[] =>
  buildPage({ run: buildRun(mail, new Map(), NEW_SESSION, CTX), now: NOW, timeZone: TZ, ...extra });
const texts = (p: PageParagraph[]) => Object.fromEntries(p.map((x) => [x.kind, paragraphText(x)]));

describe("today without AI", () => {
  it("is written from sender, reason and snippet", () => {
    expect(texts(page())).toEqual({
      needs:
        "Three people wrote to you. Ravi asks: “Can you lead the portfolio review?” Lena wrote about “Migration”. The conversation with Mara about “Lease” is back.",
      knowing: "Worth knowing. Tomas wrote about “Dinner”: “Table is booked for 12:30.”",
      aside: "Set aside. Six newsletters, two receipts and one notification.",
    });
  });
  it("sets ink by what may be skipped", () => {
    expect(page().map((p) => [p.kind, [...new Set(p.sentences.map((s) => s.ink))]])).toEqual([
      ["needs", ["full"]],
      ["knowing", ["soft"]],
      ["aside", ["faint"]],
    ]);
  });
  it("leaves paragraphs out when they are empty", () => {
    expect(texts(page({}, { items: [], inbox: [] }))).toEqual({ needs: "Nobody needs you." });
  });
  it("says who needs an answer only when something has judged that", () => {
    const mail = { items: [home(row("a", P.ravi)), home(row("b", P.lena), "unanswered")], inbox: [] };
    const lead = (extra: Partial<PageInput<PilotRow>>, m: RunMail<PilotRow> = mail) =>
      sentenceText(page(extra, m)[0]!.sentences[0]!);
    expect(lead({})).toBe("Two people wrote to you.");
    expect(lead({ threadBriefs: new Map([["a", brief({ tldr: "x" })]]) })).toBe("Two people need you.");
    expect(lead({ judged: false })).toBe("Two people wrote to you.");
    const triaged = row("a", P.ravi, { triage: { category: "personal", needsReply: true } });
    expect(lead({}, { items: [home(triaged)], inbox: [] })).toBe("One person needs you.");
    // The rows still carry a triage from before; the AI is off now.
    expect(lead({ judged: false }, { items: [home(triaged)], inbox: [] })).toBe("One person wrote to you.");
    expect(lead({ judged: false }, { items: [], inbox: [] })).toBe("Nobody is waiting for an answer.");
  });
  it("counts people once, and machines as conversations", () => {
    const lead = (...items: PilotHomeItem[]) =>
      sentenceText(page({ judged: true }, { items, inbox: [] })[0]!.sentences[0]!);
    expect(lead(home(row("a", P.ravi)))).toBe("One person needs you.");
    expect(lead(home(row("a", P.ravi)), home(row("b", P.ravi)))).toBe("One person needs you.");
    expect(lead(home(row("a", P.ravi)), home(row("b", { email: "no-reply@bank.example" })))).toBe(
      "Two conversations need you.",
    );
  });
  it("never quotes a sentence the snippet cut off", () => {
    const say = (snippet: string, subject = "") =>
      plainSentence(row("x", P.lena, { snippet, subject }), { firstName: "Lena" });
    expect(say("I will send the con")).toBe("Lena wrote to you.");
    expect(say("I will send the con", "Contract")).toBe("Lena wrote about “Contract”.");
    expect(say("Done. I will send the con")).toBe("Lena wrote: “Done.”");
    expect(say("", "Lunch?")).toBe("Lena wrote about “Lunch?”");
    expect(say("Morning, Two things: Could you call me? Than")).toBe("Lena asks: “Could you call me?”");
  });
  it("leaves the first line out when it should be short and there is a subject", () => {
    const say = (subject: string) =>
      plainSentence(
        row("x", P.lena, { snippet: "Done. All of it went out.", subject }),
        { firstName: "Lena" },
        undefined,
        true,
      );
    expect(say("Contract")).toBe("Lena wrote about “Contract”.");
    expect(say("")).toBe("Lena wrote: “Done.”");
  });
  it("machines send, they do not write", () => {
    const invite = bulk("c", "Calendar", "calendar", {
      subject: "Invitation: kickoff",
      snippet: "Hi. Come.",
    });
    expect(plainSentence(invite, { firstName: "Calendar" })).toBe("Calendar sent “Invitation: kickoff”.");
    const day = pastDays([{ ...invite, lastMessageAt: NOW - DAY }], CTX)[0]!;
    expect(paragraphText(day.paragraph)).toBe("Calendar sent “Invitation: kickoff”.");
  });
});

describe("today with AI", () => {
  const BRIEF = {
    segments: [
      { text: "Lena", threadId: "lena" },
      { text: " asks whether four weeks is enough. ", threadId: null },
      { text: "Mara", threadId: "mara" },
      { text: " and ", threadId: null },
      { text: "Tomas", threadId: "tomas" },
      { text: " both wrote.", threadId: null },
    ],
    what: { ravi: "Ravi wants a yes on leading the portfolio review by Thursday" },
  };
  it("uses the item line, then the prose about one conversation, then its brief, then the local sentence", () => {
    const p = page({
      brief: BRIEF,
      threadBriefs: new Map([["mara", brief({ tldr: "Mara needs the lease." })]]),
    });
    expect(texts(p)).toMatchObject({
      needs:
        "Three people need you. Ravi wants a yes on leading the portfolio review by Thursday. Lena asks whether four weeks is enough. Mara needs the lease.",
      knowing: "Worth knowing. Tomas wrote about “Dinner”: “Table is booked for 12:30.”",
    });
  });
  it("marks the name, as a whole word", () => {
    const al = row("al", { name: "Al Green", email: "al@green.example" });
    const p = page(
      { brief: { segments: [], what: { al: "Also Al is late" } } },
      { items: [home(al)], inbox: [] },
    );
    expect(p[0]!.sentences[1]!.segments).toEqual([
      { text: "Also ", threadIds: [] },
      { text: "Al", threadIds: ["al"] },
      { text: " is late.", threadIds: [] },
    ]);
  });
  it("a brief that has only started changes nothing", () => {
    expect(texts(page({ brief: { segments: [], what: {} } }))).toEqual(texts(page()));
  });
});

it("every conversation is on the page exactly once", () => {
  const people = Object.values(P);
  const inbox = Array.from({ length: 40 }, (_, i) =>
    i % 3 === 0
      ? bulk(`b${i}`, `Sender ${i}`, ["newsletters", "updates", undefined][i % 9 === 0 ? 0 : i % 2 ? 1 : 2])
      : row(`p${i}`, people[i % people.length]!, { lastMessageAt: NOW - i * HOUR }),
  );
  const ids = page({}, { items: MAIL.items, inbox })
    .flatMap((p) => p.sentences.flatMap((s) => s.threadIds))
    .sort();
  expect(ids).toEqual([...MAIL.items.map((i) => i.thread._id), ...inbox.map((t) => t._id)].sort());
});

describe("rewriting as you go", () => {
  const events: PastEvent[] = [
    { kind: "replied", threadIds: ["lena"], names: ["Lena"], stance: "Accept" },
    { kind: "archived", threadIds: ["n1", "n2"], names: ["Letter 1", "Letter 2"], category: "newsletters" },
  ];
  it("a sentence is rewritten where it stood", () => {
    const order = pageOrder(page());
    const left = { ...MAIL, items: MAIL.items.filter((i) => i.thread._id !== "lena") };
    const p = page({ events, order }, left)[0]!;
    expect(p.sentences.map((s) => [s.id, s.role, s.ink])).toEqual([
      ["lead:needs", "lead", "full"],
      ["ravi", "person", "full"],
      ["lena", "done", "faint"],
      ["mara", "person", "full"],
      ["n1", "done", "faint"],
    ]);
    expect(paragraphText(p)).toContain(
      "You told Lena yes. The conversation with Mara about “Lease” is back.",
    );
  });
  it("without an order, what was done comes last", () => {
    expect(texts(page({ events }, { items: [], inbox: [] })).needs).toBe(
      "Nobody needs you. You told Lena yes. You archived two newsletters.",
    );
  });
  it("a conversation that came back needs you again", () => {
    const p = page({ events: [events[0]!] })[0]!;
    expect(p.sentences.filter((s) => s.id === "lena").map((s) => s.role)).toEqual(["person"]);
  });
});

describe("pastTense", () => {
  const say = (e: PastEvent) => pastTense(e, { now: NOW, timeZone: TZ });
  const ravi = { threadIds: ["r"], names: ["Ravi"] };
  it.each([
    ["Accept", "You told Ravi yes."],
    ["Say yes", "You told Ravi yes."],
    ["Decline", "You told Ravi no."],
    ["Decline politely", "You told Ravi no."],
    ["Ask for a new date", "You asked Ravi for a new date."],
    ["Ask whether it can wait", "You asked Ravi whether it can wait."],
    ["Ask Ravi for details", "You asked Ravi for details."],
    ["Request more details", "You asked Ravi for more details."],
    ["Suggest Friday", "You suggested Friday to Ravi."],
    ["Propose a call", "You proposed a call to Ravi."],
    ["Confirm Thursday", "You confirmed Thursday with Ravi."],
    ["Offer help", "You offered Ravi help."],
    ["Thank them", "You thanked Ravi."],
    // Never more than the name of the reply says.
    ["Accept with conditions", "You answered Ravi."],
    ["Need more time", "You answered Ravi."],
    [null, "You answered Ravi."],
  ])("replied with %s", (stance, want) => expect(say({ kind: "replied", ...ravi, stance })).toBe(want));

  const lena = { threadIds: ["l"], names: ["Lena"] };
  const many = (n: number, names: string[], category?: string) => ({
    threadIds: Array.from({ length: n }, (_, i) => `t${i}`),
    names,
    category,
  });
  it.each<[PastEvent, string]>([
    [{ kind: "wrote", ...lena, subject: "Re: Moving dinner" }, "You wrote to Lena about “Moving dinner”."],
    [{ kind: "wrote", ...lena }, "You wrote to Lena."],
    [
      { kind: "scheduled", ...lena, at: parseWhen("tomorrow 9am", NOW, TZ)! },
      "Your message to Lena goes out tomorrow at 09:00.",
    ],
    [{ kind: "snoozed", ...lena, until: parseWhen("monday", NOW, TZ)! }, "You put Lena off until Monday."],
    [
      { kind: "snoozed", ...many(2, ["Lena", "Ravi"]), until: parseWhen("tonight", NOW, TZ)! },
      "You put Lena and Ravi off until this evening.",
    ],
    [
      { kind: "snoozed", ...many(3, ["Lena"]), until: parseWhen("tomorrow", NOW, TZ)! },
      "You put three conversations with Lena off until tomorrow.",
    ],
    [
      { kind: "reminded", ...lena, at: parseWhen("friday", NOW, TZ)! },
      "You set a reminder about the conversation with Lena for Friday.",
    ],
    [{ kind: "labelled", ...lena, label: "Taxes" }, "You labelled the conversation with Lena Taxes."],
    [{ kind: "archived", ...many(6, [], "newsletters") }, "You archived six newsletters."],
    [{ kind: "archived", ...lena }, "You archived the conversation with Lena."],
    [{ kind: "archived", ...many(12, ["a", "b", "c", "d"]) }, "You archived 12 conversations."],
    [{ kind: "trashed", ...many(1, ["SBB"], "receipts") }, "You moved one receipt to the trash."],
    [{ kind: "spam", ...lena }, "You reported the conversation with Lena as spam."],
    [{ kind: "read", ...many(2, ["Lena"]) }, "You marked two conversations with Lena as read."],
    [{ kind: "unread", ...lena }, "You marked the conversation with Lena as unread."],
    [{ kind: "starred", ...lena }, "You starred the conversation with Lena."],
    [{ kind: "unstarred", ...lena }, "You removed the star from the conversation with Lena."],
  ])("%o", (event, want) => expect(say(event)).toBe(want));

  it("takes its object from the rows", () => {
    expect(pastObject([bulk("a", "A", "newsletters"), bulk("b", "B", "newsletters")], ME)).toEqual({
      threadIds: ["a", "b"],
      names: ["A", "B"],
      category: "newsletters",
    });
    const personal = row("l", P.lena, { triage: { category: "personal", needsReply: true } });
    expect(pastObject([personal], ME)).toEqual({ threadIds: ["l"], names: ["Lena"], category: null });
    expect(pastObject([personal, bulk("a", "A", "newsletters")], ME).category).toBeNull();
  });
});

it.each([
  ["Say yes", "You told Ravi yes."],
  ["Yes to both", "You told Ravi yes."],
  ["Yes, I will drive", "You told Ravi yes."],
  ["Accept 7.2", "You told Ravi yes."],
  ["Say no, offer a name", "You told Ravi no."],
  ["No, but later", "You answered Ravi."],
  ["Yes, but after the 5th", "You answered Ravi."],
  ["Ask for French first", "You asked Ravi for French first."],
  ["Launch on the 11th", "You answered Ravi."],
])("the reply called %s: %s", (stance, said) => {
  expect(pastTense({ kind: "replied", threadIds: ["r"], names: ["Ravi"], stance }, CTX)).toBe(said);
});

describe("earlier days", () => {
  const mine = (id: string, to: Addr, extra: Partial<PilotRow>) =>
    row(id, { email: "sami@example.com" }, { participants: [{ email: "sami@example.com" }, to], ...extra });
  const rows = [
    row("today", P.ravi),
    mine("budget", P.aiko, { subject: "Budget", lastMessageAt: NOW - DAY }),
    row("train", P.tomas, { subject: "Re: Train", lastMessageAt: NOW - DAY - HOUR }),
    bulk("n1", "A", "newsletters", { lastMessageAt: NOW - DAY }),
    bulk("n2", "B", "newsletters", { lastMessageAt: NOW - DAY }),
    bulk("r1", "SBB", "receipts", { lastMessageAt: NOW - DAY - HOUR }),
    row("lena", P.lena, { subject: "", lastMessageAt: NOW - 3 * DAY }),
    ...Object.values(P).map((p, i) =>
      row(`w${i}`, p, { subject: `S${i}`, lastMessageAt: NOW - 10 * DAY - i }),
    ),
  ];
  const days = pastDays(rows, CTX);
  it("are short, dated and in the past tense", () => {
    expect(days.map((d) => [d.id, d.title, paragraphText(d.paragraph)])).toEqual([
      [
        "2026-12-21",
        "Yesterday",
        "You wrote to Aiko about “Budget”. Tomas wrote about “Train”. Two newsletters and one receipt came in.",
      ],
      ["2026-12-19", "Saturday", "Lena wrote to you."],
      [
        "2026-12-12",
        "12 December",
        "Ravi wrote about “S0”, Lena about “S1”, Mara about “S2”, Tomas about “S3”, and two more wrote.",
      ],
    ]);
  });
  it("hold every older row once, whatever comes in twice", () => {
    const ids = pastDays([...rows, ...rows], CTX).flatMap((d) =>
      d.paragraph.sentences.flatMap((s) => s.threadIds),
    );
    expect(ids.sort()).toEqual(
      rows
        .slice(1)
        .map((r) => r._id)
        .sort(),
    );
  });
  it("say the verb once, and it again where it changes", () => {
    const at = (h: number) => ({ lastMessageAt: NOW - DAY - h * HOUR });
    const text = (...list: PilotRow[]) => paragraphText(pastDays(list, CTX)[0]!.paragraph);
    expect(
      text(
        mine("a", P.aiko, { subject: "Budget", ...at(0) }),
        mine("b", P.tomas, { subject: "Lunch?", ...at(1) }),
        mine("c", P.mara, { subject: "", ...at(2) }),
      ),
    ).toBe("You wrote to Aiko about “Budget”, to Tomas about “Lunch?”, and to Mara.");
    expect(
      text(
        row("a", P.ravi, { subject: "A", ...at(0) }),
        row("b", P.lena, { subject: "", ...at(1) }),
        row("c", P.mara, { subject: "C", ...at(2) }),
      ),
    ).toBe("Ravi wrote about “A”, Lena wrote to you, and Mara wrote about “C”.");
    expect(
      text(row("a", P.ravi, { subject: "A", ...at(0) }), row("b", P.lena, { subject: "B", ...at(1) })),
    ).toBe("Ravi wrote about “A” and Lena about “B”.");
  });
  it("names everyone the person wrote to", () => {
    const all = row("all", P.ravi, {
      subject: 'The "short" list',
      participants: [P.ravi, P.lena, { email: "sami@example.com" }],
      lastFrom: { email: "sami@example.com" },
      lastMessageAt: NOW - DAY,
    });
    expect(paragraphText(pastDays([all], CTX)[0]!.paragraph)).toBe(
      "You wrote to Ravi and Lena about “The ‘short’ list”.",
    );
  });
  it("a note to oneself", () => {
    const self = row(
      "me",
      { name: "Sami", email: "sami@example.com" },
      { subject: "Week", lastMessageAt: NOW - DAY },
    );
    expect(paragraphText(pastDays([self], CTX)[0]!.paragraph)).toBe("You wrote to yourself about “Week”.");
  });
  it("change at midnight in the person's zone", () => {
    const late = row("x", P.lena, { lastMessageAt: Date.parse("2026-12-21T23:30:00Z") });
    expect(pastDays([late], CTX)).toEqual([]);
    expect(pastDays([late], { ...CTX, timeZone: "UTC" })).toHaveLength(1);
  });
});

it("pageDate", () => {
  expect(pageDate(NOW, TZ)).toEqual({ weekday: "Tuesday", date: "22 December" });
});
