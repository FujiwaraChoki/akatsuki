import { describe, expect, it, vi } from "vitest";
import { type Intent, parseCommand } from "../src/command.ts";
import {
  type ActPlan,
  type Plan,
  type PlanContext,
  planCommand,
  planThreadIds,
  withoutItem,
} from "../src/plan.ts";
import type { PilotRow } from "../src/types.ts";
import { bulk, DAY, NOW, openRavi, P, planning, row } from "./fixtures.ts";

const NEWS = [1, 2, 3, 4, 5, 6].map((i) =>
  bulk(`n${i}`, `Letter ${i}`, "newsletters", { lastMessageAt: NOW - i * DAY }),
);
const ROWS: PilotRow[] = [
  row("ravi", P.ravi, { subject: "Re: Portfolio review" }),
  row("ravi2", P.ravi, { subject: "Desk", lastMessageAt: NOW - 3 * DAY }),
  row("lena", P.lena, { subject: "Migration" }),
  row("mara", P.mara, { subject: "", snippet: "The lease is attached" }),
  row("sofia", P.sofiaR),
  ...NEWS,
  bulk("r1", "Digitec", "receipts"),
];
const plan = (line: string, extra: Partial<PlanContext<PilotRow>> = {}, rows = ROWS): Promise<Plan> => {
  const ctx = planning<PilotRow>(extra);
  return planCommand(parseCommand(line, ctx), rows, ctx);
};
const act = async (...args: Parameters<typeof plan>): Promise<ActPlan> => {
  const p = await plan(...args);
  if (p.kind !== "act") throw new Error(`${p.kind}: ${p.title}`);
  return p;
};
const ids = (p: ActPlan) => planThreadIds(p).sort();

describe("what an action says and touches", () => {
  it.each<[string, string, string, number, boolean]>([
    ["archive the newsletters", "Archive six newsletters", "Archive 6", 6, true],
    ["delete the newsletters", "Move six newsletters to the trash", "Delete 6", 6, true],
    ["archive the receipts", "Archive the conversation with Digitec", "Archive", 1, false],
    ["archive Lena's mail", "Archive the conversation with Lena Fischer", "Archive", 1, false],
    ["archive everything from Ravi", "Archive two conversations from Ravi", "Archive 2", 2, true],
    ["archive everything except Ravi", "Archive ten conversations", "Archive 10", 10, true],
    [
      "archive everything except Ravi and the newsletters",
      "Archive four conversations",
      "Archive 4",
      4,
      true,
    ],
    ["delete the mail from Lena", "Move the conversation with Lena Fischer to the trash", "Delete", 1, true],
    ["mark Lena's mail as spam", "Report the conversation with Lena Fischer as spam", "Report", 1, true],
    ["mark everything as read", "Mark 12 conversations as read", "Mark 12 read", 12, true],
    ["star the mail from Lena", "Star the conversation with Lena Fischer", "Star", 1, false],
    ["snooze Lena until Monday", "Put Lena Fischer off until Monday", "Snooze", 1, false],
    ["snooze Ravi until tomorrow", "Put two conversations from Ravi off until tomorrow", "Snooze 2", 2, true],
    ["label the newsletters Taxes", "Label six newsletters Taxes", "Label 6", 6, true],
    [
      "remind me about Lena on Monday",
      "Remind you about the conversation with Lena Fischer on Monday",
      "Set reminder",
      1,
      false,
    ],
    ["archive the last 3 newsletters", "Archive three newsletters", "Archive 3", 3, true],
    ["archive the newsletters and everything from Lena", "Archive seven conversations", "Archive 7", 7, true],
  ])("%s", async (line, title, button, count, needsConfirm) => {
    const p = await act(line);
    expect([p.title, p.button, p.items.length, p.needsConfirm]).toEqual([title, button, count, needsConfirm]);
  });

  it("a place in what is on screen", async () => {
    const shown = ["lena", "ravi", "n1"];
    expect(ids(await act("star the first one", { shown }))).toEqual(["lena"]);
    expect(ids(await act("delete the last two", { shown }))).toEqual(["n1", "ravi"]);
    expect((await plan("star the first one")).kind).toBe("question");
  });

  it("results that were not handed over are not silently left out", async () => {
    const p = await act("delete those", { shown: ["lena", "from-a-search"] });
    expect([ids(p), p.partial]).toEqual([["lena"], true]);
  });

  it("'it all' is the open conversation, and words without content choose nothing", async () => {
    expect(ids(await act("delete it all", { open: openRavi }))).toEqual([openRavi.threadId]);
    expect((await plan("delete it all")).kind).not.toBe("act");
  });

  it("one conversation that nobody named still asks first", async () => {
    const one = [row("lena", P.lena, { lastMessageAt: NOW - DAY })];
    expect((await act("archive mail from yesterday", {}, one)).needsConfirm).toBe(true);
    expect((await act("archive everything", {}, one)).needsConfirm).toBe(true);
    expect((await act("archive Lena", {}, one)).needsConfirm).toBe(false);
  });

  it("says when nothing would change, and where it looked", async () => {
    const starred = [row("lena", P.lena, { labelKeys: ["sys:inbox", "sys:starred"] })];
    expect((await plan("star Lena", {}, starred)).title).toBe(
      "The conversation with Lena Fischer has a star already.",
    );
    expect((await plan("delete the promotions")).title).toBe(
      "There are no promotions to delete in the inbox.",
    );
  });

  it("a label belongs to an account: each conversation gets its own", async () => {
    const labels = [
      { _id: "work-travel", name: "Travel", accountId: "work" },
      { _id: "home-travel", name: "Travel", accountId: "home" },
      { _id: "work-clients", name: "Clients", accountId: "work" },
    ];
    const rows = [row("ravi", P.ravi, { accountId: "work" }), row("lena", P.lena, { accountId: "home" })];
    const one = await act("label Lena Travel", { labels }, rows);
    expect([one.params.label, one.params.labelIds]).toEqual([
      { _id: "home-travel", name: "Travel" },
      undefined,
    ]);
    const both = await act("label Lena and Ravi Travel", { labels }, rows);
    expect(both.params.labelIds).toEqual({ ravi: "work-travel", lena: "home-travel" });
    expect((await plan("label Lena Clients", { labels }, rows)).title).toBe(
      "There is no label called Clients in its account.",
    );
  });

  it("each item has a name and a short line, newest first", async () => {
    const p = await act("archive everything from Ravi");
    expect(p.items.map((i) => [i.threadIds, i.name, i.line])).toEqual([
      [["ravi"], "Ravi Menon", "Portfolio review"],
      [["ravi2"], "Ravi Menon", "Desk"],
    ]);
    expect((await act("archive Mara's mail")).items[0]!.line).toBe("The lease is attached");
  });

  it("carries what the action needs", async () => {
    expect((await act("label the receipts Taxes")).params).toMatchObject({
      verb: "label",
      label: { _id: "lab1", name: "Taxes" },
    });
    expect((await act("snooze Lena until Monday")).params.until).toBe(Date.parse("2026-12-28T07:00:00Z"));
  });

  it("leaves out what is already so", async () => {
    const rows = [
      row("a", P.lena, { labelKeys: ["sys:starred"], unreadCount: 0 }),
      row("b", P.lena),
      row("c", P.lena, { labelKeys: ["sys:trash"] }),
    ];
    expect(ids(await act("archive everything from Lena", {}, rows))).toEqual(["b"]);
    expect(ids(await act("mark everything from Lena as unread", {}, rows))).toEqual(["a"]);
    expect(ids(await act("star everything from Lena", {}, rows))).toEqual(["b"]);
    expect(ids(await act("delete everything from Lena", {}, rows))).toEqual(["a", "b"]);
  });

  it("the open conversation and the results on screen", async () => {
    const extra = { open: openRavi, shown: ["lena", "mara"] };
    expect(ids(await act("archive", extra))).toEqual(["ravi"]);
    expect(ids(await act("archive those", extra))).toEqual(["lena", "mara"]);
    expect((await act("delete this", extra)).needsConfirm).toBe(true);
    expect((await act("archive this", extra)).needsConfirm).toBe(false);
    for (const line of ["archive this", "delete", "archive those"])
      expect(await plan(line)).toMatchObject({ kind: "question", title: "Which conversations?" });
  });

  it("says so when only a part of the inbox is loaded", async () => {
    expect((await act("archive the newsletters", { complete: false })).partial).toBe(true);
    expect((await act("archive the newsletters")).partial).toBe(false);
    expect((await act("archive this", { complete: false, open: openRavi })).partial).toBe(false);
    expect((await plan("archive the invitations", { complete: false })).title).toBe(
      "There are no invitations to archive in the mail loaded so far.",
    );
  });

  it("does not call untriaged bulk mail a newsletter", async () => {
    const unread = bulk("u", "Mystery");
    expect(ids(await act("delete the newsletters", {}, [...ROWS, unread]))).not.toContain("u");
    const p = await act("archive the newsletters", {}, [unread]);
    expect([p.title, p.needsConfirm]).toEqual(["Archive the conversation with Mystery", true]);
  });
});

describe("taking conversations out", () => {
  it("rewrites the title and the button, and ends with one", async () => {
    let p = await act("archive the newsletters");
    p = withoutItem(p, "n1")!;
    expect([p.title, p.button]).toEqual(["Archive five newsletters", "Archive 5"]);
    for (const id of ["n2", "n3", "n4", "n5"]) p = withoutItem(p, id)!;
    expect([p.title, p.button, p.needsConfirm]).toEqual([
      "Archive the conversation with Letter 6",
      "Archive",
      false,
    ]);
    expect(p.items[0]!.removable).toBe(false);
    expect(withoutItem(p, "n6")).toBeNull();
  });
  it("trash always asks, down to the last one", async () => {
    let p = await act("delete everything from Ravi");
    expect(p.items.every((i) => i.removable)).toBe(true);
    p = withoutItem(p, "ravi")!;
    expect(p.needsConfirm).toBe(true);
  });
});

describe("questions instead of guesses", () => {
  it("asks which Sofia, and each choice is a finished intent", async () => {
    for (const line of [
      "delete everything from Sofia",
      "archive everything except Sofia",
      "tell Sofia yes",
      "write to Sofia about lunch",
      "archive the newsletters and everything from Sofia",
    ]) {
      const p = await plan(line);
      if (p.kind !== "question") throw new Error(line);
      expect(p.title).toBe("Which Sofia?");
      expect(p.choices.map((c) => [c.label, c.detail])).toEqual([
        ["Sofia Rossi", "sofia@rossi.example"],
        ["Sofia Lind", "sofia.lind@lind.example"],
      ]);
      for (const c of p.choices)
        expect((await planCommand(c.intent, ROWS, planning())).title).not.toMatch(/^Which/);
    }
    const p = await plan("delete everything from Sofia");
    const chosen = p.kind === "question" ? await planCommand(p.choices[0]!.intent, ROWS, planning()) : p;
    expect(chosen).toMatchObject({ kind: "act", needsConfirm: true });
    expect(ids(chosen as ActPlan)).toEqual(["sofia"]);
  });

  it("asks until when", async () => {
    const p = await plan("snooze Lena");
    if (p.kind !== "question") throw new Error(p.kind);
    expect(p.title).toBe("Until when?");
    expect(p.choices.map((c) => [c.label, c.detail])).toContainEqual(["Tomorrow", "Tomorrow"]);
    const later = await planCommand(p.choices[1]!.intent, ROWS, planning());
    expect(later.title).toBe("Put Lena Fischer off until tomorrow");
  });

  it("asks for a label that exists", async () => {
    const p = await plan("label the receipts as Travel");
    expect(p).toMatchObject({
      kind: "question",
      title: "There is no label called Travel. Use another one?",
      choices: [{ label: "Taxes" }, { label: "House move" }],
    });
  });

  it("does not act when the exception names nothing", async () => {
    expect(await plan("archive everything except the hotel booking")).toMatchObject({
      kind: "question",
      title: expect.stringContaining("could not find the hotel booking"),
    });
  });

  it.each([
    ["archive the invitations", "There are no invitations to archive."],
    ["archive everything from Tomas", "There is nothing from Tomas to archive."],
    ["archive the newsletters from Tomas", "There are no newsletters from Tomas to archive."],
    ["archive the newsletters about cooking", "Nothing matches “the newsletters about cooking”."],
  ])("nothing to do: %s", async (line, title) =>
    expect(await plan(line)).toMatchObject({ kind: "nothing", title }),
  );
});

describe("searching", () => {
  it("plain filters never search", async () => {
    const search = vi.fn(async () => []);
    const nlSearch = vi.fn(async () => ({ query: "x", explanation: "" }));
    for (const line of [
      "archive the newsletters",
      "delete everything from Ravi",
      "archive everything older than a week",
    ])
      await plan(line, { search, nlSearch });
    expect(search).not.toHaveBeenCalled();
    expect(nlSearch).not.toHaveBeenCalled();
  });

  it("other words go to nl_search, and the result always needs a yes", async () => {
    const nlSearch = vi.fn(async () => ({
      query: "from:mara lease",
      explanation: "Mail from Mara about a lease",
    }));
    const search = vi.fn(async () => [ROWS[3]!]);
    const p = await act("archive the thread about the offsite", { search, nlSearch });
    expect(nlSearch).toHaveBeenCalledWith("the thread about the offsite");
    expect(search).toHaveBeenCalledWith("from:mara lease");
    expect([ids(p), p.needsConfirm]).toEqual([["mara"], true]);
  });

  it("an exception stays out of the sentence and out of the result", async () => {
    const nlSearch = vi.fn(async () => ({ query: "offsite", explanation: "" }));
    const p = await act("archive everything about the offsite except Lena", {
      nlSearch,
      search: async () => ROWS.slice(0, 4),
    });
    expect(nlSearch).toHaveBeenCalledWith("everything about the offsite");
    expect(ids(p)).toEqual(["mara", "ravi", "ravi2"]);
  });

  it("without AI, or when it fails or answers nonsense, a local reading is searched", async () => {
    const search = vi.fn(async (_: string) => [ROWS[3]!]);
    await plan("find the lease Mara sent", { search });
    await plan("find the lease Mara sent", { search, nlSearch: () => Promise.reject(new Error("no")) });
    await plan("find the lease Mara sent", {
      search,
      nlSearch: async () => ({ query: "", explanation: "" }),
    });
    expect(search.mock.calls).toEqual(Array(3).fill(["from:mara@keller.example lease"]));
  });

  it("finding returns the rows, the query and what it means", async () => {
    const p = await plan("find the lease Mara sent", {
      nlSearch: async () => ({ query: "from:mara lease", explanation: "Mail from Mara about a lease" }),
      search: async () => [ROWS[3]!],
    });
    expect(p).toMatchObject({
      kind: "find",
      title: "One conversation for “the lease Mara sent”.",
      query: "from:mara lease",
      explanation: "Mail from Mara about a lease",
      guess: false,
    });
    expect(p.kind === "find" && p.rows).toEqual([ROWS[3]]);
    expect(await plan("boarding pass", { search: async () => [] })).toMatchObject({
      title: "Nothing found for “boarding pass”.",
      guess: true,
    });
  });

  it("typed operators are searched as typed", async () => {
    const nlSearch = vi.fn();
    const p = await plan("from:lena has:attachment", { nlSearch, search: async () => [] });
    expect(p).toMatchObject({ kind: "find", query: "from:lena has:attachment" });
    expect(nlSearch).not.toHaveBeenCalled();
  });

  it("a failed search is an error, never an empty result", async () => {
    const search = () => Promise.reject(new Error("offline"));
    for (const line of ["find the lease", "archive the thread about the offsite", "tell Tomas yes"])
      expect(await plan(line, { search })).toMatchObject({ kind: "error", retryable: true });
  });
});

describe("replies and letters", () => {
  it("replies to the newest conversation with someone", async () => {
    const p = await plan("tell Ravi yes");
    expect(p).toMatchObject({
      kind: "reply",
      title: "Reply to Ravi",
      threadId: "ravi",
      person: P.ravi,
      instruction: "yes",
    });
    expect(p.kind === "reply" && p.alternatives.map((a) => a.threadIds[0])).toEqual(["ravi2"]);
  });
  it("looks for older mail, then writes a new message", async () => {
    const old = row("old", P.tomas, { labelKeys: [] });
    expect(await plan("tell Tomas yes", { search: async () => [old] })).toMatchObject({ threadId: "old" });
    expect(await plan("tell Tomas yes", { search: async () => [] })).toMatchObject({
      kind: "compose",
      title: "Write to Tomas",
      recipients: [P.tomas],
      instruction: "yes",
    });
  });
  it("asks who someone unknown is", async () => {
    expect((await plan("tell Bob yes")).title).toBe("I do not know who Bob is. What is the address?");
    expect(await plan("write to Bob and Lena about dinner")).toMatchObject({
      kind: "compose",
      title: "Write to Lena and Bob",
      recipients: [P.lena],
      unresolved: ["Bob"],
      subjectHint: "Dinner",
    });
  });
  it("with a conversation open", async () => {
    expect(await plan("tell him yes", { open: openRavi })).toMatchObject({
      kind: "reply",
      threadId: "ravi",
      person: P.ravi,
    });
    expect(await plan("shorter", { open: openRavi })).toMatchObject({
      kind: "revise",
      instruction: "shorter",
    });
  });
});

it("the rest", async () => {
  expect(await plan("undo")).toMatchObject({ kind: "undo" });
  expect(await plan("go to sent")).toMatchObject({ kind: "navigate", to: "sent", title: "Sent" });
  expect(await plan("open Taxes")).toMatchObject({ kind: "navigate", to: "label", title: "Taxes" });
  expect(await plan("send it tomorrow")).toMatchObject({
    kind: "send",
    title: "Press Send to have it go out tomorrow.",
  });
  expect(await plan("send it")).toMatchObject({ kind: "send", at: null });
  expect(await plan("")).toMatchObject({ kind: "nothing" });
  const nobody: Intent = { kind: "reply", to: "open", instruction: "yes" };
  expect(await planCommand(nobody, ROWS, planning())).toMatchObject({ kind: "question" });
});

describe("senders", () => {
  const CAN = { can: new Set(["block", "unsubscribe", "forward"] as const) };
  it("are never blocked without a yes, one item each", async () => {
    const p = await act("block Ravi", CAN);
    expect(p).toMatchObject({
      title: "Block Ravi Menon",
      button: "Block",
      needsConfirm: true,
      consequence: "This conversation and everything new from them goes to the trash.",
    });
    expect(p.items.map((i) => [i.threadIds[0], i.sender?.email])).toEqual([["ravi", P.ravi.email]]);
  });
  it("lose their list only when they have one", async () => {
    const all = await act("unsubscribe from all newsletters", CAN);
    expect([all.title, all.button, all.items.length, all.needsConfirm]).toEqual([
      "Unsubscribe from six newsletters",
      "Unsubscribe 6",
      6,
      true,
    ]);
    const one = withoutItem(all, "n1")!;
    expect([one.title, one.button]).toEqual(["Unsubscribe from five newsletters", "Unsubscribe 5"]);
    const person = await plan("unsubscribe from Lena", CAN);
    expect(person).toMatchObject({
      kind: "question",
      title: "Lena Fischer is a person, not a mailing list.",
    });
    expect(person.kind === "question" && person.choices.map((c) => c.label)).toEqual(["Block Lena Fischer"]);
  });
  it("cannot be everyone", async () => {
    expect(await plan("block everyone", CAN)).toMatchObject({ kind: "question", choices: [] });
    expect(await plan("unsubscribe", CAN)).toMatchObject({
      kind: "question",
      title: "Which list should stop?",
    });
  });
  it("send people to the conversation where the interface cannot do it", async () => {
    expect(await plan("block Ravi")).toEqual({
      kind: "nothing",
      title: "Open the conversation with Ravi Menon to block them.",
    });
  });
  it("are looked for when their mail is not at hand", async () => {
    const search = vi.fn(async () => [row("old", P.tomas)]);
    expect((await act("block Tomas", { ...CAN, search })).items[0]?.threadIds[0]).toBe("old");
    expect(await plan("block Tomas", CAN)).toEqual({
      kind: "nothing",
      title: "No mail from Tomas was found.",
    });
  });
  it("mute asks, because there is no such thing", async () => {
    const p = await plan("mute Lena", CAN);
    expect(p.kind === "question" && p.choices.map((c) => c.label)).toEqual([
      "Archive it",
      "Block Lena Fischer",
    ]);
    if (p.kind !== "question") return;
    const ctx = planning<PilotRow>(CAN);
    expect(await planCommand(p.choices[1]!.intent, ROWS, ctx)).toMatchObject({
      kind: "act",
      needsConfirm: true,
    });
  });
});

describe("several people", () => {
  const both = (id: string, extra: Partial<PilotRow> = {}) =>
    row(id, P.tomas, { participants: [P.tomas, P.aiko, { email: "sami@example.com" }], ...extra });
  const rows = [
    row("solo", P.tomas),
    both("crowd", { participants: [P.tomas, P.aiko, P.lena, { email: "sami@example.com" }] }),
    both("pair", { lastMessageAt: NOW - 5 * DAY }),
  ];
  it("are answered where they all are, the smallest round first", async () => {
    expect(await plan("tell Tomas and Aiko dinner is at eight", {}, rows)).toMatchObject({
      kind: "reply",
      title: "Reply to Tomas and Aiko",
      threadId: "pair",
      people: [P.tomas, P.aiko],
      instruction: "dinner is at eight",
      alternatives: [{ threadIds: ["crowd"] }],
    });
  });
  it("get a new letter together when there is no such conversation", async () => {
    expect(await plan("tell Ravi and Lena dinner is at eight")).toMatchObject({
      kind: "compose",
      recipients: [P.ravi, P.lena],
      instruction: "dinner is at eight",
    });
    expect(await plan("tell Ravi and Bob yes")).toMatchObject({
      kind: "compose",
      recipients: [P.ravi],
      unresolved: ["Bob"],
    });
  });
  it("ask which one is meant first", async () => {
    const p = await plan("tell Ravi and Sofia yes");
    expect(p.kind === "question" && p.choices).toHaveLength(2);
    if (p.kind !== "question") return;
    expect(p.choices[0]!.intent).toMatchObject({ kind: "reply", also: [{ matches: [P.sofiaR] }] });
  });
});

describe("passing on", () => {
  const on = (line: string, extra: Partial<PlanContext<PilotRow>> = {}) => {
    const ctx = { ...planning<PilotRow>(extra), can: new Set(["forward"] as const) };
    return planCommand(parseCommand(line, ctx), ROWS, ctx);
  };
  it("takes the newest conversation and the note", async () => {
    expect(await on("forward Ravi's last email to Lena and say please have a look")).toMatchObject({
      kind: "forward",
      title: "Forward the conversation with Ravi to Lena",
      threadId: "ravi",
      recipients: [P.lena],
      instruction: "please have a look",
      alternatives: [{ threadIds: ["ravi2"] }],
    });
    expect(await on("forward this to Bob", { open: openRavi })).toMatchObject({
      kind: "forward",
      threadId: "ravi",
      unresolved: ["Bob"],
    });
  });
  it("asks which when nothing is said, and points at the conversation where it cannot be done", async () => {
    expect(await on("forward to Lena")).toMatchObject({
      kind: "question",
      title: "Which conversation should be forwarded?",
    });
    expect(await plan("forward the migration mail to Ravi")).toMatchObject({ kind: "nothing" });
  });
});
