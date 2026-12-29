import { describe, expect, it } from "vitest";
import { matchPeople, readPeople } from "../src/people.ts";
import {
  capitalize,
  cleanSubject,
  clip,
  countOf,
  firstNameOf,
  listOf,
  listSome,
  numberWord,
  personOf,
  stop,
} from "../src/words.ts";
import { ME, P, PEOPLE, row } from "./fixtures.ts";

describe("words", () => {
  it("numbers and lists", () => {
    expect([0, 1, 10, 11].map(numberWord)).toEqual(["no", "one", "ten", "11"]);
    expect([countOf(1, "receipt", "receipts"), countOf(6, "receipt", "receipts")]).toEqual([
      "one receipt",
      "six receipts",
    ]);
    expect([[], ["a"], ["a", "b"], ["a", "b", "c"]].map(listOf)).toEqual(["", "a", "a and b", "a, b and c"]);
    expect(listSome(["a", "b", "c", "d"], 3)).toBe("a, b, c and d");
    expect(listSome(["a", "b", "c", "d", "e"], 3)).toBe("a, b, c and two more");
  });
  it.each([
    ["Ana Lopez", "Ana"],
    ["Lopez, Ana", "Ana"],
    ["Dr. Ana Lopez", "Ana"],
    ["Notion Team", "Notion Team"],
    ["The Browser", "The Browser"],
    ["ana@lopez.example", "ana@lopez.example"],
  ])("first name of %s", (name, want) => expect(firstNameOf({ name, email: "x@y.example" })).toBe(want));
  it("text", () => {
    expect(cleanSubject("Re: AW: Fwd:  The  lease")).toBe("The lease");
    expect(cleanSubject("Resume")).toBe("Resume");
    expect(clip("one two three four", 12)).toBe("one two…");
    expect([stop("Yes"), stop("Yes?"), stop("“Yes.”")]).toEqual(["Yes.", "Yes?", "“Yes.”"]);
    expect([capitalize("élan"), capitalize("")]).toEqual(["Élan", ""]);
  });
  it("the person of a conversation is never the user", () => {
    const sent = row(
      "a",
      { email: "SAMI@example.com" },
      { participants: [{ email: "sami@example.com" }, P.lena] },
    );
    expect(personOf(sent, ME)).toEqual(P.lena);
  });
});

describe("people", () => {
  const read = (text: string, loose = false) => {
    const { refs, rest } = readPeople(text, PEOPLE, { loose });
    return `${refs.map((r) => `${r.text}×${r.matches.length}`).join("+")}|${rest}`;
  };
  it.each([
    ["Lena yes", "Lena×1|yes"],
    ["lena fischer, yes", "lena fischer×1|, yes"],
    ["Lena, Ravi and Tomas about dinner", "Lena×1+Ravi×1+Tomas×1|about dinner"],
    ["Sofia yes", "Sofia×2|yes"],
    ["Bob Miller that it is fine", "Bob Miller×0|that it is fine"],
    ["bob that it is fine", "|bob that it is fine"],
    ["for a new date", "|for a new date"],
    ["Ravi's email saying yes", "Ravi×1|saying yes"],
    ["Mara's assistant that it is fine", "Mara's assistant×0|that it is fine"],
    ["new@person.example: hello", "new@person.example×1|: hello"],
  ])("%s", (text, want) => expect(read(text)).toBe(want));
  it("loose takes lower-case names", () => {
    expect(read("bob that it is fine", true)).toBe("bob×0|that it is fine");
    expect(read("the landlord that it is fine", true)).toBe("the landlord×0|that it is fine");
  });
  it("matches without accents and by initial, and by domain only for senders", () => {
    const people = [{ name: "Zoë Ångström", email: "z@a.example" }, { email: "noreply@github.com" }];
    expect(matchPeople("zoe angstrom", people)).toHaveLength(1);
    expect(matchPeople("Zoe A", people)).toHaveLength(1);
    expect(matchPeople("GitHub", people)).toHaveLength(0);
    expect(matchPeople("GitHub", people, { domain: true })).toHaveLength(1);
  });
});
