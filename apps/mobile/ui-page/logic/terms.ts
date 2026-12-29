// A search as a sentence whose parts are its operators: "Two conversations from Ines Duarte, labelled Contracts." Each
// part stands for one term of the query (the grammar of @akatsuki/mail-model) and can be changed or left out. Pure.
import { type Addr, countOf, dayAndMonth, nameOf, numberWord } from "./pilot.ts";

export interface Term {
  /** As it stands in the query, with its minus. */
  raw: string;
  not: boolean;
  /** Null: words, a phrase, or a group in brackets. */
  field: string | null;
  /** Without quotes. */
  value: string;
}

const FIELDS = new Set(
  "from to cc subject label in is has list filename account category before after older_than newer_than".split(
    " ",
  ),
);
const unquote = (v: string): string => (/^".*"$/.test(v) ? v.slice(1, -1).replace(/\\(["\\])/g, "$1") : v);
const quote = (v: string): string => (/[\s()"]/.test(v) ? `"${v.replace(/["\\]/g, "")}"` : v);

/** The terms of the top level. A query with OR on that level is one term: its sides belong together. */
export function splitTerms(query: string): Term[] {
  const raw: string[] = [];
  let cur = "";
  let depth = 0;
  let quoted = false;
  for (const c of query) {
    if (c === '"') quoted = !quoted;
    else if (!quoted && c === "(") depth++;
    else if (!quoted && c === ")") depth = Math.max(0, depth - 1);
    if (/\s/.test(c) && !quoted && depth === 0) {
      if (cur) raw.push(cur);
      cur = "";
    } else cur += c;
  }
  if (cur) raw.push(cur);
  if (raw.includes("OR")) return [{ raw: raw.join(" "), not: false, field: null, value: raw.join(" ") }];
  return raw.map((r) => {
    const not = r.length > 1 && r.startsWith("-");
    const body = not ? r.slice(1) : r;
    const m = /^([a-z_]+):(.+)$/i.exec(body);
    const field = m?.[1]?.toLowerCase();
    return field && FIELDS.has(field)
      ? { raw: r, not, field, value: unquote(m?.[2] ?? "") }
      : { raw: r, not, field: null, value: unquote(body) };
  });
}

export const joinTerms = (terms: readonly Term[]): string => terms.map((t) => t.raw).join(" ");
/** The term with another value; an empty one is no term. */
export function withValue(term: Term, value: string): Term | null {
  const v = value.trim();
  if (!v) return null;
  const raw = `${term.not ? "-" : ""}${term.field ? `${term.field}:` : ""}${quote(v)}`;
  return { ...term, raw, value: v };
}

export interface TermContext {
  people: readonly Addr[];
  now: number;
  timeZone: string;
  /** Midnight of a day written as the grammar takes it; null when it is none. */
  dayOf: (value: string) => number | null;
}

/** "ines" is Ines Duarte when nobody else is called that. */
function person(value: string, people: readonly Addr[]): string {
  const v = value.toLowerCase();
  const hits = people.filter((p) => p.email.toLowerCase() === v);
  const like = hits.length
    ? hits
    : people.filter((p) =>
        `${p.name ?? ""} ${p.email}`
          .toLowerCase()
          .split(/[\s@.]+/)
          .includes(v),
      );
  const names = [...new Set(like.map(nameOf))];
  return names.length === 1 ? (names[0] as string) : value;
}

const SPAN: Record<string, [string, string]> = {
  d: ["day", "days"],
  w: ["week", "weeks"],
  m: ["month", "months"],
  y: ["year", "years"],
};
function span(value: string): string {
  const m = /^(\d+)([dwmy])$/i.exec(value);
  const unit = m && SPAN[(m[2] as string).toLowerCase()];
  return m && unit ? countOf(Number(m[1]), unit[0], unit[1]) : value;
}

type Part = "adjective" | "noun" | "after";
const PLACE_NAMES: Record<string, string> = {
  inbox: "the inbox",
  sent: "Sent",
  drafts: "Drafts",
  snoozed: "Later",
  spam: "Spam",
  trash: "the trash",
  archive: "the archive",
  starred: "Starred",
  anywhere: "every place",
};

/** How a term is said, and where in the sentence it stands. */
export function phraseOf(term: Term, ctx: TermContext): { part: Part; text: string } {
  const { field, value: v, not } = term;
  const after = (text: string, no = `not ${text}`) => ({ part: "after" as const, text: not ? no : text });
  switch (field) {
    case "is":
      if (v === "unread" || v === "read") {
        const read = (v === "read") !== not;
        return { part: "adjective", text: read ? "read" : "unread" };
      }
      if (v === "starred") return after("with a star", "without a star");
      if (v === "needs_reply") return after("waiting for your answer", "not waiting for an answer");
      return after(`that are ${v.replace(/_/g, " ")}`);
    case "category":
      return not ? after(`${v}`) : { part: "noun", text: v };
    case "from":
      return after(`from ${person(v, ctx.people)}`);
    case "to":
    case "cc":
      return after(`to ${person(v, ctx.people)}`);
    case "subject":
      return after(`with “${v}” in the subject`, `without “${v}” in the subject`);
    case "label":
      return after(`labelled ${v}`);
    case "in":
      return after(`in ${PLACE_NAMES[v.toLowerCase()] ?? v}`);
    case "has":
      return v === "attachment"
        ? after("with a file", "without a file")
        : after(`with ${v.replace(/_/g, " ")}`, `without ${v.replace(/_/g, " ")}`);
    case "filename":
      return after(`with a file called ${v}`, `without a file called ${v}`);
    case "list":
      return after(`from the list ${v}`);
    case "account":
      return after(`in ${v}`);
    case "after":
    case "before": {
      const at = ctx.dayOf(v);
      const day = at === null ? v : dayAndMonth(at, ctx.now, ctx.timeZone);
      const since = (field === "after") !== not;
      return { part: "after", text: `${since ? "since" : "before"} ${day}` };
    }
    case "newer_than":
      return not
        ? after("", `older than ${span(v)}`)
        : after(`from the last ${span(v).replace(/^one /, "")}`);
    case "older_than":
      return after(`older than ${span(v)}`, `from the last ${span(v)}`);
    default:
      return / OR |^\(/.test(term.raw)
        ? after(`matching ${v}`)
        : after(`mentioning “${v}”`, `not mentioning “${v}”`);
  }
}

export interface SentencePart {
  text: string;
  /** Which term of the query it stands for. */
  term: number | null;
}

/** "Four unread newsletters from Mara Brandt, with a file." `count` null: still looking. */
export function writeSearch(
  terms: readonly Term[],
  found: { count: number | null; more?: boolean },
  ctx: TermContext,
): SentencePart[] {
  const said = terms.map((t, term) => ({ ...phraseOf(t, ctx), term }));
  const adjectives = said.filter((s) => s.part === "adjective");
  const nouns = said.filter((s) => s.part === "noun");
  const after = said.filter((s) => s.part === "after");
  const { count, more } = found;
  const out: SentencePart[] = [];
  const say = (text: string, term: number | null = null) => out.push({ text, term });
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  if (count === null) say("Looking for ");
  else if (count === 0) say("No ");
  else say(`${more ? "More than " : ""}${more ? numberWord(count) : cap(numberWord(count))} `);
  for (const a of adjectives) {
    say(a.text, a.term);
    say(" ");
  }
  const one = count === 1 && !more;
  if (nouns.length === 0) say(one ? "conversation" : "conversations");
  nouns.forEach((n, i) => {
    if (i > 0) say(" and ");
    say(one ? n.text.replace(/s$/, "") : n.text, n.term);
  });
  after.forEach((a, i) => {
    say(i === 0 ? " " : ", ");
    say(a.text, a.term);
  });
  say(".");
  return out;
}

/** What can still be asked for, as it is said; the ones the query has already are left out by the screen. */
export const CONDITIONS: readonly { title: string; term: string; ask?: string }[] = [
  { title: "From somebody", term: "from:", ask: "A name or an address" },
  { title: "To somebody", term: "to:", ask: "A name or an address" },
  { title: "Words in the subject", term: "subject:", ask: "Words" },
  { title: "With a file", term: "has:attachment" },
  { title: "Unread", term: "is:unread" },
  { title: "With a star", term: "is:starred" },
  { title: "From the last seven days", term: "newer_than:7d" },
  { title: "Sent by you", term: "in:sent" },
];
