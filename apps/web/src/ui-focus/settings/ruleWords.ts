// A rule as a sentence: "When the sender is at ledgerly.example.com, and the subject says “invoice”: archive it."
import type { LabelView, MailAccountView, Rule } from "../../backend/types.ts";
import { type CondField, condText, type RuleCond, type UiAction } from "../../settings/ruleModel.ts";
import { accountName } from "../list/places.ts";

export interface RuleContext {
  labels: readonly LabelView[];
  accounts: readonly MailAccountView[];
}

export const FIELDS: readonly { id: CondField; label: string; example?: string }[] = [
  { id: "from_email", label: "The sender is", example: "name@example.com" },
  { id: "from_domain", label: "The sender is at", example: "example.com" },
  { id: "to_email", label: "It was sent to", example: "team@example.com" },
  { id: "subject_contains", label: "The subject says", example: "invoice" },
  { id: "list_id", label: "The mailing list is", example: "news.example.com" },
  { id: "label", label: "It has the label" },
  { id: "triage", label: "Akatsuki takes it for" },
  { id: "needs_reply", label: "It waits for an answer" },
  { id: "is_bulk", label: "It is a mass mailing" },
  { id: "vip", label: "The sender is important" },
  { id: "account", label: "It arrived at" },
];

export const KINDS: Record<string, string> = {
  important: "something important",
  personal: "personal mail",
  updates: "an update",
  newsletters: "a newsletter",
  promotions: "advertising",
  receipts: "a receipt",
  calendar: "an invitation",
  notifications: "a notification",
  other: "something else",
};

export const SYSTEM_LABELS = [
  { key: "sys:starred", name: "Starred" },
  { key: "sys:important", name: "Important" },
  { key: "sys:unread", name: "Unread" },
];

const lower = (s: string) => s.replace(/^(The|It)\b/, (w) => w.toLowerCase());

function condWords(c: RuleCond, ctx: RuleContext): string {
  const says = lower(FIELDS.find((f) => f.id === c.f)!.label);
  const text = condText(c);
  if (text !== null) return `${says} ${c.f === "subject_contains" ? `“${text}”` : text}`;
  if (c.f === "label")
    return `${says} ${[...SYSTEM_LABELS, ...ctx.labels.map((l) => ({ key: l.labelKey, name: l.name }))].find((l) => l.key === c.key)?.name ?? "that is gone"}`;
  if (c.f === "triage") return `${says} ${KINDS[c.category] ?? c.category}`;
  if (c.f === "account") {
    const a = ctx.accounts.find((x) => x._id === c.accountId);
    return `${says} ${a ? accountName(a) : "a mailbox that is gone"}`;
  }
  if ("eq" in c && c.eq === false)
    return {
      needs_reply: "it waits for nobody",
      is_bulk: "it is not a mass mailing",
      vip: "the sender is not important",
    }[c.f as "needs_reply"];
  return says;
}

export function actionWords(a: UiAction, labels: readonly LabelView[]): string {
  switch (a.type) {
    case "archive":
      return "archive it";
    case "read":
      return "mark it as read";
    case "star":
      return "star it";
    case "important":
      return "mark it as important";
    case "trash":
      return "move it to Trash";
    case "spam":
      return "report it as spam";
    case "label":
      return `label it ${labels.find((l) => l._id === a.labelId)?.name ?? "with a label that is gone"}`;
    case "move":
      return `move it to ${labels.find((l) => l.labelKey === a.folderKey)?.name ?? "a folder that is gone"}`;
    case "custom":
      return "do something that was set up elsewhere";
  }
}

const joined = (parts: readonly string[], word: string) =>
  parts.length < 2 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} ${word} ${parts.at(-1)}`;

export function ruleWords(rule: Rule, actions: readonly UiAction[], ctx: RuleContext): string {
  const when = joined(
    rule.conds.map((c) => condWords(c, ctx)),
    rule.match === "all" ? "and" : "or",
  );
  const then = joined(
    actions.map((a) => actionWords(a, ctx.labels)),
    "and",
  );
  return `When ${when}, ${then}.`;
}
