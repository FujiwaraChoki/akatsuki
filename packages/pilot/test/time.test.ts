import { describe, expect, it } from "vitest";
import * as web from "../../../apps/web/src/mail/snoozeTimes.ts";
import {
  findWhen,
  onPhrase,
  parseSnoozeInput,
  parseWhen,
  pastRange,
  snoozePresets,
  untilPhrase,
} from "../src/time.ts";
import { NOW, TZ } from "./fixtures.ts";

const fmt = (ms: number | null, tz = TZ) =>
  ms === null
    ? null
    : new Intl.DateTimeFormat("sv-SE", { timeZone: tz, dateStyle: "short", timeStyle: "short" }).format(ms);

describe("the same semantics as the web client's snoozeTimes", () => {
  const inputs = (
    "3h|2d|1w|45m|in 2 hours|an hour|a week|2 months|tonight|this evening|evening|eod|end of day|noon|morning|" +
    "tomorrow|tmrw 9am|tomorrow at 14:30|tomorrow evening|weekend|this weekend|next week|next month|next fri 3pm|" +
    "friday|fri 3pm|tuesday|nov 3|3 nov|november 3rd at 2pm|5th of january|2026-11-02|2027-01-05 9:30|9|25|17:30|" +
    "until friday|by monday|nonsense|0h|"
  ).split("|");
  const moments = [
    "2026-12-22T09:00:00Z",
    "2026-12-26T17:00:00Z",
    "2026-03-28T23:30:00Z",
    "2026-10-24T21:00:00Z",
  ];
  for (const tz of [TZ, "America/New_York", "Asia/Kolkata"])
    it(tz, () => {
      for (const m of moments) {
        const now = Date.parse(m);
        expect(snoozePresets(now, tz)).toEqual(web.snoozePresets(now, tz));
        for (const s of inputs)
          expect([s, parseSnoozeInput(s, now, tz)]).toEqual([s, web.parseSnoozeInput(s, now, tz)]);
      }
    });
});

describe("parseWhen", () => {
  it.each([
    ["until Monday", "2026-12-28 08:00"],
    ["Monday at nine", "2026-12-28 09:00"],
    ["tomorrow at three", "2026-12-23 15:00"],
    ["Monday morning", "2026-12-28 08:00"],
    ["Monday afternoon", "2026-12-28 13:00"],
    ["on Friday evening", "2026-12-25 19:00"],
    ["tomorrow morning", "2026-12-23 08:00"],
    ["tomorrow night", "2026-12-23 19:00"],
    ["9am tomorrow", "2026-12-23 09:00"],
    ["10:30 on Friday", "2026-12-25 10:30"],
    ["noon tomorrow", "2026-12-23 12:00"],
    ["in 2 hours", "2026-12-22 12:00"],
    ["in two hours", "2026-12-22 12:00"],
    ["in a couple of days", "2026-12-24 10:00"],
    ["for a few days", "2026-12-25 10:00"],
    ["half an hour", "2026-12-22 10:30"],
    ["a week from now", "2026-12-29 10:00"],
    ["the 5th", "2027-01-05 08:00"],
    ["on the 24th at 3pm", "2026-12-24 15:00"],
    ["the 31st", "2026-12-31 08:00"],
    ["the 5th of next month", "2027-01-05 08:00"],
    ["5 January", "2027-01-05 08:00"],
    ["next week", "2026-12-28 08:00"],
    ["Friday next week", "2027-01-01 08:00"],
    ["next week on Wednesday at 2pm", "2026-12-30 14:00"],
    ["the day after tomorrow", "2026-12-24 08:00"],
    ["the weekend", "2026-12-26 08:00"],
    ["after the weekend", "2026-12-28 08:00"],
    ["after the 5th", "2027-01-06 08:00"],
    ["after lunch", "2026-12-22 13:00"],
    ["later today", "2026-12-22 13:00"],
    ["end of the week", "2026-12-25 17:00"],
    ["end of the month", "2026-12-31 17:00"],
    ["first thing tomorrow", "2026-12-23 08:00"],
    ["first thing Monday", "2026-12-28 08:00"],
    ["Until Monday.", "2026-12-28 08:00"],
  ])("%s", (input, want) => expect(fmt(parseWhen(input, NOW, TZ))).toBe(want));

  it.each([
    "",
    "Lena",
    "yesterday",
    "this morning",
    "the 32nd",
    "the newsletters",
    "25:00",
    "after the meeting",
  ])("%j is not a future time", (input) => expect(parseWhen(input, NOW, TZ)).toBeNull());

  it("keeps eight in the morning across a clock change", () => {
    const now = Date.parse("2026-03-28T10:00:00Z");
    expect(fmt(parseWhen("tomorrow", now, TZ))).toBe("2026-03-29 08:00");
  });
  it("the 31st skips short months", () => {
    expect(fmt(parseWhen("the 31st", Date.parse("2027-02-10T10:00:00Z"), TZ))).toBe("2027-03-31 08:00");
  });
  it("end of the week on a Friday is that day until five", () => {
    expect(fmt(parseWhen("end of the week", Date.parse("2026-12-25T09:00:00Z"), TZ))).toBe(
      "2026-12-25 17:00",
    );
    expect(fmt(parseWhen("end of the week", Date.parse("2026-12-25T17:00:00Z"), TZ))).toBe(
      "2027-01-01 17:00",
    );
  });
});

describe("findWhen", () => {
  it.each([
    ["Lena until Monday", "Lena", "2026-12-28 08:00"],
    ["until Monday everything from Lena", "everything from Lena", "2026-12-28 08:00"],
    ["this for 2 days", "this", "2026-12-24 10:00"],
    ["the lease tomorrow at 9", "the lease", "2026-12-23 09:00"],
    ["on Monday to reply to Lena", "to reply to Lena", "2026-12-28 08:00"],
    ["the May 5 offsite until Friday", "the May 5 offsite", "2026-12-25 08:00"],
    ["Ravi to Friday", "Ravi", "2026-12-25 08:00"],
  ])("%s", (line, rest, at) => {
    const hit = findWhen(line, NOW, TZ)!;
    expect([hit.rest, fmt(hit.at)]).toEqual([rest, at]);
  });
  it.each(["the last 3", "Lena", "all 5 newsletters", "notes for 2"])("%s has none", (line) =>
    expect(findWhen(line, NOW, TZ)).toBeNull(),
  );
});

describe("pastRange", () => {
  it.each([
    ["today", "2026-12-22", "2026-12-23"],
    ["yesterday", "2026-12-21", "2026-12-22"],
    ["this week", "2026-12-21", "2026-12-28"],
    ["last week", "2026-12-14", "2026-12-21"],
    ["last month", "2026-11-01", "2026-12-01"],
    ["Monday", "2026-12-21", "2026-12-22"],
    ["Tuesday", "2026-12-15", "2026-12-16"],
    ["November", "2026-11-01", "2026-12-01"],
    ["March 2025", "2025-03-01", "2025-04-01"],
    ["5 November", "2026-11-05", "2026-11-06"],
    ["24 December", "2025-12-24", "2025-12-25"],
  ])("%s", (s, from, to) => {
    const r = pastRange(s, NOW, TZ)!;
    expect([fmt(r.from), fmt(r.to)]).toEqual([`${from} 00:00`, `${to} 00:00`]);
  });
  it("knows what is not a date", () => expect(pastRange("GitHub", NOW, TZ)).toBeNull());
});

describe("saying a time", () => {
  it.each([
    ["Monday", "Monday", "on Monday"],
    ["tomorrow", "tomorrow", "tomorrow"],
    ["tomorrow afternoon", "tomorrow afternoon", "tomorrow afternoon"],
    ["tonight", "this evening", "this evening"],
    ["15:00", "15:00", "at 15:00"],
    ["Friday at 14:30", "Friday at 14:30", "on Friday at 14:30"],
    ["next tuesday", "next Tuesday", "next Tuesday"],
    ["the 5th", "5 January 2027", "on 5 January 2027"],
  ])("%s", (input, until, on) => {
    const at = parseWhen(input, NOW, TZ)!;
    expect([untilPhrase(at, NOW, TZ), onPhrase(at, NOW, TZ)]).toEqual([until, on]);
  });
});
