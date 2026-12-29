// Focus, Settings: a rule acts on real mail without asking again, and a template must not eat what was typed.
import { describe, expect, it } from "vitest";
import { historyOf, horizonAt, planWords } from "../../ui-focus/logic/account";
import {
  type Act,
  blockedBy,
  blockName,
  fromAction,
  type Rule,
  type RuleAccount,
  type RuleLabel,
  ruleProblem,
  tidy,
  toAction,
} from "../../ui-focus/logic/rules";
import { placeTyped } from "../../ui-focus/logic/templates";

const gmail = { _id: "g", email: "a@example.com", provider: "gmail" } as RuleAccount;
const imap = { _id: "i", email: "b@example.org", provider: "imap" } as RuleAccount;
const label = (accountId: string, id: string, over: object = {}): RuleLabel =>
  ({ _id: id, accountId, labelKey: `l:${id}`, name: id, exclusive: false, ...over }) as RuleLabel;
const labels = [
  label("g", "press"),
  label("i", "old", { role: "archive", exclusive: true }),
  label("i", "bills", { exclusive: true }),
];
const rule = (...conds: Rule["conds"]): Rule => ({ match: "all", conds });

describe("a rule", () => {
  it("is refused when it would act on everything, or on nothing", () => {
    const archive: Act[] = [{ type: "archive" }];
    expect(ruleProblem(rule(), archive)).toBeTruthy();
    expect(ruleProblem(rule({ f: "from_email", eq: "  " }), archive)).toBeTruthy();
    expect(ruleProblem(rule({ f: "subject_contains", text: "" }), archive)).toBeTruthy();
    expect(ruleProblem(rule({ f: "from_email", eq: "anna" }), archive)).toBeTruthy();
    expect(ruleProblem(rule({ f: "from_domain", eq: "example" }), archive)).toBeTruthy();
    expect(ruleProblem(rule({ f: "from_email", eq: "anna@example.com" }), [])).toBeTruthy();
    expect(ruleProblem(rule({ f: "from_email", eq: "anna@example.com" }), archive)).toBeNull();
  });
  it("opens again as it was saved, in both kinds of mailbox", () => {
    const simple = ["archive", "read", "star", "important", "trash", "spam"] as const;
    for (const account of [gmail, imap])
      for (const type of simple)
        expect(fromAction(toAction({ type }, account, labels), labels), `${account._id} ${type}`).toEqual({
          type,
        });
    const press: Act = { type: "label", labelId: "press" };
    expect(fromAction(toAction(press, gmail, labels), labels)).toEqual(press);
    const bills: Act = { type: "move", to: "l:bills" };
    expect(fromAction(toAction(bills, imap, labels), labels)).toEqual(bills);
  });
  it("keeps an action it has no words for", () => {
    const action = { kind: "modify" as const, add: ["l:press"], remove: ["sys:inbox"] };
    const act = fromAction(action, labels);
    expect(act.type).toBe("other");
    expect(toAction(act, gmail, labels)).toEqual(action);
  });
  it("does not archive in a mailbox that has no archive", () => {
    expect(() => toAction({ type: "archive" }, imap, [])).toThrow();
  });
  it("compares addresses as the server does", () => {
    expect(
      tidy(rule({ f: "from_email", eq: " Anna@Example.com " }, { f: "from_domain", eq: "@Example.com" }))
        .conds,
    ).toEqual([
      { f: "from_email", eq: "anna@example.com" },
      { f: "from_domain", eq: "example.com" },
    ]);
  });
  it("is a blocked sender by either name, and only then", () => {
    const trash = [{ kind: "trash" as const }];
    const from = rule({ f: "from_email", eq: "x@example.com" });
    expect(blockedBy({ name: blockName("X@example.com"), rule: from, actions: trash })).toBe("x@example.com");
    expect(blockedBy({ name: "Block X", rule: from, actions: trash })).toBe("x@example.com");
    expect(
      blockedBy({ name: "Block X", rule: from, actions: [toAction({ type: "read" }, gmail, labels)] }),
    ).toBeNull();
    expect(blockedBy({ name: "Newsletters", rule: from, actions: trash })).toBeNull();
  });
});

describe("a template by its short name", () => {
  const all = [{ _id: "1", name: "Address", shortcut: "addr", bodyHtml: "<p>Idastrasse 14</p>" }];
  const around = { subject: "", to: [], now: 0, timeZone: "UTC" };
  const type = (before: string, ch: string, at = before.length) =>
    placeTyped(before, before.slice(0, at) + ch + before.slice(at), all, around);
  it("takes the place of the short name and leaves the rest", () => {
    expect(type("Come to ;addr", " ")?.text).toMatch(/^Come to Idastrasse 14/);
    const middle = type("Come to ;addr\nBye", " ", 13)!.text;
    expect(middle).toMatch(/^Come to Idastrasse 14/);
    expect(middle).toMatch(/Bye$/);
  });
  it("does nothing for other words, other keys or pasted text", () => {
    expect(type("Come to ;nope", " ")).toBeNull();
    expect(type("Come to addr", " ")).toBeNull();
    expect(type("Come to ;addr", "x")).toBeNull();
    expect(placeTyped("", ";addr ", all, around)).toBeNull();
    expect(placeTyped("Come to ;addr ", "Come to ;addr", all, around)).toBeNull();
  });
});

describe("account", () => {
  it("never names a price or a way to buy", () => {
    const day = 86_400_000;
    for (const state of ["none", "trialing", "active", "grace", "lapsed", "selfhost"] as const)
      for (const cancelAtPeriodEnd of [true, false]) {
        const w = planWords(
          { state, hostedSync: true, managedAi: true, until: 9 * day },
          { status: state, trialEnd: 9 * day, currentPeriodEnd: 9 * day, cancelAtPeriodEnd },
          0,
          "UTC",
        );
        expect(`${w.title} ${w.detail ?? ""}`).not.toMatch(
          /[$€£]|CHF|USD|\d+[.,]\d\d|subscribe|upgrade|buy|http|akatsuki\.\w/i,
        );
      }
  });
  it("reads back how far a mailbox goes", () => {
    const at = { createdAt: 1_790_000_000_000, backfillHorizonAt: 0 };
    for (const h of ["90d", "1y", "all"] as const)
      expect(historyOf({ ...at, backfillHorizonAt: horizonAt(h, at) })).toBe(h);
  });
});
