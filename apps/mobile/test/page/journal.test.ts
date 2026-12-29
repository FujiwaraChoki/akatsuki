// Page: a gesture rewrites its sentence where it stood, and Undo puts the old one back.
import { type Addr, buildRun, type PastEvent, type PilotRow } from "@akatsuki/pilot";
import { describe, expect, it } from "vitest";
import { asidePlan } from "../../ui-page/logic/aside.ts";
import {
  answeredElsewhere,
  gathered,
  type JournalEntry,
  leavingText,
  placeOf,
  sessionOf,
  settled,
  without,
  writePage,
} from "../../ui-page/logic/journal.ts";

const NOW = Date.parse("2026-12-23T08:12:00Z");
const TZ = "Europe/Zurich";
const ME = new Set(["me@example.com"]);
const row = (id: string, name: string, extra: Partial<PilotRow> = {}): PilotRow => ({
  _id: id,
  subject: `About ${id}`,
  snippet: "",
  participants: [{ name, email: `${id}@example.com` }],
  lastFrom: { name, email: `${id}@example.com` } as Addr,
  lastMessageAt: NOW - 3_600_000,
  unreadCount: 1,
  isBulk: false,
  labelKeys: ["sys:inbox", "sys:unread"],
  ...extra,
});
const letter = (id: string) =>
  row(id, `Letter ${id}`, { isBulk: true, triage: { category: "newsletters", needsReply: false } });
const people = ["ravi", "ines", "lena"].map((id) => row(id, id[0]!.toUpperCase() + id.slice(1)));
const mail = {
  items: people.map((thread) => ({ thread, section: "reply" as const, reason: "asked" as const })),
  inbox: [letter("n1"), letter("n2"), letter("n3")],
};
const ORDER = ["ravi", "ines", "lena"];
const run = (entries: readonly JournalEntry[] = []) =>
  buildRun(mail, new Map(), sessionOf(entries, ORDER), { now: NOW, timeZone: TZ, myEmails: ME });
const write = (entries: readonly JournalEntry[] = []) =>
  writePage({
    run: run(entries),
    brief: null,
    threadBriefs: new Map(),
    entries,
    order: ORDER,
    now: NOW,
    timeZone: TZ,
  });
const lines = (entries: readonly JournalEntry[], kind: string) =>
  write(entries)
    .find((p) => p.kind === kind)
    ?.sentences.map((s) => s.segments.map((x) => x.text).join("")) ?? [];
const entry = (id: string, event: Partial<PastEvent>, extra: Partial<JournalEntry> = {}): JournalEntry => ({
  id: `e-${id}`,
  event: { kind: "archived", threadIds: [id], names: [], category: null, ...event } as PastEvent,
  place: "needs",
  seen: { [id]: NOW - 3_600_000 },
  state: "done",
  at: NOW,
  ...extra,
});
const told = entry("ines", { kind: "replied", stance: "Accept", names: ["Ines"] } as never, {
  state: "leaving",
});

describe("a gesture on the page", () => {
  it("says that an answer is leaving until it has left, in the place of its sentence", () => {
    expect(lines([], "needs")[0]).toMatch(/^Three people/);
    const leaving = lines([told], "needs");
    expect(leaving[0]).toMatch(/^Two people/);
    expect(leaving[2]).toBe("Sending your answer to Ines.");
    expect(leavingText(told.event)).toBe(leaving[2]);
    const done = lines(settled([told], told.id), "needs");
    expect(done[2]).toBe("You told Ines yes.");
    expect(done[1]).toContain("Ravi");
    expect(done[3]).toContain("Lena");
  });

  it("is as if nothing had happened after Undo", () => {
    expect(write(without([told], told.id))).toEqual(write());
  });

  it("makes way for a letter that arrived afterwards", () => {
    const old = entry("ines", { names: ["Ines"] }, { seen: { ines: NOW - 7_200_000 } });
    expect(run([old]).decisions.map((d) => d.threadId)).toContain("ines");
  });

  it("writes what was set aside into its own paragraph", () => {
    const ids = ["n1", "n2", "n3"];
    expect(placeOf(run(), ids)).toBe("aside");
    const all = entry("n1", { threadIds: ids, category: "newsletters", names: [] } as never, {
      place: "aside",
      seen: Object.fromEntries(ids.map((id) => [id, NOW - 3_600_000])),
    });
    expect(lines([all], "aside")).toEqual(["Set aside.", "You archived three newsletters."]);
    expect(lines([all], "needs")[0]).toMatch(/^Three people/);
  });

  it("knows the answers given on another device, once", () => {
    const mine = { ...row("omar", "Omar"), lastFrom: { email: "me@example.com" }, messageCount: 3 };
    const ctx = { dayStart: NOW - 8 * 3_600_000, myEmails: ME };
    const found = answeredElsewhere([mine], [], ctx);
    expect(found).toHaveLength(1);
    expect(answeredElsewhere([mine], found, ctx)).toEqual([]);
  });
});

describe("the plan for what was set aside", () => {
  it("names every conversation, and archives nothing without its button", () => {
    const plan = asidePlan(run().setAside)!;
    expect(plan).toMatchObject({
      title: "Archive three newsletters",
      button: "Archive 3",
      needsConfirm: true,
    });
    expect(plan.items.map((i) => i.threadIds[0]).sort()).toEqual(["n1", "n2", "n3"]);
    expect(asidePlan([])).toBeNull();
  });
});

describe("answers given somewhere else", () => {
  const mine = (id: string, name: string, at: number) => ({
    ...row(id, name, { lastFrom: { name: "Me", email: "me@example.com" } as Addr, lastMessageAt: at }),
    messageCount: 2,
  });
  const needs = (entries: readonly JournalEntry[]) =>
    writePage({
      run: run(entries),
      brief: null,
      threadBriefs: new Map(),
      entries,
      order: [],
      now: NOW,
      timeZone: TZ,
    })
      .filter((p) => p.kind === "needs")
      .flatMap((p) => p.sentences)
      .filter((s) => s.role !== "lead");
  const text = (list: ReturnType<typeof gathered>) => list.map((s) => s.segments.map((x) => x.text).join(""));

  it("are one sentence, with everybody still to be opened", () => {
    const entries = answeredElsewhere(
      [mine("a", "Mara", 1), mine("b", "Aiko", 2), mine("c", "Noah", 3)],
      [],
      {
        dayStart: 0,
        myEmails: ME,
      },
    );
    const all = gathered(needs(entries));
    expect(text(all)).toContain("You answered Mara, Aiko and Noah.");
    const one = all.find((s) => s.id === "gathered");
    expect(one?.segments.flatMap((x) => x.threadIds)).toEqual(["a", "b", "c"]);
    // Nobody is told twice, and who still waits is still there.
    expect(all.filter((s) => s.threadIds.includes("a"))).toHaveLength(1);
    expect(all.some((s) => s.threadIds.includes("ravi"))).toBe(true);
  });
  it("a single one stays as it is", () => {
    const entries = answeredElsewhere([mine("a", "Mara", 1)], [], { dayStart: 0, myEmails: ME });
    expect(text(gathered(needs(entries)))).toContain("You answered Mara.");
  });
});
