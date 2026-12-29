// Rules as sentences: "When Boardwalk writes, mark it as read and label it Work." The language of conditions is the
// server's (mail-model `Rule`); actions are built with `actionsFor`, so that a mailbox with folders gets moves. Pure.
import { actionsFor, type Rule, SYS, type ThreadAction } from "@akatsuki/mail-model";

export type Cond = Rule["conds"][number];
export type CondField = Cond["f"];
export type Act =
  | { type: "archive" | "read" | "star" | "important" | "trash" | "spam" }
  | { type: "label"; labelId: string }
  | { type: "move"; folderKey: string }
  | { type: "custom"; action: ThreadAction };

export interface RuleLabel {
  _id: string;
  accountId: string;
  name: string;
  labelKey: string;
  exclusive: boolean;
  role?: string | undefined;
}
export interface RuleAccount {
  _id: string;
  provider: Parameters<typeof actionsFor>[0]["provider"];
  caps: Parameters<typeof actionsFor>[0]["caps"];
}

/** Rules made by "Block": their name says whom. */
export const BLOCKED = "Blocked: ";
export const MAX_CONDS = 20;
export const MAX_ACTS = 5;

export const CATEGORIES = [
  "important",
  "personal",
  "updates",
  "newsletters",
  "promotions",
  "receipts",
  "calendar",
  "notifications",
  "other",
] as const;
const CATEGORY_WORDS: Record<(typeof CATEGORIES)[number], string> = {
  important: "important mail",
  personal: "personal mail",
  updates: "an update",
  newsletters: "a newsletter",
  promotions: "an advertisement",
  receipts: "a receipt",
  calendar: "an invitation",
  notifications: "a notification",
  other: "something else",
};
export const categoryWords = (c: (typeof CATEGORIES)[number]): string => CATEGORY_WORDS[c];

export const FIELDS: readonly { f: CondField; title: string; ask?: string; example?: string }[] = [
  { f: "from_email", title: "Somebody writes", ask: "Their address", example: "mara@example.com" },
  { f: "from_domain", title: "A company writes", ask: "Its domain", example: "example.com" },
  { f: "to_email", title: "It is addressed to", ask: "The address", example: "team@example.com" },
  { f: "subject_contains", title: "The subject has words", ask: "The words", example: "invoice" },
  { f: "list_id", title: "It comes from a mailing list", ask: "The list", example: "news.example.com" },
  { f: "triage", title: "It is a kind of mail" },
  { f: "is_bulk", title: "It is sent to many people" },
  { f: "needs_reply", title: "It needs an answer" },
  { f: "label", title: "It has a label" },
  { f: "vip", title: "It is from somebody important to you" },
];

export function condText(c: Cond): string | null {
  switch (c.f) {
    case "subject_contains":
      return c.text;
    case "from_email":
    case "from_domain":
    case "to_email":
    case "list_id":
      return c.eq;
    default:
      return null;
  }
}

/** A condition on words, trimmed the way the server compares them. */
export function textCond(f: CondField, text: string): Cond | null {
  const t = text.trim();
  if (!t) return null;
  switch (f) {
    case "from_email":
    case "to_email":
      return { f, eq: t.toLowerCase() };
    case "from_domain":
      return { f, eq: t.toLowerCase().replace(/^.*@/, "") };
    case "list_id":
      return { f, eq: t.replace(/^<|>$/g, "") };
    case "subject_contains":
      return { f, text: t };
    default:
      return null;
  }
}

/** Why the words will not do. */
export function textProblem(f: CondField, text: string): string | null {
  const c = textCond(f, text);
  const t = c && condText(c);
  if (!t) return null;
  if ((f === "from_email" || f === "to_email") && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t))
    return "Write the whole address.";
  if (f === "from_domain" && !/^[^\s@]+\.[^\s@]+$/.test(t)) return "Write the domain, such as example.com.";
  if (t.length > (f === "subject_contains" ? 200 : 320)) return "That is too long.";
  return null;
}

interface Words {
  labels: readonly RuleLabel[];
  accounts: readonly { _id: string; email: string }[];
  nameOf: (email: string) => string;
}

export function sayCond(c: Cond, w: Words): string {
  switch (c.f) {
    case "from_email":
      return `${w.nameOf(c.eq)} writes`;
    case "from_domain":
      return `anyone at ${c.eq} writes`;
    case "to_email":
      return `it is addressed to ${c.eq}`;
    case "subject_contains":
      return `the subject has “${c.text}”`;
    case "list_id":
      return `it comes from the list ${c.eq}`;
    case "label": {
      const own: Record<string, string> = {
        [SYS.starred]: "it has a star",
        [SYS.important]: "it is marked important",
        [SYS.unread]: "it is unread",
      };
      return (
        own[c.key] ??
        `it has the label ${w.labels.find((l) => l.labelKey === c.key)?.name ?? "that was deleted"}`
      );
    }
    case "triage":
      return `it is ${CATEGORY_WORDS[c.category as keyof typeof CATEGORY_WORDS] ?? c.category}`;
    case "needs_reply":
      return c.eq ? "it needs an answer" : "it needs no answer";
    case "is_bulk":
      return c.eq ? "it is sent to many people" : "it is sent to you alone";
    case "vip":
      return c.eq ? "it is from somebody important to you" : "it is from nobody important to you";
    case "account":
      return `it arrives at ${w.accounts.find((a) => a._id === c.accountId)?.email ?? "a mailbox that is gone"}`;
  }
}

export const ACTS: readonly { type: Exclude<Act["type"], "custom">; title: string }[] = [
  { type: "archive", title: "Archive it" },
  { type: "read", title: "Mark it as read" },
  { type: "star", title: "Give it a star" },
  { type: "important", title: "Mark it as important" },
  { type: "label", title: "Label it" },
  { type: "move", title: "Move it to a folder" },
  { type: "trash", title: "Move it to the trash" },
  { type: "spam", title: "Treat it as spam" },
];

export function sayAct(a: Act, labels: readonly RuleLabel[]): string {
  switch (a.type) {
    case "archive":
      return "archive it";
    case "read":
      return "mark it as read";
    case "star":
      return "give it a star";
    case "important":
      return "mark it as important";
    case "trash":
      return "move it to the trash";
    case "spam":
      return "treat it as spam";
    case "label":
      return `label it ${labels.find((l) => l._id === a.labelId)?.name ?? "with a label that was deleted"}`;
    case "move":
      return a.folderKey === SYS.inbox
        ? "move it to the inbox"
        : `move it to ${labels.find((l) => l.labelKey === a.folderKey)?.name ?? "a folder that was deleted"}`;
    case "custom":
      return "do what was set up elsewhere";
  }
}

const join = (parts: readonly string[], word: string): string =>
  parts.length < 2 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} ${word} ${parts[parts.length - 1]}`;

export function sayRule(rule: Rule, acts: readonly Act[], w: Words): string {
  const when = join(
    rule.conds.map((c) => sayCond(c, w)),
    rule.match === "all" ? "and" : "or",
  );
  return `When ${when}, ${join(
    acts.map((a) => sayAct(a, w.labels)),
    "and",
  )}.`;
}

/** The server wants a name of at most 80 characters; the sentence is the name. */
export function ruleName(sentence: string): string {
  const s = sentence.replace(/^When /, "").replace(/\.$/, "");
  const cut = s.length > 80 ? `${s.slice(0, 77).trimEnd()}...` : s;
  return cut.charAt(0).toUpperCase() + cut.slice(1);
}

export function toThreadAction(a: Act, account: RuleAccount, labels: readonly RuleLabel[]): ThreadAction {
  const h = actionsFor(
    { provider: account.provider, caps: account.caps },
    labels
      .filter((l) => l.accountId === account._id)
      .map((l) => ({
        _id: l._id,
        exclusive: l.exclusive,
        ...(l.role ? { role: l.role as "archive" } : {}),
      })),
  );
  switch (a.type) {
    case "archive":
      return h.archive();
    case "read":
      return h.markRead();
    case "star":
      return h.star();
    case "important":
      return { kind: "modify", add: [SYS.important], remove: [] };
    case "trash":
      return h.trash();
    case "spam":
      return h.spam();
    case "label":
      return h.addLabel(a.labelId);
    case "move":
      return h.moveTo(a.folderKey);
    case "custom":
      return a.action;
  }
}

const same = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x) => b.includes(x));

/** What `toThreadAction` built is recognised; anything else is kept as it is. */
export function fromThreadAction(t: ThreadAction, labels: readonly RuleLabel[]): Act {
  if (t.kind === "trash") return { type: "trash" };
  if (t.kind === "move") {
    if (t.to === SYS.trash) return { type: "trash" };
    if (t.to === SYS.spam) return { type: "spam" };
    if (labels.find((l) => l.labelKey === t.to)?.role === "archive") return { type: "archive" };
    return { type: "move", folderKey: t.to };
  }
  if (t.kind === "modify") {
    if (same(t.add, []) && same(t.remove, [SYS.inbox])) return { type: "archive" };
    if (same(t.add, []) && same(t.remove, [SYS.unread])) return { type: "read" };
    if (same(t.add, [SYS.starred]) && same(t.remove, [])) return { type: "star" };
    if (same(t.add, [SYS.important]) && same(t.remove, [])) return { type: "important" };
    if (same(t.add, [SYS.spam]) && same(t.remove, [SYS.inbox])) return { type: "spam" };
    const one = t.add.length === 1 && t.remove.length === 0 ? t.add[0] : undefined;
    if (one?.startsWith("l:")) return { type: "label", labelId: one.slice(2) };
  }
  return { type: "custom", action: t };
}
