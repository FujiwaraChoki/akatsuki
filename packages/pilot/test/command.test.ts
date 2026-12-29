import { describe, expect, it } from "vitest";
import { type CommandContext, type Intent, parseCommand } from "../src/command.ts";
import type { PersonRef } from "../src/people.ts";
import type { Selection } from "../src/selection.ts";
import { command, NOW, openRavi, P, PEOPLE, TZ } from "./fixtures.ts";

const at = (ms: number | null) =>
  ms === null
    ? "?"
    : new Intl.DateTimeFormat("sv-SE", { timeZone: TZ, dateStyle: "short", timeStyle: "short" }).format(ms);
const who = (r: PersonRef) =>
  r.matches.length === 1 ? r.matches[0]!.email.split("@")[0] : `${r.text}×${r.matches.length}`;
const what = (s: Selection): string =>
  [
    s.open && "this",
    s.shown && "those",
    s.everything && "all",
    ...s.categories,
    ...s.people.map((p) => `from:${who(p)}`),
    s.unread !== null && (s.unread ? "unread" : "read"),
    s.starred && "starred",
    s.attachment && "file",
    s.from !== null && `>=${at(s.from)}`,
    s.to !== null && `<${at(s.to)}`,
    s.text && `"${s.text}"`,
    s.limit !== null && `newest:${s.limit}`,
    s.or && `or(${what(s.or)})`,
    s.except && `-(${what(s.except)})`,
  ]
    .filter(Boolean)
    .join(" ");
/** One line per intent, so the tables below read. */
const say = (i: Intent): string => {
  switch (i.kind) {
    case "act":
      return [
        i.verb,
        `[${what(i.selection)}]`,
        (i.verb === "snooze" || i.verb === "remind") && at(i.until),
        i.label && `${i.label.name}${i.label.id ? "" : "?"}`,
        i.note && `note:${i.note}`,
        i.rest && `| ${i.rest}`,
      ]
        .filter(Boolean)
        .join(" ");
    case "reply":
      return `reply ${i.to === "open" ? "open" : [i.to, ...(i.also ?? [])].map(who).join("+")}: ${i.instruction}${i.rest ? ` | ${i.rest}` : ""}`;
    case "forward":
      return `forward [${what(i.what)}] ${i.to.map(who).join("+")}: ${i.instruction}`;
    case "revise":
      return `revise: ${i.instruction}`;
    case "compose":
      return `compose ${i.recipients.map(who).join("+")}: ${i.instruction}${i.subjectHint ? ` <${i.subjectHint}>` : ""}`;
    case "find":
      return `find${i.guess ? "?" : ""}: ${i.sentence}`;
    case "navigate":
      return `go ${i.label?.name ?? i.to}`;
    default:
      return i.kind;
  }
};
const read = (line: string, extra: Partial<CommandContext> = {}) => say(parseCommand(line, command(extra)));
const OPEN = { open: openRavi };

describe("replies", () => {
  it.each([
    ["tell Ravi yes but after the 5th", "reply ravi: yes but after the 5th"],
    ["Tell ravi yes.", "reply ravi: yes"],
    ["please tell Ravi Menon that I'll be there", "reply ravi: I'll be there"],
    ["tell Lena to send the contract again", "reply lena: ask them to send the contract again"],
    ["ask Lena whether four weeks is enough", "reply lena: ask them whether four weeks is enough"],
    ["ask Lena for the invoice", "reply lena: ask them for the invoice"],
    ["thank Aiko for the budget", "reply aiko: thank them for the budget"],
    ["let Mara know that the lease is signed", "reply mara: the lease is signed"],
    ["remind Lena about the invoice", "reply lena: remind them about the invoice"],
    ["reply to Ravi: yes, Thursday works", "reply ravi: yes, Thursday works"],
    ["reply to Ravi saying I'm away", "reply ravi: I'm away"],
    ["reply to Ravi and say no", "reply ravi: no"],
    ["answer Lena that it is fine", "reply lena: it is fine"],
    ["get back to Mara with a yes", "reply mara: a yes"],
    ["write back to Tomas that Friday is good", "reply tomas: Friday is good"],
    ["say yes to Ravi", "reply ravi: yes"],
    ["say no to Mara's offer", "reply mara: no to their offer"],
    ["reply to Ravi's email saying yes", "reply ravi: yes"],
    ["answer Mara's question: Friday", "reply mara: Friday"],
    ["tell Mara's assistant that it is fine", "reply Mara's assistant×0: it is fine"],
    ["tell the landlord that the heating is broken", "reply the landlord×0: the heating is broken"],
    ["tell Bob yes", "reply Bob×0: yes"],
    ["tell Sofia yes", "reply Sofia×2: yes"],
    ["tell Sofia Lind yes", "reply sofia.lind: yes"],
    ["tell Sofia R yes", "reply sofia: yes"],
    ["tell ravi@studio.example yes", "reply ravi: yes"],
    ["Hey Akatsuki, could you tell Ravi yes?", "reply ravi: yes"],
    ["tell Ravi and Lena that dinner is at eight", "reply ravi+lena: dinner is at eight"],
  ])("%s", (line, want) => expect(read(line)).toBe(want));

  it.each([
    ["tell Ravi yes", "reply open: yes"],
    ["tell him yes", "reply open: yes"],
    ["reply yes", "reply open: yes"],
    ["Reply: Yes", "reply open: Yes"],
    ["reply that I'm away Friday", "reply open: I'm away Friday"],
    ["ask them for a new date", "reply open: ask them for a new date"],
    ["tell Lena yes", "reply lena: yes"],
  ])("with a conversation open: %s", (line, want) => expect(read(line, OPEN)).toBe(want));
});

describe("changing the open reply", () => {
  it.each([
    "shorter",
    "make it warmer",
    "a bit more formal",
    "add that I'm away Friday",
    "say yes",
    "yes but after the 5th",
    "in German",
    "ask for a new date",
    "decline politely",
    "mention the lease",
    "delete the last sentence",
    "remove the greeting",
    "remove the part about dinner",
    "clean up the wording",
    "move the second paragraph to the top",
    "don't mention the price",
    "what about Friday",
    "push the meeting to Friday",
    "clean it up",
    "change Thursday to Friday",
    'delete "best regards"',
  ])("%s", (line) => {
    expect(read(line, OPEN)).toBe(`revise: ${line}`);
    expect(read(line, { letter: true })).toBe(`revise: ${line}`);
  });
  it("without anything open these are searches, marked as a guess", () => {
    expect(read("shorter")).toBe("find?: shorter");
    expect(read("delete the last sentence")).toMatch(/^trash \["last sentence"\]$/);
  });
});

describe("new messages", () => {
  it.each([
    ["write to Tomas about moving dinner", "compose tomas: about moving dinner <Moving dinner>"],
    ["write to tomas about moving dinner", "compose tomas: about moving dinner <Moving dinner>"],
    ["email Tomas that dinner moves to eight", "compose tomas: dinner moves to eight"],
    ["new message to Lena and Ravi: lunch on Friday?", "compose lena+ravi: lunch on Friday?"],
    ["send Tomas a note about the keys", "compose tomas: about the keys <Keys>"],
    ["send a quick note to Aiko about the budget", "compose aiko: about the budget <Budget>"],
    ["write a thank you note to Aiko for the budget", "compose aiko: thank you note for the budget"],
    ["draft an email to jo@new.example, ask for the price list", "compose jo: ask for the price list"],
    ["message Mara", "compose mara: "],
    ["write a birthday card to Aiko", "compose aiko: birthday card"],
    ["write to Lena's team about the launch", "compose Lena's team×0: about the launch <Launch>"],
    ["new message", "compose : "],
    ["write", "compose : "],
    ["write that I'm away Friday", "compose : I'm away Friday"],
    [
      "email Bob Miller about the quote and ask for a date",
      "compose Bob Miller×0: about the quote and ask for a date <Quote>",
    ],
    ["write to bob about dinner", "compose bob×0: about dinner <Dinner>"],
    ["write to Sofia about lunch", "compose Sofia×2: about lunch <Lunch>"],
  ])("%s", (line, want) => expect(read(line)).toBe(want));
});

describe("words that start something new", () => {
  it.each([
    ["introduce Lena to Ravi", {}, "compose lena+ravi: introduce Lena and Ravi to each other"],
    ["send Lena a birthday message", {}, "compose lena: birthday message"],
    ["send Lena a quick note about the lease", {}, "compose lena: about the lease <Lease>"],
    ["wish Lena a happy birthday", {}, "compose lena: wish them a happy birthday"],
  ])("%s", (line, extra, expected) => {
    expect(read(line, extra)).toBe(expected);
  });
});

describe("actions", () => {
  it.each([
    ["archive the newsletters", "archive [newsletters]"],
    ["Archive all newsletters please", "archive [newsletters]"],
    ["archive newsletters and receipts", "archive [newsletters receipts]"],
    ["archive everything from Lena", "archive [from:lena]"],
    ["archive Lena's mail", "archive [from:lena]"],
    ["archive Lena's and Ravi's emails", "archive [from:lena from:ravi]"],
    ["archive newsletters and receipts from Lena", "archive [newsletters receipts from:lena]"],
    ["archive the newsletters and everything from Lena", "archive [newsletters or(from:lena)]"],
    [
      "archive Lena and the receipts from last month",
      "archive [from:lena or(receipts >=2026-11-01 00:00 <2026-12-01 00:00)]",
    ],
    ["archive two newsletters", "archive [newsletters newest:2]"],
    ["archive the last 3 receipts", "archive [receipts newest:3]"],
    ["archive everything from GitHub", "archive [from:GitHub×0]"],
    ["archive everything except Lena", "archive [all -(from:lena)]"],
    ["archive everything but Lena and Ravi", "archive [all -(from:lena from:ravi)]"],
    ["archive the newsletters except Stratechery's", "archive [newsletters -(from:Stratechery×0)]"],
    ["archive newsletters older than a week", "archive [newsletters <2026-12-15 10:00]"],
    ["archive everything older than two months", "archive [<2026-10-23 11:00]"],
    ["archive the receipts from last month", "archive [receipts >=2026-11-01 00:00 <2026-12-01 00:00]"],
    ["archive yesterday's newsletters", "archive [newsletters >=2026-12-21 00:00 <2026-12-22 00:00]"],
    ["archive everything before Monday", "archive [<2026-12-21 00:00]"],
    ["archive read mail", "archive [read]"],
    ["archive the thread about the offsite", 'archive ["offsite"]'],
    ["archive my inbox", "archive [all]"],
    ["clear the newsletters", "archive [newsletters]"],
    ["clear out my inbox", "archive [all]"],
    ["clean up the promotions", "archive [promotions]"],
    ["get rid of the newsletters", "archive [newsletters]"],
    ["remove the newsletters from my inbox", "archive [newsletters]"],
    ["set the newsletters aside", "archive [newsletters]"],
    ["put away the receipts", "archive [receipts]"],
    ["I'm done with the notifications", "archive [notifications]"],
    ["mark everything as read", "read [all]"],
    ["mark all as read", "read [all]"],
    ["mark as read everything from Lena", "read [from:lena]"],
    ["mark unread newsletters as read", "read [newsletters unread]"],
    ["mark Lena's mail unread", "unread [from:lena]"],
    ["star the mail from Lena", "star [from:lena]"],
    ["unstar everything from Lena", "unstar [from:lena]"],
    ["delete the promotions", "trash [promotions]"],
    ["throw away the newsletters", "trash [newsletters]"],
    ["throw the newsletters out", "trash [newsletters]"],
    ["move the promotions to the trash", "trash [promotions]"],
    ["permanently delete the promotions", "trash [promotions]"],
    ["mark everything from Bob as spam", "spam [from:Bob×0]"],
    ["report the mail from Bob as junk", "spam [from:Bob×0]"],
    ["snooze Lena until Monday", "snooze [from:lena] 2026-12-28 08:00"],
    ["put Lena off until Monday", "snooze [from:lena] 2026-12-28 08:00"],
    ["snooze the receipts for 2 days", "snooze [receipts] 2026-12-24 10:00"],
    ["snooze Lena tomorrow morning", "snooze [from:lena] 2026-12-23 08:00"],
    ["snooze Lena until yesterday", "snooze [from:lena] ?"],
    ["snooze Lena", "snooze [from:lena] ?"],
    ["snooze Sofia until Monday", "snooze [from:Sofia×2] 2026-12-28 08:00"],
    ["postpone Lena's mail to Friday", "snooze [from:lena] 2026-12-25 08:00"],
    ["label the receipts as Taxes", "label [receipts] Taxes"],
    ["label receipts Taxes", "label [receipts] Taxes"],
    ["label Lena's mail House move", "label [from:lena] House move"],
    ["put the receipts in Taxes", "label [receipts] Taxes"],
    ["add the label House move to everything from Mara", "label [from:mara] House move"],
    ["tag the receipts with Travel", "label [receipts] Travel?"],
    ["remind me about Lena on Monday", "remind [from:lena] 2026-12-28 08:00 note:Lena"],
    ["remind me on Monday to reply to Lena", "remind [from:lena] 2026-12-28 08:00 note:reply to Lena"],
    ["on Monday remind me to reply to Lena", "remind [from:lena] 2026-12-28 08:00 note:reply to Lena"],
    ["archive those", "archive [those]"],
    ["archive all of them", "archive [those]"],
  ])("%s", (line, want) => expect(read(line)).toBe(want));

  it.each([
    ["archive", "archive [this]"],
    ["archive this", "archive [this]"],
    ["done", "archive [this]"],
    ["mark as done", "archive [this]"],
    ["delete", "trash [this]"],
    ["delete this email", "trash [this]"],
    ["this is spam", "spam [this]"],
    ["mark as spam", "spam [this]"],
    ["mark as unread", "unread [this]"],
    ["mark it read", "read [this]"],
    ["star it", "star [this]"],
    ["label this Taxes", "label [this] Taxes"],
    ["label this as Travel", "label [this] Travel?"],
    ["snooze until tomorrow", "snooze [this] 2026-12-23 08:00"],
    ["snooze this until the 5th", "snooze [this] 2027-01-05 08:00"],
    ["put this off until Friday", "snooze [this] 2026-12-25 08:00"],
    ["later", "snooze [this] ?"],
    ["not now", "snooze [this] ?"],
    ["remind me tomorrow", "remind [this] 2026-12-23 08:00"],
    ["remind me about this in 2 hours", "remind [this] 2026-12-22 12:00"],
    ["remind me if he doesn't answer by Thursday", "remind [this] 2026-12-24 08:00"],
    ["remind me to pay the rent on Friday", "remind [this] 2026-12-25 08:00 note:pay the rent"],
    ["set this aside", "archive [this]"],
    ["archive the newsletters", "archive [newsletters]"],
  ])("with a conversation open: %s", (line, want) => expect(read(line, OPEN)).toBe(want));
});

describe("destructive verbs need explicit words", () => {
  const LINES = [
    "don't delete this",
    "do not archive the newsletters",
    "never mark this as spam",
    "this is not spam",
    "mark as not spam",
    "remove the newsletters",
    "get rid of this",
    "get rid of everything",
    "I'm done with Lena",
    "clear everything",
    "hide the newsletters",
    "unsubscribe from the newsletters",
    "block Lena",
    "drop this",
    "kill it",
    "I hate newsletters",
    "Lena sent spam",
    "what did I delete yesterday?",
    "find the mail I trashed",
    "forward this to Lena",
    "the delete button is broken",
    "bye",
  ];
  it.each(LINES)("%s", (line) => {
    for (const extra of [{}, OPEN, { letter: true }]) {
      const i = parseCommand(line, command(extra));
      if (i.kind === "act") expect(["trash", "spam"]).not.toContain(i.verb);
    }
  });
  it.each(["don't archive the newsletters", "do not delete this", "never snooze this"])(
    "%s does nothing",
    (line) => {
      expect(read(line)).toBe(`find?: ${line}`);
      expect(read(line, OPEN)).toBe(`find?: ${line}`);
    },
  );
});

describe("two things in one sentence", () => {
  it.each([
    ["Tell Tomas yes and archive the contract", 'archive ["contract"] | Tell Tomas yes'],
    ["tell Tomas yes and archive it", "archive [from:tomas newest:1] | tell Tomas yes"],
    ["tell Tomas yes, then archive the newsletters", "archive [newsletters] | tell Tomas yes"],
    ["archive the newsletters and tell Tomas yes", "archive [newsletters] | tell Tomas yes"],
    ["delete the newsletters and block Ravi", "trash [newsletters] | block Ravi"],
    // One thing, asked of Tomas or said to him.
    ["tell Tomas to sign and archive the contract", "reply tomas: ask them to sign and archive the contract"],
    ["tell Tomas that I signed and archived the contract", "reply tomas: I signed and archived the contract"],
    [
      "tell Tomas you can sign and archive the contract",
      "reply tomas: you can sign and archive the contract",
    ],
    ["tell Tomas we should block Friday", "reply tomas: we should block Friday"],
    ["tell Tomas yes and thank Aiko", "reply tomas: yes and thank Aiko"],
  ])("%s", (line, want) => expect(read(line)).toBe(want));
  it("takes the name along when the conversation goes away", () => {
    expect(read("archive this and reply yes", OPEN)).toBe("archive [this] | tell Ravi Menon yes");
    expect(read("say yes and archive this", OPEN)).toBe("archive [this] | tell Ravi Menon yes");
    expect(read("archive this and reply to Lena", OPEN)).toBe("archive [this] | reply to Lena");
  });
  it("two answers, one after the other, where the interface can", () => {
    expect(read("tell Tomas yes and tell Lena no", { can: new Set(["then"] as const) })).toBe(
      "reply tomas: yes | tell Lena no",
    );
    expect(read("tell Tomas yes and tell Lena no")).toBe("reply tomas: yes and tell Lena no");
  });
});

describe("several people", () => {
  it.each([
    ["tell Tomas and Aiko that dinner is at eight", "reply tomas+aiko: dinner is at eight"],
    ["tell Tomas, Aiko and Lena yes", "reply tomas+aiko+lena: yes"],
    ["ask Tomas and Aiko whether Friday works", "reply tomas+aiko: ask them whether Friday works"],
    ["tell Tomas and Bob yes", "reply tomas+Bob×0: yes"],
    ["email Tomas and Aiko about dinner", "compose tomas+aiko: about dinner <Dinner>"],
  ])("%s", (line, want) => expect(read(line)).toBe(want));
});

describe("senders and passing on", () => {
  it.each([
    ["block Ravi", "block [from:ravi]"],
    ["block this sender", "block [this]"],
    ["block him", "block [this]"],
    ["unsubscribe", "unsubscribe [this]"],
    ["unsubscribe from Digitec", 'unsubscribe ["Digitec"]'],
    ["unsubscribe from all newsletters", "unsubscribe [newsletters]"],
    ["mute this thread", "mute [this]"],
    ["unblock Ravi", "go settings"],
    ["forward this to Lena", "forward [this] lena: "],
    ["forward the contract to Lena", 'forward ["contract"] lena: '],
    ["forward Ravi's last email to Lena and Tomas", "forward [from:ravi] lena+tomas: "],
    ["forward it to Lena and say please have a look", "forward [this] lena: please have a look"],
    ["forward the lease to bob@x.example saying here it is", 'forward ["lease"] bob: here it is'],
    ["move forward with the plan", "find?: move forward with the plan"],
  ])("%s", (line, want) => expect(read(line)).toBe(want));
  it("leave words for the open letter alone", () => {
    expect(read("block Friday for the dentist", OPEN)).toBe("revise: block Friday for the dentist");
    expect(read("tell Lena I want to unsubscribe", OPEN)).toBe("reply lena: I want to unsubscribe");
  });
});

describe("finding", () => {
  it.each([
    ["find the lease Mara sent", "find: the lease Mara sent"],
    ["search for invoices from November", "find: invoices from November"],
    ["show me unread mail from Lena", "find: unread mail from Lena"],
    ["where is the boarding pass", "find: where is the boarding pass"],
    ["what did Mara say about the lease?", "find: what did Mara say about the lease?"],
    ["did Lena reply?", "find: did Lena reply?"],
    ["from:lena has:attachment", "find?: from:lena has:attachment"],
    ["boarding pass", "find?: boarding pass"],
    ["", "find?: "],
  ])("%s", (line, want) => expect(read(line)).toBe(want));
  it("also with a conversation open", () => {
    expect(read("find the lease Mara sent", OPEN)).toBe("find: the lease Mara sent");
    expect(read("where is the lease", OPEN)).toBe("find: where is the lease");
    expect(read("when does the train leave?", OPEN)).toBe("find: when does the train leave?");
    expect(read("forward this to Lena", OPEN)).toBe("forward [this] lena: ");
  });
});

describe("places and the rest", () => {
  it.each([
    ["settings", "go settings"],
    ["open settings", "go settings"],
    ["go to sent", "go sent"],
    ["show my drafts", "go drafts"],
    ["all mail", "go all"],
    ["index", "go all"],
    ["go to the archive", "go all"],
    ["take me to the inbox", "go inbox"],
    ["trash", "go trash"],
    ["open the bin", "go trash"],
    ["spam", "go spam"],
    ["today", "go home"],
    ["snoozed", "go snoozed"],
    ["open Taxes", "go Taxes"],
    ["show me the House move label", "go House move"],
    ["keyboard shortcuts", "go help"],
    ["undo", "undo"],
    ["Undo that.", "undo"],
    ["send it", "send"],
    ["Send.", "send"],
  ])("%s", (line, want) => {
    expect(read(line)).toBe(want);
    expect(read(line, OPEN)).toBe(want);
  });
});

it("survives any line", () => {
  const words =
    "tell Ravi Sofia archive delete the newsletters until Monday except from older than a week ' \" , : ? cc 5 \u{1f600}".split(
      " ",
    );
  let seed = 7;
  const next = (n: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % n;
  };
  for (let i = 0; i < 4000; i++) {
    const line = Array.from({ length: next(9) }, () => words[next(words.length)]).join(" ");
    for (const extra of [{}, OPEN]) {
      const intent = parseCommand(line, command(extra));
      if (intent.kind === "act" && intent.verb === "trash") expect(line).toMatch(/delete/);
    }
  }
  expect(NOW).toBeGreaterThan(0);
  expect(PEOPLE).toContain(P.ravi);
});
