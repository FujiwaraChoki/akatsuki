import { describe, expect, it } from "vitest";
import { fillBlank, findBlanks, missingSentence, nextBlank, splitBlanks } from "../src/blanks.ts";

const labels = (s: string) => findBlanks(s).map((b) => b.label);

describe("findBlanks", () => {
  it.each([
    ["See you at [time].", ["time"]],
    ["[date] at [your address]", ["date", "your address"]],
    ["Meet ([time or place])", ["time or place"]],
    ["Um [Uhrzeit] in Zürich", ["Uhrzeit"]],
    ["時間は[時間]です", ["時間"]],
    ["[date]: works for me", ["date"]],
  ])("finds %s", (text, want) => expect(labels(text)).toEqual(want));

  it.each([
    "See [the plan](https://a.example)",
    "![logo](cid:1)",
    "[the plan][1] and [1]: https://a.example",
    "[spec]: https://a.example/spec",
    "As shown [1], [2, 3] and [4-6]",
    "A footnote[^note]",
    "He wrote [...] and [\u2026]",
    "the qoute [sic]",
    "Ticket [PROJ-12]",
    "- [ ] open\n- [x] done\n1. [X] too",
    "\\[time\\]",
    "rows[index] is code",
    "use `[time]` there",
    "```\n[time]\n```",
    "> can you do [time]?",
    "[two\nlines]",
    "[]",
    "[10:30]",
  ])("leaves %j alone", (text) => expect(labels(text)).toEqual([]));

  it("reports ranges in UTF-16 units and honours what the person keeps", () => {
    const text = "🎉 at [time] or [Tentative]";
    const [a] = findBlanks(text);
    expect(text.slice(a!.start, a!.end)).toBe("[time]");
    expect(findBlanks(text, { ignore: new Set(["Tentative"]) })).toHaveLength(1);
  });
});

describe("moving through and filling", () => {
  const text = "At [time], [place].";
  it("goes to the next one and wraps", () => {
    const first = nextBlank(text)!;
    expect(first.label).toBe("time");
    const second = nextBlank(text, first.end)!;
    expect(second.label).toBe("place");
    expect(nextBlank(text, second.end)).toEqual(first);
    expect(nextBlank("none")).toBeNull();
  });
  it("fills one, and never empties one", () => {
    const b = nextBlank(text)!;
    expect(fillBlank(text, b, " 14:30 ")).toEqual({ text: "At 14:30, [place].", caret: 8 });
    expect(fillBlank(text, b, "  ").text).toBe(text);
  });
  it("splits for rendering without losing a character", () => {
    const parts = splitBlanks(text);
    expect(parts.map((p) => p.text).join("")).toBe(text);
    expect(parts.filter((p) => p.blank).map((p) => p.text)).toEqual(["[time]", "[place]"]);
  });
});

describe("missingSentence", () => {
  it.each([
    ["[time]", "Fill in the time before you send."],
    ["[time] [your address]", "Fill in the time and your address before you send."],
    ["[time] and [time]", "Fill in the time before you send."],
    ["[insert date]", "Fill in the date before you send."],
    ["[LINK]", "Fill in the link before you send."],
    ["[XX]", "Fill in “XX” before you send."],
    [
      "[time] [date] [place] [price] [name]",
      "Fill in the time, the date, the place and two more before you send.",
    ],
  ])("%s", (text, want) => expect(missingSentence(findBlanks(text))).toBe(want));
  it("is null when nothing is missing", () => expect(missingSentence([])).toBeNull());
});
