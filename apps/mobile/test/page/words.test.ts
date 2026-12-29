// Page: the pure pieces the page is written with.
import { parseCommand } from "@akatsuki/pilot";
import { describe, expect, it } from "vitest";
import { strangerIn, withAddress } from "../../ui-page/logic/answer.ts";
import { subjectIn } from "../../ui-page/logic/heading.ts";
import { curly } from "../../ui-page/logic/journal.ts";
import { stepMonth, timesOf, weeksOf } from "../../ui-page/logic/month.ts";
import { mergeOrder } from "../../ui-page/logic/order.ts";
import { opening, paragraphs, pieces, quotedText, withoutGreeting } from "../../ui-page/logic/plainText.ts";
import { rowDate } from "../../ui-page/logic/when.ts";

const TZ = "Europe/Zurich";
const NOW = Date.parse("2026-12-23T08:12:00Z");
const DAY = 86_400_000;

describe("an address that was asked for", () => {
  const ctx = { open: null, letter: false, people: [], labels: [], now: NOW, timeZone: TZ } as never;
  const intent = parseCommand("tell Alex dinner is at eight", ctx);

  it("answers the question with an address, and with nothing else", () => {
    expect(strangerIn(intent)).toBe("Alex");
    expect(withAddress(intent, "alex@example.org")).toMatchObject({
      kind: "reply",
      to: { matches: [{ name: "Alex", email: "alex@example.org" }] },
    });
    expect(withAddress(intent, "archive the newsletters")).toBeNull();
    expect(withAddress(intent, "a@b.ch, c@d.ch")).toBeNull();
    expect(withAddress({ kind: "undo" }, "alex@example.org")).toBeNull();
  });
});

describe("the subject in its sentence", () => {
  it("loses only the word that is not part of it", () => {
    expect(subjectIn("about Moving dinner")).toBe("Moving dinner");
    expect(subjectIn("aboutMoving dinner")).toBe("Moving dinner");
    expect(subjectIn("Moving dinner")).toBe("Moving dinner");
    expect(subjectIn("about ")).toBe("");
    expect(subjectIn("about One\nTwo")).toBe("One Two");
  });
});

describe("a letter as text", () => {
  it("links what can be followed, without the full stop after it", () => {
    expect(pieces("See https://example.com/a. Or mail me@example.com!")).toEqual([
      { text: "See ", url: null },
      { text: "https://example.com/a", url: "https://example.com/a" },
      { text: ". Or mail ", url: null },
      { text: "me@example.com", url: "mailto:me@example.com" },
      { text: "!", url: null },
    ]);
    expect(pieces("javascript:alert(1)")).toEqual([{ text: "javascript:alert(1)", url: null }]);
  });

  it("folds only what is worth a tap, at the end of a sentence", () => {
    expect(opening("Short.")).toBeNull();
    const long = `${"One sentence here. ".repeat(40)}`;
    expect(opening(long)).toMatch(/here\.$/);
    expect(opening("x".repeat(900))!.length).toBeLessThan(320);
  });

  it("keeps the history apart", () => {
    const text = "Yes.\n\n> Can you?\n> Please.";
    expect(quotedText({ text, html: null, quoted: { textStart: 6, htmlStart: null } } as never)).toBe(
      "Can you?\nPlease.",
    );
  });
});

describe("times and days", () => {
  it("writes the day before the month, and the year only when it is another one", () => {
    expect(rowDate(NOW, NOW, TZ)).toBe("09:12");
    expect(rowDate(NOW - 2 * DAY, NOW, TZ)).toBe("Mon");
    expect(rowDate(NOW - 12 * DAY, NOW, TZ)).toBe("11 Dec");
    expect(rowDate(NOW - 400 * DAY, NOW, TZ)).toBe("18 Nov 2025");
  });

  it("lays a month out from Monday, with the days that are over", () => {
    const weeks = weeksOf(2026, 12, { y: 2026, m: 12, d: 23 });
    expect(weeks[0]!.map((d) => d?.d ?? null)).toEqual([null, 1, 2, 3, 4, 5, 6]);
    const days = weeks.flat().filter((d) => d !== null);
    expect(days).toHaveLength(31);
    expect(days.filter((d) => d.gone)).toHaveLength(22);
    expect(stepMonth({ y: 2026, m: 12 }, 1)).toEqual({ y: 2027, m: 1 });
    expect(stepMonth({ y: 2026, m: 1 }, -1)).toEqual({ y: 2025, m: 12 });
  });

  it("offers no time that has passed", () => {
    expect(timesOf({ y: 2026, m: 12, d: 23 }, NOW, TZ).map((t) => t.label)).toEqual([
      "Noon",
      "Afternoon",
      "Evening",
    ]);
  });
});

describe("the page", () => {
  it("keeps a sentence that is done where it stood", () => {
    expect(mergeOrder(["a", "b", "c"], ["a", "c", "d"], ["b"])).toEqual(["a", "b", "c", "d"]);
    expect(mergeOrder(["a", "b"], ["b"], ["a"])).toEqual(["a", "b"]);
  });

  it("sets quotation marks", () => {
    expect(curly(`Ravi's "yes" about "Lena's plan"`)).toBe("Ravi’s “yes” about “Lena’s plan”");
  });
});

describe("the three lines of their letter over your answer", () => {
  it("leave out a greeting on a line of its own, and nothing else", () => {
    expect(withoutGreeting("Hi Sami,\n\nHere it is.")).toBe("Here it is.");
    expect(withoutGreeting("Good morning Sami,\nHere it is.")).toBe("Here it is.");
    expect(withoutGreeting("Hi Sami, here it is.")).toBe("Hi Sami, here it is.");
    expect(withoutGreeting("Highlights first.\n\nThen the rest.")).toBe(
      "Highlights first.\n\nThen the rest.",
    );
    expect(withoutGreeting("Dear all")).toBe("Dear all");
  });
  it("keep their paragraphs", () => {
    expect(paragraphs("One\nline.\n\nTwo.\n \n\nThree.")).toEqual(["One\nline.", "Two.", "Three."]);
  });
});
