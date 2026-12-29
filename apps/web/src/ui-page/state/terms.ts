// What a search understood, as the parts of a sentence: "from Mara, with a file, since 1 November". Underneath is the
// grammar every client speaks (packages/mail-model); each part is one node of it and can be changed or left out.
import {
  CATEGORY_VALUES,
  IN_VALUES,
  IS_VALUES,
  normalizeQuery,
  parseDay,
  parseQuery,
  type QueryAst,
  type StringField,
  startOfDayMs,
} from "@akatsuki/mail-model";
import { capitalize, dayAndMonth, MONTH_NAMES, zonedParts } from "@akatsuki/pilot";

export interface Understood {
  terms: QueryAst[];
  /** Parts of the line that are not in the grammar. */
  lost: boolean;
}

export function understand(q: string, now: number, tz: string): Understood {
  if (!q.trim()) return { terms: [], lost: false };
  const { ast, errors } = parseQuery(q, { nowAt: now, timezone: tz });
  return { terms: !ast ? [] : "and" in ast ? ast.and : [ast], lost: (errors ?? []).length > 0 };
}

export const queryOf = (terms: readonly QueryAst[], tz: string): string =>
  terms.length === 0 ? "" : normalizeQuery(terms.length === 1 ? terms[0]! : { and: [...terms] }, tz);

const IN: Record<string, string> = {
  inbox: "in the inbox",
  sent: "sent by you",
  drafts: "in drafts",
  trash: "in the trash",
  spam: "in spam",
  archive: "in the archive",
  snoozed: "put off for later",
  anywhere: "in spam and trash too",
};
const IS: Record<string, string> = {
  unread: "unread",
  read: "already read",
  starred: "starred",
  important: "important",
  snoozed: "put off for later",
  needs_reply: "waiting for your answer",
};
const CATEGORY: Record<string, string> = {
  important: "important",
  personal: "personal",
  updates: "an update",
  newsletters: "a newsletter",
  promotions: "a promotion",
  receipts: "a receipt",
  calendar: "an invitation",
  notifications: "a notification",
  other: "none of the usual kinds",
};
const BEFORE: Partial<Record<StringField, string>> = {
  from: "from",
  to: "to",
  cc: "with a copy to",
  subject: "with a subject that says",
  label: "labelled",
  list: "from the list",
  filename: "with a file named",
  account: "in the mailbox",
};

const span = (days: number): string => {
  if (days === 1) return "day";
  if (days === 7) return "week";
  if (days % 365 === 0) return days === 365 ? "year" : `${days / 365} years`;
  if (days % 30 === 0) return days === 30 ? "month" : `${days / 30} months`;
  if (days % 7 === 0) return `${days / 7} weeks`;
  return `${days} days`;
};

/** `before` is running text, `value` is the word that can be pressed. */
export interface Words {
  before: string;
  value: string;
}

export function wordsOf(t: QueryAst, now: number, tz: string): Words {
  const whole = (x: QueryAst): string => {
    const w = wordsOf(x, now, tz);
    return w.before ? `${w.before} ${w.value}` : w.value;
  };
  if ("and" in t) return { before: "", value: t.and.map(whole).join(" and ") };
  if ("or" in t) {
    // "from Mara or Lena", not "from Mara or from Lena".
    const words = t.or.map((x) => wordsOf(x, now, tz));
    const same = words.every((w) => w.before && w.before === words[0]!.before);
    return same
      ? { before: words[0]!.before, value: words.map((w) => w.value).join(" or ") }
      : { before: "", value: t.or.map(whole).join(" or ") };
  }
  if ("not" in t) {
    const w = wordsOf(t.not, now, tz);
    return { before: w.before ? `not ${w.before}` : "not", value: w.value };
  }
  if ("text" in t) return { before: "that says", value: `“${t.text}”` };
  if ("at" in t)
    return { before: t.field === "after" ? "since" : "before", value: dayAndMonth(t.at, now, tz) };
  if ("days" in t)
    return t.field === "newer_than"
      ? { before: "from", value: `the last ${span(t.days)}` }
      : { before: "older than", value: `a ${span(t.days)}`.replace(/^a (\d)/, "$1") };
  const v = t.value;
  const low = v.toLowerCase();
  switch (t.field) {
    case "in":
      return { before: "", value: IN[low] ?? `in ${v}` };
    case "is":
      return { before: "", value: IS[low] ?? low };
    case "has":
      return { before: "with", value: "a file" };
    case "category":
      return { before: "", value: CATEGORY[low] ?? low };
    case "from":
    case "to":
    case "cc":
      // Names are written small in the grammar; addresses stay as they are.
      return {
        before: BEFORE[t.field]!,
        value: /[@.]/.test(v) ? v : v.split(" ").map(capitalize).join(" "),
      };
    default:
      return { before: BEFORE[t.field] ?? t.field, value: v };
  }
}

/** What can be typed for a part, and what is asked for. */
export type Kind = StringField | "text" | "after" | "before";
export const ASKS: Partial<Record<Kind, string>> = {
  from: "Who wrote it?",
  to: "Who was it for?",
  cc: "Who had a copy?",
  subject: "Which words are in the subject?",
  filename: "What is the file called?",
  label: "Which label?",
  list: "Which list?",
  account: "Which mailbox?",
  text: "Which words?",
  after: "Since when?",
  before: "Before when?",
};
/** Parts that are one of a few things. */
export const PICKS: Partial<Record<Kind, readonly { value: string; label: string }[]>> = {
  in: IN_VALUES.map((value) => ({ value, label: capitalize(IN[value]!) })),
  is: IS_VALUES.map((value) => ({ value, label: capitalize(IS[value]!) })),
  category: CATEGORY_VALUES.map((value) => ({ value, label: capitalize(CATEGORY[value]!) })),
};

export function kindOf(t: QueryAst): Kind | null {
  if ("not" in t) return kindOf(t.not);
  if ("text" in t) return "text";
  if ("at" in t) return t.field;
  if ("days" in t || "and" in t || "or" in t) return null;
  return t.field === "has" ? null : t.field;
}
/** What stands in the field when a part is changed. */
export function rawOf(t: QueryAst, now: number, tz: string): string {
  if ("not" in t) return rawOf(t.not, now, tz);
  if ("text" in t) return t.text;
  if ("at" in t) return dayAndMonth(t.at, now, tz);
  return "value" in t ? t.value : "";
}

/** The part that says this, or null when it cannot be understood. */
export function termFor(kind: Kind, text: string, now: number, tz: string): QueryAst | null {
  const s = text.trim();
  if (!s) return null;
  if (kind === "text") return { text: s, phrase: /\s/.test(s) };
  if (kind === "after" || kind === "before") {
    const at = dayOf(s, now, tz);
    return at === null ? null : { field: kind, at };
  }
  return {
    field: kind,
    value: kind === "subject" || kind === "label" || kind === "filename" ? s : s.toLowerCase(),
  };
}

/** "1 December", "1 dec 2025", "yesterday", "2026-12-01": a day in the person's time zone. */
export function dayOf(text: string, now: number, tz: string): number | null {
  const s = text.trim().toLowerCase();
  const midnight = (day: string) => {
    const r = startOfDayMs(day, tz);
    return r.ok ? r.at : null;
  };
  if (parseDay(s)) return midnight(s);
  const today = zonedParts(now, tz);
  const pad = (n: number) => String(n).padStart(2, "0");
  if (s === "today" || s === "yesterday") {
    const d = zonedParts(now - (s === "today" ? 0 : 86_400_000), tz);
    return midnight(`${d.y}-${pad(d.m)}-${pad(d.d)}`);
  }
  const m = /^(?:(\d{1,2})\.?\s+)?([a-z]{3,})\.?(?:\s+(\d{4}))?$/.exec(s);
  if (!m) return null;
  const month = MONTH_NAMES.findIndex((n) => n.toLowerCase().startsWith(m[2]!));
  if (month < 0) return null;
  // A month without a year is the last one there was.
  const y = m[3] ? Number(m[3]) : month + 1 > today.m ? today.y - 1 : today.y;
  return midnight(`${y}-${pad(month + 1)}-${pad(Number(m[1] ?? 1))}`);
}

export const isNot = (t: QueryAst): boolean => "not" in t;
export const turned = (t: QueryAst): QueryAst => ("not" in t ? t.not : { not: t });
