// Focus, All mail and search: a draft that is not listed is a lost draft, and a search says what it does.
import { describe, expect, it } from "vitest";
import { type ComposeAttachment, draftContent, emptyCompose } from "../../src/vm/compose";
import {
  dayOf,
  draftRows,
  isArchived,
  type LocalDraft,
  type MailLike,
  placeOf,
  preview,
  rowWords,
} from "../../ui-focus/logic/mail";
import { isSentence, joinParts, partsOf, withPart } from "../../ui-focus/logic/search";

const TZ = "Europe/Zurich";
const NOW = Date.parse("2026-12-23T09:12:00+01:00");
const MINE = new Set(["me@example.com"]);

const thread = (id: string, over: Partial<MailLike> = {}): MailLike =>
  ({
    _id: id,
    accountId: "work",
    subject: "Poster",
    snippet: "Would you  print it",
    participants: [{ name: "Jun Tanaka", email: "jun@example.com" }],
    labelKeys: ["sys:drafts"],
    sortAt: NOW - 1000,
    messageCount: 1,
    draftCount: 1,
    ...over,
  }) as MailLike;
const meta = (id: string, over = {}) => ({
  accountId: "work",
  clientDraftId: id,
  subject: "Poster",
  to: [{ name: "Jun Tanaka", email: "jun@example.com" }],
  cc: [],
  updatedAt: NOW - 2000,
  ...over,
});
const local = (id: string, over: Partial<LocalDraft> = {}): LocalDraft => ({
  key: `letter:${id}`,
  clientDraftId: id,
  accountId: "work",
  subject: "Poster",
  to: [],
  text: "Hi Jun",
  at: NOW,
  ...over,
});

describe("A row", () => {
  it("begins with what the mail says, not with its greeting", () => {
    expect(preview("Hi Sami,  the table is booked.", "Lunch")).toBe("The table is booked.");
    expect(preview("Good morning Sami, two things", "Lunch")).toBe("Two things");
    expect(preview("Hinges are in stock, all of them", "Lunch")).toBe("Hinges are in stock, all of them");
  });
  it("leaves the text out beside a long subject or when it says the same", () => {
    expect(preview("Would you print it", "Leading the portfolio review in January")).toBe("");
    expect(preview("Lunch", "Lunch")).toBe("");
  });
  it("says what somebody waits for, on the screen and to VoiceOver", () => {
    const row = thread("t1", { labelKeys: ["sys:inbox"], unreadCount: 1 });
    const words = rowWords(row, {
      now: NOW,
      tz: TZ,
      mine: MINE,
      place: "inbox",
      asks: new Map([["t1", "Print it, today."]]),
    });
    expect(words).toMatchObject({ ask: "Print it, today.", subject: "Poster", text: "" });
    expect(words.spoken).toContain("Print it, today. Poster");
  });
});

describe("Drafts", () => {
  it("shows a letter once, however many places know it", () => {
    const rows = draftRows([local("d1")], [meta("d1")], [thread("t1")], MINE);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      _id: "d1",
      text: "Hi Jun",
      thread: { _id: "t1" },
      meta: { clientDraftId: "d1" },
    });
  });
  it("shows what only one place knows, the newest first", () => {
    const rows = draftRows(
      [local("phone", { subject: "Keys" })],
      [meta("desk", { subject: "Lease" })],
      [thread("gmail", { subject: "Car", sortAt: NOW - 5000 })],
      MINE,
    );
    expect(rows.map((r) => r._id)).toEqual(["phone", "desk", "gmail"]);
    expect(rows[0]!.who).toBe("To nobody yet");
    expect(rows[2]!.who).toBe("To Jun Tanaka");
  });
  it("does not take a letter of the same subject for a conversation with mail in it, or for another mailbox", () => {
    expect(draftRows([local("d1")], [], [thread("t1", { messageCount: 3 })], MINE)).toHaveLength(2);
    expect(draftRows([local("d1")], [], [thread("t1", { accountId: "home" })], MINE)).toHaveLength(2);
  });
  it("keeps two letters of the same subject apart", () => {
    const rows = draftRows([], [meta("a"), meta("b")], [thread("ta"), thread("tb")], MINE);
    expect(new Set(rows.map((r) => r.thread?._id))).toEqual(new Set(["ta", "tb"]));
  });
  it("saves a file that is already in the draft by name, not as a new upload", () => {
    const file = (over: Partial<ComposeAttachment>): ComposeAttachment => ({
      key: "k",
      filename: "a.pdf",
      size: 1,
      mimeType: "application/pdf",
      status: "ready",
      ...over,
    });
    const state = {
      ...emptyCompose("d", "work", "me@example.com"),
      attachments: [
        file({ key: "1", from: { messageId: "m", partId: "2" } }),
        file({ key: "2", uploadId: "u" }),
        file({ key: "3", status: "uploading" }),
      ],
    };
    expect(draftContent(state).attachments).toEqual([{ fromMessageId: "m", partId: "2" }, { uploadId: "u" }]);
  });
});

describe("places", () => {
  it("opens the inbox for a place that does not exist", () => {
    expect(placeOf("nowhere", []).id).toBe("inbox");
    expect(placeOf(undefined, undefined).id).toBe("inbox");
    expect(placeOf("l:x", [{ labelKey: "l:x", name: "Press" }]).title).toBe("Press");
  });
  it("knows what is archived", () => {
    expect(isArchived({ labelKeys: ["l:press"] })).toBe(true);
    expect(isArchived({ labelKeys: ["sys:inbox", "l:press"] })).toBe(false);
    expect(isArchived({ labelKeys: ["sys:trash"] })).toBe(false);
    expect(isArchived({ labelKeys: ["sys:sent"] })).toBe(false);
  });
  it("counts days where the person is, not in UTC", () => {
    expect(dayOf(Date.parse("2026-12-23T00:10:00+01:00"), NOW, TZ)).toEqual({
      title: "Today",
      time: "00:10",
    });
    expect(dayOf(Date.parse("2026-12-22T23:50:00+01:00"), NOW, TZ).title).toBe("Yesterday");
  });
});

describe("the parts of a search", () => {
  const q = 'from:"Anna Weber" -label:press has:attachment invoice (a OR b)';
  it("are the search again when they are put together", () => {
    expect(joinParts(partsOf(q))).toBe(q);
  });
  it("change one at a time and leave the others as they are", () => {
    expect(withPart("from:anna has:attachment", 0, "Jun Tanaka")).toBe('from:"Jun Tanaka" has:attachment');
    expect(withPart("from:anna -label:press", 1, "home")).toBe("from:anna -label:home");
    expect(withPart("from:anna has:attachment", 1, null)).toBe("from:anna");
    expect(withPart("from:anna", 0, "  ")).toBe("");
    expect(withPart("from:anna", 7, "x")).toBe("from:anna");
  });
  it("survive a quote or bracket that was not closed", () => {
    for (const x of ['from:"anna', "(a OR", '"', "-", "from:"]) expect(joinParts(partsOf(x))).toBe(x);
  });
  it("asks for a sentence to be understood, and never touches operators", () => {
    expect(isSentence("the invoice from Anna last month")).toBe(true);
    expect(isSentence("invoice")).toBe(false);
    expect(isSentence("from:anna invoice march")).toBe(false);
    expect(isSentence('"exact words" here')).toBe(false);
  });
});
