import { describe, expect, it } from "vitest";
import {
  DONE_MAILBOX,
  HOME_EMAIL,
  PEOPLE,
  READY_MAILBOX,
  SENDERS,
  SHOWCASE_NOW,
  WORK_EMAIL,
  zurich,
} from "../src/index.ts";
import { letterText } from "../src/showcase/mailbox.ts";
import { memoryStore, store } from "./helpers.ts";

const DAY_START = Date.parse("2026-12-23T00:00:00+01:00");
const today = READY_MAILBOX.conversations.filter(
  (c) => c.at?.includes("inbox") && zurich(c.letters.at(-1)!.at) >= DAY_START,
);
const count = (f: (c: (typeof today)[number]) => boolean) => today.filter(f).length;

describe("the showcase mailbox", () => {
  it("is Wednesday 23 December 2026, 09:12 in Zurich", () => {
    expect(new Date(SHOWCASE_NOW).toISOString()).toBe("2026-12-23T08:12:00.000Z");
  });

  it("holds what a morning holds", () => {
    expect(count((c) => !!c.asks)).toBe(5);
    expect(count((c) => !c.asks && c.letters.at(-1)!.from in PEOPLE)).toBe(4);
    expect(count((c) => c.category === "newsletters")).toBe(6);
    expect(count((c) => c.category === "receipts")).toBe(2);
    expect(
      count((c) => c.letters.at(-1)!.from in SENDERS && !["newsletters", "receipts"].includes(c.category)),
    ).toBe(3);
    expect(READY_MAILBOX.conversations.length).toBeGreaterThanOrEqual(65);
  });

  it("covers about two weeks, in order, and nothing after now", () => {
    const from = SHOWCASE_NOW - 16 * 86_400_000;
    for (const c of READY_MAILBOX.conversations) {
      const at = c.letters.map((l) => zurich(l.at));
      expect(at, c.id).toEqual([...at].sort((a, b) => a - b));
      expect(at.at(-1)!, c.id).toBeLessThan(SHOWCASE_NOW);
      expect(at.at(-1)!, c.id).toBeGreaterThan(from);
    }
  });

  it("uses reserved domains only", () => {
    const emails = [...Object.values(PEOPLE), ...Object.values(SENDERS)].map((p) => p.email);
    for (const e of [...emails, WORK_EMAIL, HOME_EMAIL])
      expect(e).toMatch(/(?:@|\.)example\.(?:com|org|net)$/);
    for (const c of READY_MAILBOX.conversations)
      for (const l of c.letters) {
        const found = `${letterText(l)} ${l.html ?? ""}`.match(/(?:https?:\/\/|@)[\w.-]+\.[a-z]{2,}/gi) ?? [];
        for (const f of found) expect(f, c.id).toMatch(/example\.(?:com|org|net)$/);
        expect(letterText(l)).not.toMatch(/lorem|ipsum|[\u{1F300}-\u{1FAFF}]/iu);
      }
  });

  it("fills every place", () => {
    for (const [labelKey, least] of [
      ["sys:inbox", 20],
      ["sys:sent", 20],
      ["sys:drafts", 2],
      ["sys:snoozed", 2],
      ["sys:starred", 4],
      ["sys:spam", 3],
      ["sys:trash", 2],
    ] as const)
      expect(store.list({ labelKey }).length, labelKey).toBeGreaterThanOrEqual(least);
    expect(store.extras.sends.filter((s) => s.state === "scheduled")).toHaveLength(2);
    expect(store.extras.rules).toHaveLength(3);
    expect(store.extras.snippets).toHaveLength(3);
    expect(store.extras.identities).toHaveLength(3);
    expect(store.timers.filter((t) => t.kind === "snooze")).toHaveLength(2);
    expect(store.labels.filter((l) => l.kind !== "system").map((l) => l.name)).toEqual(
      expect.arrayContaining(["Clients", "Contracts", "Receipts", "Travel", "Family", "Flat"]),
    );
  });

  it("sorts every row and gives every message a body", () => {
    for (const { row, messages } of store.threads.values()) {
      expect(row.triage, row._id).toBeDefined();
      for (const m of messages) {
        const b = store.scenario.body(m, { remoteImages: false });
        expect(b.html || b.text, m._id).toBeTruthy();
        for (const a of b.attachments)
          expect(store.scenario.part(m._id, a.partId).base64.length).toBeGreaterThan(100);
      }
    }
  });

  it("puts the five on Home, and nobody once they are answered", () => {
    const asked = (s: typeof store) =>
      s
        .home(DAY_START)
        .items.filter((i) => i.section === "reply")
        .map((i) => i.thread._id);
    expect(asked(store).sort()).toEqual([
      "ines-contract",
      "lena-kickoff",
      "mara-christmas",
      "ravi-portfolio",
      "tomas-launch",
    ]);
    expect(asked(memoryStore("done"))).toEqual([]);
    expect(DONE_MAILBOX.byId.get("ravi-portfolio")!.letters.at(-1)!.from).toBe("me");
  });

  it("does not promise a thing in the finished morning that a placeholder should fill", () => {
    for (const c of DONE_MAILBOX.conversations)
      for (const l of c.letters) expect(letterText(l), c.id).not.toMatch(/\[(?:time|day)\]|[{}]/);
  });

  it("finds mail by anybody who wrote in it, by label and by file", () => {
    const ids = (q: string) => store.search(q, SHOWCASE_NOW).rows.map((r) => r._id as string);
    expect(ids("from:tomas")).toContain("tomas-launch");
    expect(ids("label:Travel lisbon")).toEqual(expect.arrayContaining(["flight-lisbon", "hotel-lisbon"]));
    expect(ids("filename:pdf")).toContain("ines-contract");
  });
});
