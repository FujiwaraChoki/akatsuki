import { describe, expect, it, vi } from "vitest";
import { type LetterStart, startLetter, subjectFor } from "../src/letter.ts";
import type { Addr } from "../src/types.ts";
import { P, PEOPLE } from "./fixtures.ts";

const CONTACTS: Addr[] = [
  { name: "Bob Miller", email: "bob@miller.example" },
  { name: "Bob Ross", email: "bob@ross.example" },
  { name: "Jana Weber", email: "jana@weber.example" },
];
const lookup = (name: string) => CONTACTS.filter((c) => c.name!.toLowerCase().includes(name.toLowerCase()));
const names = (list: readonly Addr[]) => list.map((a) => a.email.split("@")[0]).join("+");
const say = (l: LetterStart) =>
  [
    `to ${names(l.to)}`,
    l.cc.length > 0 && `cc ${names(l.cc)}`,
    l.bcc.length > 0 && `bcc ${names(l.bcc)}`,
    ...l.unresolved.map((u) => `${u.field}? ${u.text}×${u.choices.length}`),
    `: ${l.instruction}`,
    l.subject && `<${l.subject}>`,
  ]
    .filter(Boolean)
    .join(" ");

describe("startLetter", () => {
  it.each([
    ["write to Tomas about moving dinner", "to tomas : about moving dinner <Moving dinner>"],
    ["Tomas about moving dinner", "to tomas : about moving dinner <Moving dinner>"],
    ["Tomas, dinner moves to eight", "to tomas : dinner moves to eight"],
    ["tell Tomas dinner moves to eight, cc Lena", "to tomas cc lena : dinner moves to eight"],
    ["tell Tomas yes, cc Lena and bcc Mara", "to tomas cc lena bcc mara : yes"],
    ["tell Lena and Ravi that lunch is on me", "to lena+ravi : lunch is on me"],
    [
      "invite Ravi and Aiko to dinner on Friday",
      "to ravi+aiko : invite them to dinner on Friday <Dinner on Friday>",
    ],
    ["thank Aiko for the budget", "to aiko : thank them for the budget <Thank you for the budget>"],
    ["happy birthday to Aiko", "to aiko : happy birthday"],
    ["write a birthday card to Aiko", "to aiko : birthday card"],
    ["email jo@new.example about the price list", "to jo : about the price list <Price list>"],
    ["Lena", "to lena : "],
    ["ask Sofia for the invoice", "to  to? Sofia×2 : ask them for the invoice"],
    ["write to Bob about dinner", "to  to? Bob×0 : about dinner <Dinner>"],
    ["I need to move the appointment", "to  : I need to move the appointment"],
    ["", "to  : "],
  ])("%s", async (line, want) => expect(say(await startLetter(line, { people: PEOPLE }))).toBe(want));

  it.each([
    ["write to Lena with the subject Keys, say I left them inside", "Keys", "I left them inside"],
    ["send Ravi an email. Subject: Portfolio. Say yes", "Portfolio", "yes"],
    ['write to Mara, subject "Lease, signed"', "Lease, signed", ""],
    ["tell Ravi the subject is closed", "", "the subject is closed"],
  ])("a subject that was named: %s", async (line, subject, instruction) =>
    expect(await startLetter(line, { people: PEOPLE })).toMatchObject({ subject, instruction }),
  );

  it("“copy” is only a recipient in front of a person", async () => {
    expect(say(await startLetter("tell Tomas to copy the numbers", { people: PEOPLE }))).toBe(
      "to tomas : ask them to copy the numbers",
    );
  });

  it("asks the contacts only for names nobody at hand has", async () => {
    const asked = vi.fn(lookup);
    await startLetter("write to Tomas about dinner", { people: PEOPLE, lookup: asked });
    expect(asked).not.toHaveBeenCalled();
    const l = await startLetter("write to Jana about dinner", { people: PEOPLE, lookup: asked });
    expect(l.to).toEqual([CONTACTS[2]]);
    expect(asked).toHaveBeenCalledWith("Jana");
  });

  it("several contacts are a choice, a full name or a lower-case one is not", async () => {
    const at = (line: string) => startLetter(line, { people: PEOPLE, lookup: async (n) => lookup(n) });
    expect((await at("write to Bob about dinner")).unresolved).toEqual([
      { text: "Bob", field: "to", choices: [CONTACTS[0], CONTACTS[1]] },
    ]);
    expect((await at("tell Bob Ross yes, cc Jana")).to).toEqual([CONTACTS[1]]);
    expect((await at("tell Bob Ross yes, cc Jana")).cc).toEqual([CONTACTS[2]]);
    expect((await at("jana about dinner")).to).toEqual([CONTACTS[2]]);
  });

  it("does not change the people it was given", async () => {
    const people = [P.lena];
    await startLetter("jana about dinner", { people, lookup });
    expect(people).toEqual([P.lena]);
  });
});

describe("subjectFor", () => {
  it.each([
    ["about moving dinner, does Friday work", "", "Moving dinner"],
    ["about the quote and ask for a date", "", "Quote"],
    ["thank them for the budget", "Hi Aiko,\n\nThanks!", "Thank you for the budget"],
    ["dinner is at eight", "Hi Tomas,\n\nDinner moves to eight. See you.", "Dinner moves to eight"],
    [
      "",
      "Dear Mara,\n\nI hope you are well. I wanted to let you know that the lease is signed. Bye",
      "The lease is signed",
    ],
    ["", "Hello Ravi, just a quick note to say the keys are here.", "The keys are here"],
    ["", "Can we meet?", "Can we meet?"],
    ["", "Dear Mara,\nCould you send [document]?", ""],
    ["yes", "", ""],
    [
      "invite Kwame to dinner on Saturday",
      "Hi Kwame,\n\nWould you like to have dinner?",
      "Dinner on Saturday",
    ],
  ])("%s / %s", (instruction, body, want) => expect(subjectFor(instruction, body)).toBe(want));
  it("is short", () => {
    const long = subjectFor("", `Hi,\n\n${"the quarterly numbers and the plan ".repeat(8)}.`);
    expect(long.length).toBeLessThanOrEqual(60);
    expect(long).toMatch(/^The quarterly numbers.*…$/);
  });
});
