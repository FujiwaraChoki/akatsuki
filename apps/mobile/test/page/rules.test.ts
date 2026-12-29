import { SYS } from "@akatsuki/mail-model";
import { describe, expect, it } from "vitest";
import {
  type Act,
  fromThreadAction,
  ruleName,
  sayRule,
  textCond,
  textProblem,
  toThreadAction,
} from "../../ui-page/logic/rules";
import { snippetAdded, snippetPreview, snippetTyped } from "../../ui-page/logic/snippet";

const labels = [
  { _id: "l1", accountId: "g", labelKey: "l:l1", name: "Clients", exclusive: false },
  { _id: "f1", accountId: "i", labelKey: "l:f1", name: "Archive", exclusive: true, role: "archive" },
  { _id: "f2", accountId: "i", labelKey: "l:f2", name: "Trips", exclusive: true },
] as never[];
const google = { _id: "g", provider: "gmail", caps: { labels: true } } as never;
const imap = { _id: "i", provider: "imap", caps: { labels: false } } as never;
const words = {
  labels,
  accounts: [],
  nameOf: (e: string) => (e.startsWith("mara") ? "Mara Brandt" : e),
} as never;

describe("a rule as a sentence", () => {
  it("reads as one", () => {
    expect(
      sayRule(
        {
          match: "any",
          conds: [
            { f: "from_email", eq: "mara@x.example" },
            { f: "subject_contains", text: "receipt" },
          ],
        },
        [{ type: "archive" }],
        words,
      ),
    ).toBe("When Mara Brandt writes or the subject has “receipt”, archive it.");
  });
  it("has a name the server takes", () => {
    const name = ruleName(`When ${"somebody writes and ".repeat(9)}it ends, archive it.`);
    expect(name.length).toBeLessThanOrEqual(80);
    expect(name.startsWith("Somebody")).toBe(true);
  });
  it("does in each mailbox what archive means there, and reads it back", () => {
    for (const account of [google, imap])
      for (const type of ["archive", "trash", "spam", "star", "read"] as const) {
        const act: Act = { type };
        expect(fromThreadAction(toThreadAction(act, account, labels), labels)).toEqual(act);
      }
    expect(toThreadAction({ type: "archive" }, google, labels)).not.toEqual(
      toThreadAction({ type: "archive" }, imap, labels),
    );
  });
  it("keeps an action it has no words for", () => {
    const odd = { kind: "modify", add: ["l:unknown", SYS.starred], remove: [SYS.inbox] } as never;
    const act = fromThreadAction(odd, labels);
    expect(toThreadAction(act, google, labels)).toEqual(odd);
  });
  it("takes a domain out of an address and wants whole ones", () => {
    expect(textCond("from_domain", " Mara@Example.com ")).toEqual({ f: "from_domain", eq: "example.com" });
    expect(textProblem("from_email", "ravi")).toBe("Write the whole address.");
    expect(textProblem("from_email", "ravi@x.example")).toBeNull();
  });
});

describe("a snippet", () => {
  const thanks = { name: "Thanks", shortcut: "ty", bodyHtml: "<p>Hi {{first_name}},</p><p>Thank you.</p>" };
  const draft = { subject: "", to: [{ name: "Ravi Menon", email: "ravi@x.example" }] };
  const when = { now: 0, timeZone: "UTC" };
  const typed = (before: string, after: string) =>
    snippetTyped(before, after, [thanks] as never, draft, when);
  it("comes with the space after its short name", () => {
    const r = typed("Well. ;ty", "Well. ;ty ");
    expect(r?.text).toContain("Hi Ravi,");
    expect(r?.text).not.toContain(";ty");
  });
  it("does not come from anything else", () => {
    expect(typed(";t", ";ty")).toBeNull();
    expect(typed("party", "party ")).toBeNull();
    expect(typed("", ";ty ")).toBeNull();
    expect(typed(";no", ";no ")).toBeNull();
  });
  it("is its own paragraph when it is put in", () => {
    expect(snippetAdded("Hello. ", thanks as never, draft, when).text).toMatch(/^Hello\.\n\nHi Ravi,/);
  });
  it("shows no braces in a list", () => {
    expect(snippetPreview(thanks.bodyHtml)).toBe("Hi …, Thank you.");
  });
});
