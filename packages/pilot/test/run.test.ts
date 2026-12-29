import { buildHome } from "@akatsuki/mail-model";
import { describe, expect, it } from "vitest";
import {
  ASIDE_KINDS,
  buildRun,
  handle,
  jumpTo,
  keepOrder,
  NEW_SESSION,
  type RunSession,
  skip,
  unhandle,
} from "../src/run.ts";
import type { PilotHomeItem, PilotRow } from "../src/types.ts";
import { brief, bulk, DAY, HOUR, ME, NOW, P, row, TZ } from "./fixtures.ts";

const ctx = { now: NOW, timeZone: TZ, myEmails: ME, vips: new Set(["mara@keller.example"]) };
const asked = (r: PilotRow): PilotHomeItem => ({ thread: r, section: "reply", reason: "asked" });
const ravi = row("ravi", P.ravi, { lastMessageAt: NOW - 3 * DAY });
const lena = row("lena", P.lena, { lastMessageAt: NOW - 2 * DAY });
const mara = row("mara", P.mara, { lastMessageAt: NOW - HOUR });
const tomas = row("tomas", P.tomas, { lastMessageAt: NOW - 5 * DAY });
const items = [asked(ravi), asked(lena), asked(mara)];
const ids = (run: ReturnType<typeof buildRun>) => run.decisions.map((d) => d.threadId);
const due = (day: string) => brief({ asks: ["Answer"], deadlines: [{ text: "Yes or no", due: day }] });

describe("the order of the run", () => {
  it("puts deadlines first, then VIPs, then who waited longest", () => {
    const briefs = new Map([["lena", due("2026-12-24")]]);
    const run = buildRun({ items, inbox: [] }, briefs, NEW_SESSION, ctx);
    expect(ids(run)).toEqual(["lena", "mara", "ravi"]);
    expect(run.decisions[0]).toMatchObject({
      ask: "Answer",
      deadline: { text: "Yes or no", due: "2026-12-24" },
      person: { firstName: "Lena" },
    });
    expect(run.decisions[1]!.vip).toBe(true);
  });
  it("ignores dates that are older than the message, and dates that are none", () => {
    const old = brief({
      asks: ["x"],
      deadlines: [
        { text: "", due: "2020-01-01" },
        { text: "", due: "soon" },
      ],
    });
    expect(
      buildRun({ items, inbox: [] }, new Map([["ravi", old]]), NEW_SESSION, ctx).decisions[1]!.deadline,
    ).toBeNull();
  });
  it("puts what only came back after people who wait", () => {
    const back: PilotHomeItem = { thread: tomas, section: "today", reason: "returned" };
    const run = buildRun({ items: [back, ...items], inbox: [] }, new Map(), NEW_SESSION, ctx);
    expect(ids(run).at(-1)).toBe("tomas");
    expect(run.decisions.at(-1)!.needsAnswer).toBe(false);
  });
});

describe("what enters the run", () => {
  const item = (reason: PilotHomeItem["reason"], extra: Partial<PilotRow> = {}): PilotHomeItem => ({
    thread: row("x", P.tomas, extra),
    section: "reply",
    reason,
  });
  const inRun = (i: PilotHomeItem, b?: ReturnType<typeof brief>) =>
    buildRun({ items: [i], inbox: [] }, new Map(b ? [["x", b]] : []), NEW_SESSION, ctx).decisions.length ===
    1;
  it("a brief that asks nothing moves unread mail to worth knowing", () => {
    expect(inRun(item("unanswered"))).toBe(true);
    expect(inRun(item("unanswered"), brief({ tldr: "He booked." }))).toBe(false);
    expect(inRun(item("asked"), brief())).toBe(true);
    expect(inRun(item("returned"), brief())).toBe(true);
  });
  it("important mail needs an ask", () => {
    const triage = { category: "important", needsReply: false };
    expect(inRun(item("important", { triage }))).toBe(false);
    expect(inRun(item("important", { triage }), brief({ asks: ["Sign"] }))).toBe(true);
    expect(inRun(item("vip"))).toBe(true);
    expect(inRun(item("vip", { triage }))).toBe(false);
  });
  it("does not take away what is on screen", () => {
    const session = { ...NEW_SESSION, current: "x" };
    const run = buildRun({ items: [item("unanswered")], inbox: [] }, new Map([["x", brief()]]), session, ctx);
    expect(run.current?.threadId).toBe("x");
  });
});

describe("moving through it", () => {
  const mail = { items: [asked(ravi), asked(lena), asked(mara), asked(tomas)], inbox: [] };
  const build = (s: RunSession, briefs = new Map()) => buildRun(mail, briefs, s, ctx);
  it("skips, wraps, jumps and counts", () => {
    let s = NEW_SESSION;
    expect(build(s).position).toEqual({ index: 1, total: 4, text: "1 of 4" });
    expect(ids(build(s))).toEqual(["mara", "tomas", "ravi", "lena"]);
    s = skip(s, build(s));
    expect([build(s).current?.threadId, build(s).position?.text]).toEqual(["tomas", "2 of 4"]);
    s = handle(s, build(s), ["tomas"]);
    expect([build(s).current?.threadId, build(s).position?.text]).toEqual(["ravi", "3 of 4"]);
    s = skip(s, build(s), -1);
    expect(build(s).current?.threadId).toBe("mara");
    s = skip(s, build(s), -1);
    expect(build(s).current?.threadId).toBe("lena");
    s = jumpTo(s, build(s), "ravi");
    s = handle(s, build(s), ["ravi", "lena"]);
    expect([build(s).current?.threadId, build(s).position?.text]).toEqual(["mara", "4 of 4"]);
    s = handle(s, build(s), ["mara"]);
    expect(build(s)).toMatchObject({ current: null, position: null, decisions: [] });
    expect(build(s).handled).toHaveLength(4);
    s = unhandle(s, ["ravi"]);
    expect([build(s).current?.threadId, build(s).position?.text]).toEqual(["ravi", "4 of 4"]);
  });
  it("keeps the order shown when a brief arrives late, and puts undone people back in place", () => {
    let s = keepOrder(NEW_SESSION, build(NEW_SESSION));
    const late = new Map([["lena", due("2026-12-23")]]);
    expect(ids(build(s, late))).toEqual(["mara", "tomas", "ravi", "lena"]);
    expect(keepOrder(s, build(s))).toBe(s);
    s = handle(s, build(s), ["tomas"]);
    s = keepOrder(s, build(s));
    s = unhandle(s, ["tomas"]);
    expect(ids(build(s))).toEqual(["mara", "tomas", "ravi", "lena"]);
  });
  it("does not bring a conversation back for the person's own reply", () => {
    const s = handle(NEW_SESSION, build(NEW_SESSION), ["ravi"]);
    const mine = { ...ravi, lastMessageAt: NOW, lastFrom: { email: "sami@example.com" } };
    const run = buildRun({ items: [], inbox: [mine] }, new Map(), s, ctx);
    expect([run.fyi, run.handled]).toEqual([[], ["ravi"]]);
  });
  it("puts mail that was only worth reading, or set aside, back where it was after an undone snooze", () => {
    const news = bulk("news", "Weekly", "newsletters");
    const note = row("note", P.sofiaR, { triage: { category: "personal", needsReply: false } });
    const before = { items: [], inbox: [news, note] };
    let s = handle(NEW_SESSION, buildRun(before, new Map(), NEW_SESSION, ctx), ["news", "note"]);
    s = unhandle(s, ["news", "note"]);
    // The server says that both came back today.
    const back = [news, note].map((t) => ({ ...t, returnedAt: NOW }));
    const items = back.map((thread) => ({ thread, section: "today" as const, reason: "returned" as const }));
    const run = buildRun({ items, inbox: back }, new Map(), s, ctx);
    expect(run.decisions).toEqual([]);
    expect(run.fyi.map((f) => f.threadId)).toEqual(["note"]);
    expect(run.setAside.map((g) => g.title)).toEqual(["Newsletters"]);
  });
  it("brings a handled conversation back when they write again", () => {
    const s = handle(NEW_SESSION, build(NEW_SESSION), ["ravi"]);
    const again = { items: [asked({ ...ravi, lastMessageAt: NOW })], inbox: [] };
    const run = buildRun(again, new Map(), s, ctx);
    expect(ids(run)).toEqual(["ravi"]);
    expect(run.position?.text).toBe("1 of 1");
  });
});

describe("what is set aside", () => {
  it("groups by kind with names, counts and ids", () => {
    const inbox = [
      bulk("n1", "The Browser", "newsletters", { lastMessageAt: NOW - 1 }),
      bulk("n2", "Stratechery", "newsletters", { lastMessageAt: NOW - 2 }),
      bulk("n3", "Stratechery", "newsletters", { lastMessageAt: NOW - 3 }),
      bulk("r1", "SBB", "receipts"),
      bulk("o1", "Someone"),
      row("tomas", P.tomas, { triage: { category: "personal", needsReply: false } }),
    ];
    const run = buildRun({ items: [], inbox }, new Map(), NEW_SESSION, ctx);
    expect(run.setAside.map((g) => [g.title, g.phrase, g.button, g.line])).toEqual([
      ["Newsletters", "three newsletters", "Archive 3", "The Browser and Stratechery"],
      ["Receipts", "one receipt", "Archive 1", "SBB"],
      ["Lists and services", "one message from lists and services", "Archive 1", "Someone"],
    ]);
    expect(run.setAside[0]!.threadIds).toEqual(["n1", "n2", "n3"]);
    expect(run.fyi.map((f) => f.threadId)).toEqual(["tomas"]);
    const s = handle(NEW_SESSION, run, run.setAside[0]!.threadIds);
    const after = buildRun({ items: [], inbox }, new Map(), s, ctx);
    expect(after.setAside.map((g) => g.kind)).toEqual(["receipts", "other"]);
    expect(after.position).toBeNull();
  });
});

describe("nothing is dropped (random mailboxes)", () => {
  // mulberry32: the same mailboxes on every run
  const rng = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  it("every unread inbox conversation is in exactly one place", () => {
    for (let seed = 1; seed <= 400; seed++) {
      const r = rng(seed);
      const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;
      const categories = [undefined, "important", "personal", "calendar", "weird", ...ASIDE_KINDS];
      const rows = Array.from({ length: Math.floor(r() * 30) }, (_, i): PilotRow => {
        const category = pick(categories);
        const unread = r() < 0.8;
        const from = pick([
          ...Object.values(P),
          { email: "sami@example.com" },
          { email: "noreply@bank.example" },
        ]);
        return {
          ...row(`t${i}`, from),
          ...(r() < 0.05 && { lastFrom: undefined, participants: [] }),
          isBulk: r() < 0.4,
          unreadCount: unread ? 1 : 0,
          labelKeys: [
            ...(r() < 0.9 ? ["sys:inbox"] : []),
            ...(unread ? ["sys:unread"] : []),
            ...(r() < 0.2 ? ["sys:important"] : []),
          ],
          lastMessageAt: NOW - Math.floor(r() * 30 * DAY),
          ...(category && { triage: { category, needsReply: r() < 0.3 } }),
          ...(r() < 0.1 && { returnedAt: NOW - HOUR }),
          ...(r() < 0.05 && { snoozedUntil: NOW + DAY }),
        };
      });
      const dayStart = NOW - 10 * HOUR;
      const home = buildHome(rows, { dayStart, myEmails: ME, vips: ctx.vips });
      const briefs = new Map(
        rows.filter(() => r() < 0.4).map((t) => [t._id, r() < 0.5 ? due("2026-12-30") : brief()]),
      );
      const session: RunSession = {
        current: r() < 0.3 ? (rows[0]?._id ?? null) : null,
        order: rows.filter(() => r() < 0.3).map((t) => t._id),
        handled: rows
          .filter(() => r() < 0.2)
          .map((t) => ({
            threadId: t._id,
            lastMessageAt: t.lastMessageAt - (r() < 0.3 ? 1 : 0),
            place: "run" as const,
          })),
      };
      // The list and Home overlap, and a page boundary can repeat a row.
      const inbox = [...rows, ...rows.slice(0, 3)];
      const run = buildRun({ items: home.items, inbox }, briefs, session, ctx);
      const placed = [
        ...run.decisions.map((d) => d.threadId),
        ...run.fyi.map((f) => f.threadId),
        ...run.setAside.flatMap((g) => g.threadIds),
        ...run.handled,
      ];
      const want = new Set([
        ...home.items.map((i) => i.thread._id),
        ...rows.filter((t) => t.unreadCount > 0 && t.labelKeys.includes("sys:inbox")).map((t) => t._id),
      ]);
      expect(new Set(placed)).toEqual(want);
      expect(placed).toHaveLength(want.size);
      for (const g of run.setAside) expect(g.count).toBe(g.threadIds.length);
      if (run.position) expect(run.position.index).toBeLessThanOrEqual(run.position.total);
    }
  });
});
