// Focus: the sentences on the stage, and how a message is set.
import { describe, expect, it } from "vitest";
import { linkPieces, shownAs } from "../../ui-focus/logic/message";
import {
  askSentence,
  byDay,
  changedPieces,
  exactTime,
  recipients,
  whenWritten,
} from "../../ui-focus/logic/words";
import { tallySentence } from "../../ui-focus/state/tally";

const Z = "Europe/Zurich";
const NOW = Date.UTC(2026, 11, 23, 8, 12); // Wednesday 23 December 2026, 09:12

describe("the ask", () => {
  it.each([
    ["Choose 11 or 18 January", "2026-12-23", "Choose 11 or 18 January, today."],
    ["Say yes or no.", "2026-12-24", "Say yes or no, by tomorrow."],
    ["Say yes or no", "2026-12-28", "Say yes or no, by Monday."],
    ["Send the plan", "2027-01-06", "Send the plan, by 6 January."],
    ["Send the plan", "2027-09-06", "Send the plan, by 6 September 2027."],
    // Passed, unreadable, or already said.
    ["Send the plan.", "2026-12-20", "Send the plan."],
    ["Send the plan.", "soon", "Send the plan."],
    ["Can you come?", "2026-12-24", "Can you come?"],
    ["Answer by Thursday.", "2026-12-24", "Answer by Thursday."],
    ["Pick her up on Friday from ten.", "2026-12-25", "Pick her up on Friday from ten."],
  ])("%s %s", (ask, due, want) => expect(askSentence(ask, due, NOW, Z)).toBe(want));
  it("knows no day without a date", () => expect(byDay("", NOW, Z)).toBeNull());
});

describe("times and names", () => {
  it("are as short as they can be", () => {
    expect(whenWritten(NOW - 3_600_000, NOW, Z)).toBe("08:12");
    expect(whenWritten(NOW - 86_400_000, NOW, Z)).toBe("Yesterday, 09:12");
    expect(whenWritten(NOW - 2 * 86_400_000, NOW, Z)).toBe("Monday, 09:12");
    expect(whenWritten(NOW - 10 * 86_400_000, NOW, Z)).toBe("13 December");
    expect(exactTime(NOW + 31 * 86_400_000, NOW, Z)).toBe("Sat 23 January, 09:12");
  });
  it("say who gets it", () => {
    const [a, b, c, d] = ["Tomas Novak", "Aiko Sato", "Lena Fischer", "Theo Roth"].map((name) => ({
      name,
      email: `${name}@example.com`,
    }));
    expect(recipients([])).toBeNull();
    expect(recipients([a!])).toBe("Tomas Novak");
    expect(recipients([a!, b!])).toBe("Tomas and Aiko");
    expect(recipients([a!, b!, c!, d!])).toBe("Tomas, Aiko and 2 others");
    expect(recipients([{ email: "x@example.com" }])).toBe("x@example.com");
  });
  it("says what was done, and nothing when nothing was", () => {
    expect(tallySentence(new Map())).toBeNull();
    expect(
      tallySentence(
        new Map([
          ["a", "answered"],
          ["b", "answered"],
          ["c", "later"],
        ]),
      ),
    ).toBe("You answered two people and put off one conversation.");
  });
});

describe("changed words", () => {
  it("are marked, and together they are the new text", () => {
    const pieces = changedPieces("Yes, I would like to lead it.", "Yes, I will gladly lead it.");
    expect(pieces.map((p) => p.text).join("")).toBe("Yes, I will gladly lead it.");
    expect(pieces.filter((p) => p.changed).map((p) => p.text.trim())).toEqual(["will gladly"]);
  });
});

describe("a message", () => {
  const body = (html: string | null, text: string | null = null) => ({
    html,
    text,
    quoted: { htmlStart: null, textStart: null },
    attachments: [],
    remoteImageCount: 0,
    trackersRemoved: 0,
  });
  it("is set in our type when it is only text, with its paragraphs", () => {
    expect(
      shownAs(body("<p>Hi Sami,</p><p>One &amp; two.<br>Three</p><ul><li>a</li><li>b</li></ul>")),
    ).toMatchObject({
      kind: "text",
      text: "Hi Sami,\n\nOne & two.\nThree\n\n• a\n• b",
    });
    expect(shownAs(body(null, "Plain\n\ntext"))).toMatchObject({ kind: "text", text: "Plain\n\ntext" });
  });
  it.each([
    ["a table", "<table><tr><td>x</td></tr></table>"],
    ["an image", '<p>x</p><img data-akatsuki-src="https://x.example/a.png">'],
    ["a link whose address is not shown", '<p><a href="https://evil.example">your bank</a></p>'],
    ["numbers of a list", "<ol><li>x</li></ol>"],
  ])("keeps its own page when it has %s", (_, html) => expect(shownAs(body(html)).kind).toBe("html"));
  it("only links web addresses", () => {
    expect(linkPieces("See https://a.example/x. javascript:alert(1)")).toEqual([
      { text: "See ", url: null },
      { text: "https://a.example/x", url: "https://a.example/x" },
      { text: ". javascript:alert(1)", url: null },
    ]);
  });
});
