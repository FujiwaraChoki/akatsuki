import { SYS } from "@akatsuki/mail-model";
import { describe, expect, it } from "vitest";
import { draftEntries, type Kept } from "../../ui-page/logic/drafts";
import { belongs, byDate, byPerson, headOf } from "../../ui-page/logic/places";
import { ago, entryDate, leaves, rowDate } from "../../ui-page/logic/when";

const tz = "Europe/Zurich";
const now = Date.parse("2026-12-23T09:12:00+01:00");
const at = (s: string) => Date.parse(s);
const row = (id: string, name: string, email: string, when: string, labelKeys: string[] = [SYS.inbox]) =>
  ({
    _id: id,
    subject: id,
    snippet: "",
    participants: [{ name, email }],
    lastFrom: { name, email },
    lastMessageAt: at(when),
    labelKeys,
  }) as never;

describe("where a conversation belongs", () => {
  it("keeps what waits, was thrown away or was only sent out of the archive", () => {
    const has = (...labelKeys: string[]) => belongs("archive", { labelKeys });
    expect(has()).toBe(true);
    for (const k of [SYS.inbox, SYS.snoozed, SYS.spam, SYS.trash, SYS.drafts, SYS.sent])
      expect(has(k)).toBe(false);
    expect(has(SYS.sent, "l:clients")).toBe(true);
  });
  it("has neither spam nor trash in all mail", () => {
    expect(belongs("all", { labelKeys: [SYS.spam] })).toBe(false);
    expect(belongs("all", { labelKeys: [SYS.sent] })).toBe(true);
  });
});

describe("dates", () => {
  it("names days for a week either way, then months", () => {
    expect(headOf(now, now, tz)).toBe("Today");
    expect(headOf(at("2026-12-22T23:50:00+01:00"), now, tz)).toBe("Yesterday");
    expect(headOf(at("2026-12-24T00:10:00+01:00"), now, tz)).toBe("Tomorrow");
    expect(headOf(at("2026-12-18T08:00:00+01:00"), now, tz)).toBe("Friday");
    expect(headOf(at("2026-12-02T08:00:00+01:00"), now, tz)).toBe("Earlier in December");
    expect(headOf(at("2027-01-04T08:00:00+01:00"), now, tz)).toBe("January");
    expect(headOf(at("2025-11-04T08:00:00+01:00"), now, tz)).toBe("November 2025");
  });
  it("gives an entry what its heading leaves out", () => {
    expect(entryDate(at("2026-12-20T10:45:00+01:00"), now, tz)).toBe("10:45");
    expect(entryDate(at("2026-12-20T10:45:00+01:00"), now, tz, true)).toBe("Sun");
    expect(rowDate(at("2027-01-06T08:00:00+01:00"), now, tz)).toBe("6 Jan");
    expect(rowDate(at("2025-12-11T08:00:00+01:00"), now, tz)).toBe("11 Dec 2025");
  });
  it("always says the minute a letter leaves", () => {
    expect(leaves(at("2026-12-27T08:00:00+01:00"), now, tz)).toMatch(/at 08:00$/);
    expect(leaves(at("2026-12-23T15:30:00+01:00"), now, tz)).toBe("at 15:30");
  });
  it("looks back in words", () => {
    expect(ago(now - 20 * 60_000, now, tz)).toBe("20 minutes ago");
    expect(ago(at("2026-12-22T20:00:00+01:00"), now, tz)).toBe("yesterday");
  });
});

describe("the index", () => {
  const rows = [
    row("a", "Mara Brandt", "mara@x.example", "2026-12-23T08:00:00+01:00"),
    row("b", "Élodie Roux", "elodie@x.example", "2026-12-23T07:00:00+01:00"),
    row("c", "Mara Brandt", "Mara@x.example", "2026-12-20T07:00:00+01:00"),
    row("d", "", "42@x.example", "2026-12-20T06:00:00+01:00"),
  ];
  it("puts a heading before each new day", () => {
    expect(byDate(rows, now, tz).map((i) => (i.kind === "head" ? i.title : i.key))).toEqual([
      "Today",
      "a",
      "b",
      "Sunday",
      "c",
      "d",
    ]);
  });
  it("gathers a person under one letter, whatever the case of the address", () => {
    const items = byPerson(rows, new Set());
    expect(items.flatMap((i) => (i.kind === "head" ? [i.title] : []))).toEqual(["E", "M", "#"]);
    expect(items.flatMap((i) => (i.kind === "person" ? [i.count] : []))).toEqual([1, 2, 1]);
  });
  it("folds the many conversations of one person until they are opened", () => {
    const many = Array.from({ length: 6 }, (_, i) =>
      row(`m${i}`, "Mara", "mara@x.example", "2026-12-23T08:00:00+01:00"),
    );
    expect(byPerson(many, new Set()).at(-1)).toMatchObject({ kind: "more", count: 3 });
    expect(byPerson(many, new Set(), new Set(["mara@x.example"])).at(-1)?.kind).toBe("entry");
  });
});

describe("drafts", () => {
  const kept = (over: Partial<Kept>): Kept => ({
    key: "letter:1",
    subject: "The car",
    to: [{ email: "nils@x.example" }],
    text: "",
    at: 2,
    threadId: null,
    ...over,
  });
  const draft = (id: string, subject: string, email: string) => ({
    _id: id,
    subject,
    snippet: "",
    participants: [{ email }],
    lastMessageAt: 1,
  });
  it("shows a letter once that is here and at the provider", () => {
    const rows = [draft("t1", "The car", "Nils@x.example"), draft("t2", "The car", "ana@x.example")];
    expect(draftEntries([kept({})], rows, {}).map((e) => e.id)).toEqual(["letter:1", "t2"]);
    expect(
      draftEntries([kept({ subject: "Now called this" })], rows, { t1: "letter:1" }).map((e) => e.id),
    ).toEqual(["letter:1", "t2"]);
  });
  it("knows an answer by its conversation, not by its subject", () => {
    const rows = [draft("t1", "Another", "nils@x.example"), draft("t2", "The car", "nils@x.example")];
    expect(draftEntries([kept({ threadId: "t1" })], rows, {}).map((e) => e.id)).toEqual(["letter:1", "t2"]);
  });
});
