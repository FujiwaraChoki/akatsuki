import { describe, expect, it } from "vitest";
import { briefAge, briefResult, briefVars } from "../src/features.ts";

const item = (threadId: string, reason: string, at: number) => ({
  threadId,
  from: { name: "Mia Example", email: "mia@example.com" },
  to: [{ email: "sam@example.org" }],
  subject: `Subject ${threadId}`,
  snippet: "Could you confirm by Friday?",
  isBulk: false,
  hasAttachments: false,
  reason,
  at,
});

describe("brief", () => {
  const now = new Date("2026-12-02T10:00:00Z");
  const day = 24 * 60 * 60 * 1000;

  it("ages in whole days", () => {
    expect(briefAge(now.getTime() - 5 * 3600_000, now.getTime())).toBe("today");
    expect(briefAge(now.getTime() - day - 1, now.getTime())).toBe("yesterday");
    expect(briefAge(now.getTime() - 4 * day, now.getTime())).toBe("4 days ago");
    expect(briefAge(now.getTime() + 1000, now.getTime())).toBe("today");
  });

  it("renders triage items with one reason line per key", () => {
    const { vars, keys } = briefVars({
      items: [item("t1", "asked", now.getTime() - 2 * day), item("t2", "vip", now.getTime())],
      userName: "Sam",
      timezone: "UTC",
      now,
    });
    expect(vars.today).toBe("2026-12-02");
    expect(vars.reasons).toBe("1: asked, 2 days ago\n2: vip, today");
    expect(vars.items).toContain("key: 2\nfrom: Mia Example <mia@example.com>");
    expect([...keys]).toEqual([
      ["1", "t1"],
      ["2", "t2"],
    ]);
  });

  it("maps keys back to threads and tolerates partial objects", () => {
    const keys = new Map([
      ["1", "t1"],
      ["2", "t2"],
    ]);
    expect(
      briefResult(keys, {
        brief: [
          { text: "Two people are waiting on you. ", key: null },
          { text: "Mia", key: "1" },
          undefined,
          { text: "x", key: "9" },
        ],
        items: [
          { key: "2", what: "Kofi asks about Saturday." },
          { key: "2", what: "dup" },
          { key: "1" },
          { key: "7", what: "?" },
        ],
      }),
    ).toEqual({
      segments: [
        { text: "Two people are waiting on you. ", threadId: null },
        { text: "Mia", threadId: "t1" },
        { text: "x", threadId: null },
      ],
      what: { t2: "Kofi asks about Saturday." },
    });
    expect(briefResult(keys, null)).toEqual({ segments: [], what: {} });
  });
});
