// A search is one line in the product's grammar (packages/mail-model `parseQuery`). Here it is cut into the parts a
// person can read, change and take out, without touching the rest of the line. Pure, tested in test/focus.
import { relativeDays } from "@akatsuki/mail-model";
import { CATEGORY_NOUNS, capitalize, MONTH_NAMES } from "@akatsuki/pilot";

export interface SearchPart {
  /** As written: joining every `raw` with a space is the search again. */
  raw: string;
  /** The operator, lower case; null for words. */
  field: string | null;
  value: string;
  not: boolean;
}

const FIELDS = new Set([
  "from",
  "to",
  "cc",
  "subject",
  "label",
  "in",
  "is",
  "has",
  "list",
  "filename",
  "account",
  "category",
  "before",
  "after",
  "older_than",
  "newer_than",
]);

const unquote = (s: string) => (s.startsWith('"') ? s.replace(/^"|"$/g, "").replace(/\\(["\\])/g, "$1") : s);
export const quote = (s: string): string => (/[\s"()]/.test(s) ? `"${s.replace(/(["\\])/g, "\\$1")}"` : s);

/** Reads a quoted stretch, a group or a word starting at `i`; returns where it ends. */
function end(q: string, i: number): number {
  let depth = 0;
  let quoted = false;
  for (; i < q.length; i++) {
    const ch = q[i]!;
    if (quoted) {
      if (ch === "\\") i++;
      else if (ch === '"') quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === "(") depth++;
    else if (ch === ")" && depth > 0) depth--;
    else if (/\s/.test(ch) && depth === 0) break;
  }
  return i;
}

export function partsOf(query: string): SearchPart[] {
  const raws: string[] = [];
  for (let i = 0; i < query.length; ) {
    if (/\s/.test(query[i]!)) {
      i++;
      continue;
    }
    const to = end(query, i);
    raws.push(query.slice(i, to));
    i = to;
  }
  // "a OR b" is one thought: it is shown and removed as one.
  const joined: string[] = [];
  for (let i = 0; i < raws.length; i++) {
    if (raws[i] === "OR" && joined.length > 0 && i + 1 < raws.length)
      joined.push(`${joined.pop()} OR ${raws[++i]}`);
    else joined.push(raws[i]!);
  }
  const parts: SearchPart[] = [];
  for (const raw of joined) {
    const not = raw.length > 1 && raw.startsWith("-");
    const body = not ? raw.slice(1) : raw;
    const m = / OR /.test(body) ? null : /^([a-z_]+):(.+)$/is.exec(body);
    const field = m && FIELDS.has(m[1]!.toLowerCase()) ? m[1]!.toLowerCase() : null;
    const last = parts.at(-1);
    // Loose words belong together: "kitchen tiles" is one thing to look for.
    const loose = !field && !not && !/["()]| OR /.test(body);
    if (loose && last && last.field === null && !last.not && !/["()]| OR /.test(last.raw)) {
      last.raw += ` ${raw}`;
      last.value += ` ${raw}`;
      continue;
    }
    parts.push({ raw, field, value: unquote(field ? m![2]! : body), not });
  }
  return parts;
}

export const joinParts = (parts: readonly SearchPart[]): string => parts.map((p) => p.raw).join(" ");

/** The search with one part said differently; an empty value takes it out. */
export function withPart(query: string, index: number, value: string | null): string {
  const parts = partsOf(query);
  const part = parts[index];
  if (!part) return query;
  const next = value?.trim();
  if (!next) parts.splice(index, 1);
  else {
    const raw = `${part.not ? "-" : ""}${part.field ? `${part.field}:${quote(next)}` : part.not ? quote(next) : next}`;
    parts[index] = { ...part, raw, value: next };
  }
  return joinParts(parts);
}

const PLACES: Record<string, string> = {
  inbox: "In the inbox",
  sent: "Sent by you",
  drafts: "In Drafts",
  trash: "In the trash",
  spam: "In spam",
  snoozed: "Put off until later",
  starred: "Starred",
  all: "Anywhere",
  anywhere: "Anywhere",
  archive: "Archived",
};
const STATES: Record<string, string> = {
  unread: "Unread",
  read: "Read",
  starred: "Starred",
  important: "Important",
  snoozed: "Put off until later",
  needs_reply: "Waiting for your answer",
};

const span = (value: string): string => {
  const days = relativeDays(value);
  if (days === null) return value;
  if (days === 1) return "day";
  if (days % 365 === 0) return days === 365 ? "year" : `${days / 365} years`;
  if (days % 30 === 0) return days === 30 ? "month" : `${days / 30} months`;
  return days === 7 ? "week" : `${days} days`;
};
const day = (value: string): string => {
  const m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(value);
  return m ? `${Number(m[3])} ${MONTH_NAMES[Number(m[2]) - 1] ?? m[2]} ${m[1]}` : value;
};

export interface PartWords {
  /** The quiet words before the value: "From". Empty when the whole part is one phrase. */
  before: string;
  value: string;
  /** Whether the value can be typed; the others are only taken out. */
  open: boolean;
}

/** How a part reads: "From ines", "Unread", "In the last week", "Not from boardwalk". */
export function partWords(p: SearchPart): PartWords {
  const w = words(p);
  if (!p.not) return w;
  return w.before
    ? { ...w, before: `Not ${w.before.toLowerCase()}` }
    : { ...w, before: "Not", value: p.field ? w.value.charAt(0).toLowerCase() + w.value.slice(1) : w.value };
}

function words(p: SearchPart): PartWords {
  const phrase = (value: string, open = false) => ({ before: "", value, open });
  const named = (before: string) => ({ before, value: p.value, open: true });
  /** A name typed or read without its capital is still a name. */
  const person = (before: string) => ({
    before,
    value: /^[^@.\s]+$/.test(p.value) ? capitalize(p.value) : p.value,
    open: true,
  });
  switch (p.field) {
    case null:
      return / OR |[()]/.test(p.raw)
        ? phrase(p.value.replace(/ OR /g, " or ").replace(/[()"]/g, ""))
        : named("Says");
    case "from":
      return person("From");
    case "to":
      return person("To");
    case "cc":
      return named("Copy to");
    case "subject":
      return named("Subject");
    case "label":
      return named("Label");
    case "filename":
      return named("File named");
    case "list":
      return named("List");
    case "account":
      return named("Mailbox");
    case "in":
      return PLACES[p.value.toLowerCase()] ? phrase(PLACES[p.value.toLowerCase()]!) : named("In");
    case "is":
      return phrase(STATES[p.value.toLowerCase()] ?? p.value);
    case "has":
      return phrase(p.value.toLowerCase() === "attachment" ? "With a file" : `With ${p.value}`);
    case "category":
      return phrase(capitalize(CATEGORY_NOUNS[p.value.toLowerCase()]?.[1] ?? p.value));
    case "before":
      return { before: "Before", value: day(p.value), open: true };
    case "after":
      return { before: "Since", value: day(p.value), open: true };
    case "newer_than":
      return phrase(`In the last ${span(p.value)}`);
    case "older_than":
      return phrase(`Older than a ${span(p.value)}`.replace(/a (\d)/, "$1"));
    default:
      return phrase(p.raw);
  }
}

/** Whether a line is a sentence for Akatsuki to read, rather than words or operators to look up as they are. */
export function isSentence(line: string): boolean {
  const parts = partsOf(line);
  return (
    /\S\s+\S/.test(line.trim()) && parts.every((p) => p.field === null && !p.not && !/["()]| OR /.test(p.raw))
  );
}

export interface Suggestion {
  title: string;
  query: string;
}

/** A few searches worth a tap before anything is typed, made from this person's own mail. */
export function suggestions(
  people: readonly { name: string; email: string }[],
  labels: readonly string[],
): Suggestion[] {
  const out: Suggestion[] = [{ title: "Unread from the last week", query: "is:unread newer_than:7d" }];
  const [one, two] = people;
  if (one) out.push({ title: `Files from ${one.name}`, query: `from:${quote(one.email)} has:attachment` });
  if (two) out.push({ title: `Everything from ${two.name}`, query: `from:${quote(two.email)}` });
  if (labels[0]) out.push({ title: `Label ${labels[0]}`, query: `label:${quote(labels[0])}` });
  out.push({ title: "Sent by you in the last month", query: "in:sent newer_than:30d" });
  return out;
}
