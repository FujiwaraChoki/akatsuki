import { parseQuery } from "@akatsuki/mail-model";
import { describe, expect, it } from "vitest";
import {
  isEmptySelection,
  isResolved,
  parseSelection,
  type Selection,
  selectionQuery,
  selects,
} from "../src/selection.ts";
import type { PilotRow } from "../src/types.ts";
import { bulk, command, DAY, ME, NOW, P, row, TZ } from "./fixtures.ts";

const ROWS: PilotRow[] = [
  row("ravi", P.ravi, { subject: "Re: Portfolio review" }),
  row("ravi-old", P.ravi, { lastMessageAt: NOW - 30 * DAY, unreadCount: 0, labelKeys: ["sys:inbox"] }),
  row("lena", P.lena, { subject: "Migration", hasAttachments: true }),
  row("lena-news", P.lena, { isBulk: true, triage: { category: "newsletters", needsReply: false } }),
  row("mara", P.mara, { subject: "The lease", labelKeys: ["sys:inbox", "sys:starred"], unreadCount: 0 }),
  bulk("n-new", "Stratechery", "newsletters"),
  bulk("n-old", "The Browser", "newsletters", { lastMessageAt: NOW - 9 * DAY }),
  bulk("receipt", "Digitec", "receipts", { lastMessageAt: NOW - 20 * DAY }),
  bulk("github", "GitHub", "notifications"),
  row("sent", { email: "sami@example.com" }, { participants: [{ email: "sami@example.com" }, P.tomas] }),
];
const parse = (phrase: string) => parseSelection(phrase, command());
/** What a phrase picks from `ROWS`, with its exception taken out. */
const pick = (phrase: string) => {
  const s = parse(phrase);
  return ROWS.filter((r) => selects(s, r, ME) && !(s.except && selects(s.except, r, ME))).map((r) => r._id);
};

describe("picking rows", () => {
  it.each<[string, string[]]>([
    ["the newsletters", ["lena-news", "n-new", "n-old"]],
    ["newsletters from Lena", ["lena-news"]],
    ["newsletters and receipts", ["lena-news", "n-new", "n-old", "receipt"]],
    ["the receipts and everything from Ravi", ["ravi", "ravi-old", "receipt"]],
    ["everything from Lena", ["lena", "lena-news"]],
    ["mail from Lena or Ravi", ["ravi", "ravi-old", "lena", "lena-news"]],
    ["Lena's and Ravi's emails", ["ravi", "ravi-old", "lena", "lena-news"]],
    ["everything from ravi@studio.example", ["ravi", "ravi-old"]],
    ["everything from GitHub", ["github"]],
    ["mail to Tomas", ["sent"]],
    ["newsletters older than a week", ["n-old"]],
    ["everything older than 2 weeks", ["ravi-old", "receipt"]],
    ["read mail", ["ravi-old", "mara"]],
    ["unread mail from Ravi", ["ravi"]],
    ["starred mail", ["mara"]],
    ["mail with attachments", ["lena"]],
    ["the lease", ["mara"]],
    ["mail about the portfolio", ["ravi"]],
    ["the newsletters except Stratechery", ["lena-news", "n-old"]],
    ["everything from Lena except the newsletters", ["lena"]],
    ["everything from Lena's sister", []],
  ])("%s", (phrase, want) => expect(pick(phrase)).toEqual(want));

  it("everything is everything, and keeps what is excepted", () => {
    expect(pick("everything")).toHaveLength(ROWS.length);
    expect(pick("everything except Lena")).toEqual(
      ROWS.map((r) => r._id).filter((id) => !id.startsWith("lena")),
    );
    expect(pick("my whole inbox")).toHaveLength(ROWS.length);
  });

  it("without triage, bulk mail counts as newsletters and as nothing else", () => {
    const s = (phrase: string) => selects(parse(phrase), bulk("x", "Unknown"), ME);
    expect(s("the newsletters")).toBe(true);
    expect(s("the receipts")).toBe(false);
  });

  it("two addresses with one name are one person", () => {
    const people = [P.lena, { name: "Lena Fischer", email: "lena@work.example" }];
    const s = parseSelection("everything from Lena", command({ people }));
    expect(s.people[0]!.matches).toEqual([P.lena]);
    expect(selects(s, row("w", people[1]!), ME)).toBe(true);
  });
});

describe("what a phrase names", () => {
  const flags = (s: Selection) =>
    (["open", "shown", "everything"] as const).filter((k) => s[k]).join() ||
    (isEmptySelection(s) ? "empty" : "");
  it.each([
    ["", "open"],
    ["this", "open"],
    ["this email", "open"],
    ["the conversation", "open"],
    ["those", "shown"],
    ["all of them", "shown"],
    ["both of those emails", "shown"],
    ["the results", "shown"],
    ["everything", "everything"],
    ["all my mail", "everything"],
    ["all", "everything"],
  ])("“%s”", (phrase, want) => expect(flags(parse(phrase))).toBe(want));

  it("anything with a filter is not everything", () => {
    for (const phrase of ["everything from Lena", "all unread mail", "everything about the lease"])
      expect(parse(phrase).everything).toBe(false);
  });

  it("unknown words are kept for the search, never dropped", () => {
    expect(parse("the thread about the offsite")).toMatchObject({ text: "offsite" });
    expect(isResolved(parse("the thread about the offsite"))).toBe(false);
    expect(parse("newsletters about cooking")).toMatchObject({
      text: "cooking",
      categories: ["newsletters"],
    });
    expect(isResolved(parse("the newsletters"))).toBe(true);
    expect(isResolved(parse("the"))).toBe(false);
  });

  it("counts take the newest", () => {
    expect(parse("the last 3 newsletters").limit).toBe(3);
    expect(parse("two receipts").limit).toBe(2);
    expect(parse("the last two weeks").limit).toBeNull();
    expect(parse("everything from the last 3 days").limit).toBeNull();
  });
});

describe("selectionQuery", () => {
  it.each([
    ["the newsletters", "category:newsletters"],
    ["newsletters and receipts", "(category:newsletters OR category:receipts)"],
    ["unread mail from Lena with files", "from:lena@fischer.example is:unread has:attachment"],
    ["everything from Bob Miller", 'from:"Bob Miller"'],
    ["mail from Lena or Ravi", "(from:lena@fischer.example OR from:ravi@studio.example)"],
    ["the newsletters except Stratechery", "category:newsletters -(Stratechery)"],
    ["the receipts from last month", "category:receipts after:2026-11-01 before:2026-12-01"],
    ["the lease Mara sent", "from:mara@keller.example lease"],
    ["the receipts and everything from Ravi", "(category:receipts OR from:ravi@studio.example)"],
    [
      "the receipts from last month and everything from Ravi",
      "((category:receipts after:2026-11-01 before:2026-12-01) OR from:ravi@studio.example)",
    ],
  ])("%s", (phrase, want) => {
    const query = selectionQuery(parse(phrase), TZ);
    expect(query).toBe(want);
    expect(parseQuery(query, { nowAt: NOW, timezone: TZ }).errors).toEqual([]);
  });
});
