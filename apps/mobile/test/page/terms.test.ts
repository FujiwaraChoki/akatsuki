import { describe, expect, it } from "vitest";
import { joinTerms, splitTerms, type TermContext, withValue, writeSearch } from "../../ui-page/logic/terms";

const ctx: TermContext = {
  people: [
    { name: "Ines Duarte", email: "ines@halden.example" },
    { name: "Mara Brandt", email: "mara@brandt.example" },
    { name: "Ravi Menon", email: "ravi@menon.example" },
    { name: "Ravi Shah", email: "ravi@shah.example" },
  ],
  now: Date.UTC(2026, 11, 23, 9),
  timeZone: "UTC",
  dayOf: (v) => Date.parse(v),
};
const say = (q: string, count: number | null = 2, more = false) =>
  writeSearch(splitTerms(q), { count, more }, ctx)
    .map((p) => p.text)
    .join("");

describe("a search as a sentence", () => {
  it("keeps quotes and brackets in one piece, and nothing is lost on the way back", () => {
    const q = 'from:ines subject:"signed copy (final)" -(a b) label:Contracts';
    const terms = splitTerms(q);
    expect(terms).toHaveLength(4);
    expect(joinTerms(terms)).toBe(q);
  });
  it("says each operator in words", () => {
    expect(say("from:ines label:Contracts")).toBe("Two conversations from Ines Duarte, labelled Contracts.");
    expect(say("is:unread category:newsletters", 1)).toBe("One unread newsletter.");
    expect(say("from:mara has:attachment after:2026-11-01", 30, true)).toBe(
      "More than 30 conversations from Mara Brandt, with a file, since 1 November.",
    );
    expect(say("-has:attachment newer_than:7d", null)).toBe(
      "Looking for conversations without a file, from the last seven days.",
    );
    expect(say("lease", 0)).toBe("No conversations mentioning “lease”.");
  });
  it("does not guess between two people of one name", () => {
    expect(say("from:ravi")).toBe("Two conversations from ravi.");
  });
  it("treats a search with OR as one part, so changing it cannot change its meaning", () => {
    expect(splitTerms("from:ines OR from:mara")).toHaveLength(1);
  });
  it("quotes a value that has spaces and drops an empty one", () => {
    const [t] = splitTerms("-subject:lease");
    expect(withValue(t!, "signed lease")?.raw).toBe('-subject:"signed lease"');
    expect(withValue(t!, "  ")).toBeNull();
  });
});
