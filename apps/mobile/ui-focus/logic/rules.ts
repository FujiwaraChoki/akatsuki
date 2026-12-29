// Rules for new mail in the server's language (`vRuleCond`, `ThreadAction`), and the words a person reads them in.
// The same model as apps/web/src/settings/ruleModel.ts: what one app saves the other can read and change.
import type { api } from "@akatsuki/convex";
import { actionsFor, type ThreadAction } from "@akatsuki/mail-model";

export type RuleView = (typeof api.rules.list)["_returnType"][number];
export type Rule = RuleView["rule"];
export type Cond = Rule["conds"][number];
export type CondKind = Cond["f"];
type Triage = Extract<Cond, { f: "triage" }>["category"];

export const MAX_CONDS = 20;
export const MAX_ACTS = 5;

type ActionAccount = Parameters<typeof actionsFor>[0];
type ActionLabel = NonNullable<Parameters<typeof actionsFor>[1]>[number];

export interface RuleLabel extends Pick<ActionLabel, "exclusive" | "role"> {
  _id: string;
  accountId: string;
  labelKey: string;
  name: string;
  kind?: string;
  hidden?: boolean;
  pendingDelete?: boolean;
}
export interface RuleAccount extends ActionAccount {
  _id: string;
  email: string;
}

/** What a rule can look at. `typed`: it is answered by writing something. */
export const CONDS: readonly { f: CondKind; label: string; typed?: string }[] = [
  { f: "from_email", label: "Comes from", typed: "mara@example.com" },
  { f: "from_domain", label: "Comes from anyone at", typed: "example.com" },
  { f: "to_email", label: "Is sent to", typed: "team@example.com" },
  { f: "subject_contains", label: "Subject says", typed: "invoice" },
  { f: "list_id", label: "Mailing list", typed: "news.example.com" },
  { f: "is_bulk", label: "Newsletter or automatic mail" },
  { f: "triage", label: "Kind of mail" },
  { f: "needs_reply", label: "Needs an answer" },
  { f: "vip", label: "From someone important" },
  { f: "label", label: "Has the label" },
];
export const condLabel = (f: CondKind): string =>
  CONDS.find((c) => c.f === f)?.label ?? (f === "account" ? "Arrives at" : f);

export const KINDS: readonly { id: Triage; label: string }[] = [
  { id: "important", label: "Important" },
  { id: "personal", label: "Personal" },
  { id: "updates", label: "Updates" },
  { id: "newsletters", label: "Newsletters" },
  { id: "promotions", label: "Offers" },
  { id: "receipts", label: "Receipts" },
  { id: "calendar", label: "Invitations" },
  { id: "notifications", label: "Notifications" },
  { id: "other", label: "Everything else" },
];

/** What was typed for a condition; null when it is not answered by typing. */
export function typedOf(c: Cond): string | null {
  if (c.f === "subject_contains") return c.text;
  if (c.f === "from_email" || c.f === "from_domain" || c.f === "to_email" || c.f === "list_id") return c.eq;
  return null;
}

export function withTyped(c: Cond, text: string): Cond {
  if (c.f === "subject_contains") return { ...c, text };
  if (c.f === "from_email" || c.f === "from_domain" || c.f === "to_email" || c.f === "list_id")
    return { ...c, eq: text };
  return c;
}

/** A condition of another kind; what was typed stays. */
export function condOf(f: CondKind, labels: readonly RuleLabel[], before?: Cond): Cond {
  const text = (before && typedOf(before)) ?? "";
  switch (f) {
    case "subject_contains":
      return { f, text };
    case "from_email":
    case "from_domain":
    case "to_email":
    case "list_id":
      return { f, eq: text };
    case "label":
      return { f, key: labels.find((l) => l.labelKey.startsWith("l:"))?.labelKey ?? "sys:starred" };
    case "triage":
      return { f, category: "newsletters" };
    case "account":
      return before?.f === "account" ? before : { f: "is_bulk", eq: true };
    default:
      return { f, eq: true };
  }
}

/** As the server compares it: addresses and domains small, no signs around them. */
export function tidy(rule: Rule): Rule {
  return {
    match: rule.match,
    conds: rule.conds.map((c) => {
      if (c.f === "from_email" || c.f === "to_email") return { ...c, eq: c.eq.trim().toLowerCase() };
      if (c.f === "from_domain") return { ...c, eq: c.eq.trim().toLowerCase().replace(/^@/, "") };
      if (c.f === "list_id") return { ...c, eq: c.eq.trim().replace(/^<|>$/g, "") };
      if (c.f === "subject_contains") return { ...c, text: c.text.trim() };
      return c;
    }),
  };
}

/** Why it cannot be saved, or null. A rule without a condition would act on every message, so it is refused. */
export function ruleProblem(rule: Rule, acts: readonly Act[]): string | null {
  if (rule.conds.length === 0) return "Say which mail it is for.";
  for (const c of rule.conds) {
    const text = typedOf(c);
    if (text === null) continue;
    if (!text.trim()) return `Fill in "${condLabel(c.f)}", or take it out.`;
    if ((c.f === "from_email" || c.f === "to_email") && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text.trim()))
      return `${text.trim()} is not a complete address.`;
    if (c.f === "from_domain" && !/^@?[^\s@]+\.[^\s@]+$/.test(text.trim()))
      return `${text.trim()} is not a domain, like example.com.`;
  }
  if (acts.length === 0) return "Say what happens to it.";
  return null;
}

// ───────────── what happens ─────────────

export type Act =
  | { type: "archive" | "read" | "star" | "important" | "trash" | "spam" }
  | { type: "label"; labelId: string }
  | { type: "move"; to: string }
  /** Made elsewhere in a way this app has no words for; it is kept as it is. */
  | { type: "other"; action: ThreadAction };

export const ACTS: readonly { type: Exclude<Act["type"], "other">; label: string }[] = [
  { type: "archive", label: "Archive it" },
  { type: "read", label: "Mark it as read" },
  { type: "star", label: "Star it" },
  { type: "important", label: "Mark it as important" },
  { type: "label", label: "Give it a label" },
  { type: "move", label: "Move it to a folder" },
  { type: "trash", label: "Move it to Trash" },
  { type: "spam", label: "Report it as spam" },
];

/** The server's action for one mailbox. Throws when that mailbox cannot do it. */
export function toAction(a: Act, account: RuleAccount, labels: readonly RuleLabel[]): ThreadAction {
  const h = actionsFor(
    account,
    labels.filter((l) => l.accountId === account._id),
  );
  switch (a.type) {
    case "archive":
      return h.archive();
    case "read":
      return h.markRead();
    case "star":
      return h.star();
    case "important":
      return { kind: "modify", add: ["sys:important"], remove: [] };
    case "trash":
      return h.trash();
    case "spam":
      return h.spam();
    case "label":
      return h.addLabel(a.labelId);
    case "move":
      return h.moveTo(a.to);
    case "other":
      return a.action;
  }
}

const same = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x) => b.includes(x));

/** The reverse of `toAction`. */
export function fromAction(t: ThreadAction, labels: readonly RuleLabel[]): Act {
  if (t.kind === "trash") return { type: "trash" };
  if (t.kind === "move") {
    if (t.to === "sys:trash") return { type: "trash" };
    if (t.to === "sys:spam") return { type: "spam" };
    if (labels.find((l) => l.labelKey === t.to)?.role === "archive") return { type: "archive" };
    return { type: "move", to: t.to };
  }
  if (t.kind === "modify") {
    if (same(t.add, []) && same(t.remove, ["sys:inbox"])) return { type: "archive" };
    if (same(t.add, []) && same(t.remove, ["sys:unread"])) return { type: "read" };
    if (same(t.add, ["sys:starred"]) && same(t.remove, [])) return { type: "star" };
    if (same(t.add, ["sys:important"]) && same(t.remove, [])) return { type: "important" };
    if (same(t.add, ["sys:spam"]) && same(t.remove, ["sys:inbox"])) return { type: "spam" };
    if (t.add.length === 1 && t.add[0]!.startsWith("l:") && t.remove.length === 0)
      return { type: "label", labelId: t.add[0]!.slice(2) };
  }
  return { type: "other", action: t };
}

// ───────────── the words ─────────────

const labelName = (labels: readonly RuleLabel[], key: string) =>
  labels.find((l) => l.labelKey === key)?.name ??
  { "sys:starred": "Starred", "sys:important": "Important", "sys:unread": "Unread" }[key] ??
  "a label";

function condWords(c: Cond, labels: readonly RuleLabel[]): string {
  const no = "eq" in c && c.eq === false ? "not " : "";
  switch (c.f) {
    case "from_email":
      return `from ${c.eq}`;
    case "from_domain":
      return `from anyone at ${c.eq}`;
    case "to_email":
      return `to ${c.eq}`;
    case "subject_contains":
      return `with “${c.text}” in the subject`;
    case "list_id":
      return `from the list ${c.eq}`;
    case "label":
      return `labelled ${labelName(labels, c.key)}`;
    case "triage":
      return `sorted as ${(KINDS.find((k) => k.id === c.category)?.label ?? c.category).toLowerCase()}`;
    case "needs_reply":
      return no ? "that needs no answer" : "that needs an answer";
    case "is_bulk":
      return no ? "written to you alone" : "sent to many people at once";
    case "vip":
      return no ? "from someone not marked important" : "from someone important";
    case "account":
      return "to one mailbox";
  }
}

export function actWords(a: Act, labels: readonly RuleLabel[]): string {
  if (a.type === "label") return `label it ${labels.find((l) => l._id === a.labelId)?.name ?? ""}`.trim();
  if (a.type === "move") return `move it to ${labels.find((l) => l.labelKey === a.to)?.name ?? "a folder"}`;
  if (a.type === "other") return "do something set up elsewhere";
  const text = ACTS.find((x) => x.type === a.type)!.label;
  return text.charAt(0).toLowerCase() + text.slice(1);
}

const listed = (all: readonly string[], word: string) =>
  all.length < 2 ? (all[0] ?? "") : `${all.slice(0, -1).join(", ")} ${word} ${all.at(-1)}`;

/** "Mail from anyone at ledgerly.example.com: archive it and mark it as read." */
export function ruleSentence(r: Pick<RuleView, "rule" | "actions">, labels: readonly RuleLabel[]): string {
  const when = listed(
    r.rule.conds.map((c) => condWords(c, labels)),
    r.rule.match === "all" ? "and" : "or",
  );
  const then = listed(
    r.actions.map((a) => actWords(fromAction(a, labels), labels)),
    "and",
  );
  return `Mail ${when}: ${then}.`;
}

/** What a rule is called when nobody named it. */
export function ruleName(rule: Rule, acts: readonly Act[], labels: readonly RuleLabel[]): string {
  const first = rule.conds[0];
  const text = first ? `Mail ${condWords(first, labels)}` : "Rule";
  return (acts[0] ? `${text}: ${actWords(acts[0], labels)}` : text).slice(0, 60);
}

// ───────────── blocked senders ─────────────

/** Blocking is a rule of this name in every app. The second form is what earlier builds of this one wrote. */
const BLOCKED = "Blocked: ";
export const blockName = (sender: string): string => `${BLOCKED}${sender.toLowerCase()}`.slice(0, 80);

/** Whom a rule blocks, or null when it is an ordinary rule. */
export function blockedBy(r: Pick<RuleView, "name" | "rule" | "actions">): string | null {
  if (r.name.startsWith(BLOCKED)) return r.name.slice(BLOCKED.length);
  const c = r.rule.conds[0];
  return r.name.startsWith("Block ") &&
    r.rule.conds.length === 1 &&
    c?.f === "from_email" &&
    r.actions.length === 1 &&
    r.actions[0]!.kind === "trash"
    ? c.eq
    : null;
}
