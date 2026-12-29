// What a search understood, in words a person can press: "From Ines", "With a file", "Since 1 December". Underneath is
// the one grammar every client speaks (packages/mail-model), and each term is a node of it.
import {
  normalizeQuery,
  parseDay,
  parseQuery,
  type QueryAst,
  type StringField,
  startOfDayMs,
} from "@akatsuki/mail-model";
import { dayAndMonth, MONTH_NAMES, zonedParts } from "@akatsuki/pilot";

export interface Understood {
  terms: QueryAst[];
  /** What the grammar could not read, said once under the line. */
  problems: string[];
}

export function understand(q: string, now: number, tz: string): Understood {
  if (!q.trim()) return { terms: [], problems: [] };
  const { ast, errors } = parseQuery(q, { nowAt: now, timezone: tz });
  return {
    terms: !ast ? [] : "and" in ast ? ast.and : [ast],
    problems: (errors ?? []).map(String),
  };
}

export const queryOf = (terms: readonly QueryAst[], tz: string): string =>
  terms.length === 0 ? "" : normalizeQuery({ and: [...terms] }, tz);

/** Someone who writes the grammar gets the grammar; so does a single word or two, which no sentence can improve. */
export function isPlainQuery(line: string): boolean {
  const s = line.trim();
  return (
    /(^|\s)-?(from|to|cc|subject|label|in|is|has|list|filename|account|category|before|after|older_than|newer_than):\S/i.test(
      s,
    ) ||
    /^".*"$/.test(s) ||
    s.split(/\s+/).length <= 2
  );
}

const FILLER = new Set(
  (
    "a about all an and any are at by can could did do does every find for from had has have he her his i in is it look " +
    "me mail mails message messages my of on or our search send sent she show that the their them they this to was we " +
    "were what when where which who with wrote you your"
  ).split(" "),
);

/** What to look for when nobody reads the sentence: its words, without the ones that are in every message. */
export function itsWords(sentence: string): string {
  const words = sentence.match(/"[^"]*"|[^\s"]+/g) ?? [];
  const kept = words
    .map((w) => (w.startsWith('"') ? w : w.replace(/^[.,;:!?()]+|[.,;:!?()]+$/g, "").replaceAll(":", " ")))
    .filter((w) => w && !FILLER.has(w.toLowerCase()));
  return kept.join(" ") || sentence;
}

const IN: Record<string, string> = {
  inbox: "In the inbox",
  sent: "Sent by you",
  drafts: "In drafts",
  trash: "In Trash",
  spam: "In Spam",
  archive: "In the archive",
  snoozed: "Put off",
  anywhere: "Spam and Trash too",
};
const IS: Record<string, string> = {
  unread: "Unread",
  read: "Already read",
  starred: "Starred",
  important: "Important",
  snoozed: "Put off",
  needs_reply: "Waiting for your answer",
};
const CATEGORY: Record<string, string> = {
  important: "Important",
  personal: "Personal",
  updates: "Updates",
  newsletters: "Newsletters",
  promotions: "Offers",
  receipts: "Receipts",
  calendar: "Invitations",
  notifications: "Notifications",
  other: "Everything else",
};
const BEFORE: Partial<Record<StringField, string>> = {
  from: "From",
  to: "To",
  cc: "Copy to",
  subject: "Subject says",
  label: "Labelled",
  list: "On the list",
  filename: "File named",
  account: "In",
};

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const low = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** "7" is "the last week"; odd numbers stay numbers. */
function span(days: number): string {
  if (days === 1) return "day";
  if (days === 7) return "week";
  if (days % 365 === 0) return days === 365 ? "year" : `${days / 365} years`;
  if (days % 30 === 0) return days === 30 ? "month" : `${days / 30} months`;
  if (days % 7 === 0) return `${days / 7} weeks`;
  return `${days} days`;
}

export function termWords(t: QueryAst, now: number, tz: string): string {
  if ("and" in t) return t.and.map((x) => termWords(x, now, tz)).join(" and ");
  if ("or" in t) return cap(t.or.map((x) => low(termWords(x, now, tz))).join(" or "));
  if ("not" in t) return `Not ${low(termWords(t.not, now, tz))}`;
  if ("text" in t) return `Says “${t.text}”`;
  if ("at" in t) return `${t.field === "after" ? "Since" : "Before"} ${dayAndMonth(t.at, now, tz)}`;
  if ("days" in t)
    return t.field === "newer_than"
      ? `The last ${span(t.days)}`
      : `Older than a ${span(t.days)}`.replace(/a (\d)/, "$1");
  const v = t.value;
  switch (t.field) {
    case "in":
      return IN[v.toLowerCase()] ?? `In ${v}`;
    case "is":
      return IS[v.toLowerCase()] ?? cap(v);
    case "has":
      return "With a file";
    case "category":
      return CATEGORY[v.toLowerCase()] ?? cap(v);
    case "filename":
      return /^\.?(pdf|docx?|xlsx?|pptx?|csv|png|jpe?g|zip)$/i.test(v)
        ? `With a ${v.replace(/^\./, "").toUpperCase()}`
        : `File named ${v}`;
    case "from":
    case "to":
    case "cc":
      return `${BEFORE[t.field]} ${v.includes("@") || v.includes(".") ? v : cap(v)}`;
    default:
      return `${BEFORE[t.field] ?? cap(t.field)} ${v}`;
  }
}

/** Fields whose value is written, and what the field asks for. */
export const ASKS: Partial<Record<StringField | "text", string>> = {
  from: "Who wrote it",
  to: "Who it went to",
  cc: "Who had a copy",
  subject: "Words in the subject",
  filename: "Part of the name, or pdf",
  label: "Which label",
  list: "Name of the list",
  account: "Which mailbox",
  text: "The words",
};

const midnight = (day: string, tz: string): number | null => {
  const r = startOfDayMs(day, tz);
  return r.ok ? r.at : null;
};

/** "1 December", "1 dec 2025", "2026-12-01", as a day in the person's time zone. */
export function dayOf(text: string, now: number, tz: string): number | null {
  const s = text.trim();
  const iso = parseDay(s);
  if (iso) return midnight(s, tz);
  const m = /^(\d{1,2})\.?\s+([a-z]{3,})\.?(?:\s+(\d{4}))?$/i.exec(s);
  if (!m) return null;
  const month = MONTH_NAMES.findIndex((n) => n.toLowerCase().startsWith(m[2]!.toLowerCase().slice(0, 3)));
  if (month < 0) return null;
  const today = zonedParts(now, tz);
  // A month without a year is the last one there was.
  const y = m[3] ? Number(m[3]) : month + 1 > today.m ? today.y - 1 : today.y;
  const day = `${y}-${String(month + 1).padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
  return midnight(day, tz);
}
export const same = (a: QueryAst, b: QueryAst) => JSON.stringify(a) === JSON.stringify(b);
