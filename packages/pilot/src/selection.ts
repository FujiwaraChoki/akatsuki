// Which conversations a command means: "the newsletters", "everything from Lena except the lease", "unread mail
// older than a week", "this". Read into plain filters, applied to rows, or written as a search query.
import { formatDay, SYS } from "@akatsuki/mail-model";
import { fold, matchPeople, type PersonRef, readPeople } from "./people.ts";
import { pastRange, spanOf, type TimeRange } from "./time.ts";
import type { Addr, PilotRow } from "./types.ts";
import { NUMBERS, personOf } from "./words.ts";

export interface Selection {
  /** As typed, for the search and for messages. */
  phrase: string;
  /** "this": the open conversation. */
  open: boolean;
  /** "those": what the last search or plan listed. */
  shown: boolean;
  /** "the first one", "the last two" of what is listed: the arguments of `slice`. */
  nth?: readonly [number, number | null];
  /** "everything", "my inbox". */
  everything: boolean;
  people: readonly PersonRef[];
  /** Triage categories. */
  categories: readonly string[];
  unread: boolean | null;
  starred: boolean;
  attachment: boolean;
  /** Newest message in `[from, to)`. */
  from: number | null;
  to: number | null;
  /** "the last 3": only the newest so many. */
  limit: number | null;
  /** Words that are none of the above: only a search can resolve them. */
  text: string | null;
  except: Selection | null;
  /** "the newsletters and everything from Lena": also what this matches. */
  or: Selection | null;
}

export interface SelectionContext {
  people: readonly Addr[];
  now: number;
  timeZone: string;
}

const CATEGORIES: readonly [string, RegExp][] = [
  ["newsletters", /\bnews ?letters?\b/gi],
  ["receipts", /\b(?:receipts?|order confirmations?)\b/gi],
  ["promotions", /\b(?:promotions?|promos?|promotional|offers|ads|adverts|marketing)\b/gi],
  ["notifications", /\b(?:notifications?|alerts)\b/gi],
  ["updates", /\bupdates\b/gi],
  ["calendar", /\b(?:calendar )?(?:invites?|invitations?)\b/gi],
];

const THING = "(?:conversations?|threads?|e-?mails?|mails?|messages?|ones?)";
const OPEN = new RegExp(
  `^(?:|this|it|that|(?:this|it|that) all|all of (?:this|it|that)|(?:this|the) (?:whole|entire) ${THING}|(?:this|that|the|the open|the current) ${THING})$`,
  "i",
);
const SHOWN = new RegExp(
  `^(?:(?:all |both |all of |both of )?(?:them|those|these)(?: ${THING})?|(?:all )?the results|what you found)$`,
  "i",
);
/** "the first one", "the last two": a place in what is on screen. */
const NTH =
  /^(?:only |just )?the (first|second|third|fourth|fifth|last)(?: (two|three|four|five))?(?: ones?)?(?: of (?:them|those|these))?$/i;
const ALL =
  /\b(?:everything|all (?:of )?(?:my |the )?(?:e-?mails?|mails?|messages?|conversations?|inbox)|(?:(?:my|the)(?: whole| entire)? )?inbox)\b|^all$/i;
const EXCEPT =
  /^(.*?),? (?:except(?: for)?|but not|apart from|other than|excluding|besides|but (?:keep|leave)|(?<=(?:everything|everyone|all) )but) (.+)$/i;
const NOISE =
  /\b(?:the|a|an|all|any|every|each|my|of|in|inbox|e-?mails?|mails?|messages?|conversations?|threads?|that|are|is|were|was|which|who|ones?|stuff|things?|sent|got|have|has|i|me|to|and|from|by|with|here|everything|everyone|or|whole|entire|it|again|now|too|also|please|other|rest|remaining|what|when|where|why|how|did|do|does|can|could)\b/gi;

export const NO_SELECTION: Selection = {
  phrase: "",
  open: false,
  shown: false,
  everything: false,
  people: [],
  categories: [],
  unread: null,
  starred: false,
  attachment: false,
  from: null,
  to: null,
  limit: null,
  text: null,
  except: null,
  or: null,
};

export function parseSelection(phrase: string, ctx: SelectionContext): Selection {
  const typed = phrase.trim().replace(/\s+/g, " ");
  const base: Selection = { ...NO_SELECTION, phrase: typed };
  if (OPEN.test(typed)) return { ...base, open: true };
  if (SHOWN.test(typed)) return { ...base, shown: true };
  const nth = NTH.exec(typed);
  if (nth) {
    const at = ["last", "first", "second", "third", "fourth", "fifth"].indexOf(nth[1]!.toLowerCase());
    const count = nth[2] ? NUMBERS.indexOf(nth[2].toLowerCase()) : 1;
    // "the second three" means nothing.
    if (count === 1 || at < 2)
      return { ...base, shown: true, nth: at === 0 ? [-count, null] : [at - 1, at - 1 + count] };
  }
  const except = EXCEPT.exec(typed);
  if (except) {
    const kept = parseSelection(except[1]!, ctx);
    return { ...kept, phrase: typed, except: parseSelection(except[2]!, ctx) };
  }
  // Mail of a kind and mail from someone add up. One phrase with both ("newsletters from Lena") narrows instead.
  const and = /^(.+?),? and ((?:all|the|my|every\w*|any) .+)$/i.exec(typed);
  if (and) {
    const a = parseSelection(and[1]!, ctx);
    const b = parseSelection(and[2]!, ctx);
    const by = (x: Selection) =>
      !isResolved(x) || x.or || x.limit !== null || x.people.length > 0 === x.categories.length > 0
        ? null
        : x.people.length > 0;
    if (by(a) !== null && by(b) !== null && by(a) !== by(b)) return { ...a, phrase: typed, or: b };
  }

  let s = ` ${typed} `;
  /** Removes a match and says whether there was one. */
  const cut = (re: RegExp): RegExpExecArray | null => {
    const m = re.exec(s);
    if (m) s = `${s.slice(0, m.index)} ${s.slice(m.index + m[0].length)}`;
    return m;
  };
  const range = (r: TimeRange) => {
    base.from = Math.max(base.from ?? r.from, r.from);
    base.to = Math.min(base.to ?? r.to, r.to);
  };
  const people: PersonRef[] = [];
  const known = (name: string) => matchPeople(name, ctx.people).length > 0;

  // Ages and dates first: "older than a week", "since Monday", "from last week".
  const span = "((?:\\d+|an?|one|two|three|four|five|six|a couple of|a few) (?:day|week|month|year)s?)";
  const last = cut(
    /\b(?:last|latest|newest) (\d{1,3}|two|three|four|five|six|seven|eight|nine|ten)(?= (?!days?|weeks?|months?|years?))/i,
  );
  if (last) base.limit = Number(last[1]) || NUMBERS.indexOf(last[1]!.toLowerCase());
  else {
    // "two newsletters": the newest two.
    const some = cut(
      /(?<=^ (?:the |my )?)(\d{1,2}|two|three|four|five|six|seven|eight|nine|ten) (?=\p{L}{4})(?!days?|weeks?|months?|years?)/iu,
    );
    if (some) base.limit = Number(some[1]) || NUMBERS.indexOf(some[1]!.toLowerCase());
  }
  const older = cut(
    new RegExp(`\\b(?:older than|(?:from )?(?:more than|over)) ${span}(?: old| ago)?(?= )`, "i"),
  );
  if (older) base.to = ctx.now - spanOf(older[1]!)!;
  const newer = cut(
    new RegExp(`\\b(?:newer than|(?:from |in |within )?the (?:last|past)) ${span}(?= )`, "i"),
  );
  if (newer) base.from = ctx.now - spanOf(newer[1]!)!;
  const bound = /\b(before|since|after) ((?:last |the )?[\p{L}\d-]+(?: [\p{L}\d]+)?)/iu.exec(s);
  if (bound)
    for (const words of [bound[2]!, bound[2]!.split(" ").slice(0, -1).join(" ")]) {
      const r = words && pastRange(words, ctx.now, ctx.timeZone);
      if (!r) continue;
      if (/before/i.test(bound[1]!)) base.to = r.from;
      else base.from = /after/i.test(bound[1]!) ? r.to : r.from;
      s = s.replace(`${bound[1]} ${words}`, " ");
      break;
    }
  const day = cut(
    /(?:\b(?:from|on|of) )?\b(today|yesterday|this morning|(?:this|last) (?:week|month))(?:'s)?(?= )/i,
  );
  if (day) range(pastRange(day[1]!, ctx.now, ctx.timeZone)!);
  const dated = /\bfrom ((?:last )?[\p{L}\d-]+(?: (?:\d{4}|[\p{L}]+))?)(?= )/iu.exec(s);
  if (dated && !known(dated[1]!.split(" ")[0]!))
    for (const words of [dated[1]!, dated[1]!.split(" ")[0]!]) {
      const r = pastRange(words, ctx.now, ctx.timeZone);
      if (!r) continue;
      range(r);
      s = s.replace(`from ${words}`, " ");
      break;
    }

  if (cut(/\bunread\b/i)) base.unread = true;
  else if (cut(/\b(?:already )?read\b/i)) base.unread = false;
  if (cut(/\bstarred\b/i)) base.starred = true;
  if (cut(/\bwith (?:an? |the )?(?:attachments?|files?)\b/i)) base.attachment = true;
  const categories: string[] = [];
  for (const [category, re] of CATEGORIES) {
    const without = s.replace(re, " ");
    if (without === s) continue;
    categories.push(category);
    s = without;
  }

  // "from Lena and Ravi", "Lena's mail", then any known name that is left.
  const sender = /\b(?:from|by) (.+)$/i.exec(s);
  if (sender) {
    const read = readPeople(sender[1]!.replace(/ or /gi, " and "), ctx.people, { loose: true });
    if (read.refs.length > 0) {
      people.push(...read.refs);
      s = `${s.slice(0, sender.index)} ${read.rest} `;
    }
  }
  const OWNER = /(?:^| )((?:[\p{L}.-]+ ){0,2}?[\p{L}.-]+)'s?(?= )/u;
  for (let owner = OWNER.exec(s); owner; owner = OWNER.exec(s)) {
    const names = owner[1]!.replace(/^(?:all |of |the |and )+/i, "");
    const month = known(names) ? null : pastRange(names, ctx.now, ctx.timeZone);
    if (month) {
      range(month);
      s = s.replace(owner[0], " ");
    } else if (known(names) || /^\p{Lu}/u.test(names)) {
      people.push({ text: names, matches: matchPeople(names, ctx.people) });
      s = s.replace(owner[0], " ");
    } else break;
  }
  const words = s.trim().split(/\s+/);
  for (let i = 0; i < words.length; ) {
    const read = readPeople(words.slice(i).join(" "), ctx.people);
    const found = read.refs.filter((r) => r.matches.length > 0);
    if (found.length > 0 && found.length === read.refs.length) {
      people.push(...found);
      words.splice(i, words.length - i, ...read.rest.split(" ").filter(Boolean));
    } else i++;
  }
  s = words.join(" ");

  const everything = ALL.test(s) || /^every(?:thing|one)$/i.test(typed);
  const text = s
    .replace(NOISE, " ")
    .replace(/[,.;:!?]+(?= |$)/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(?:about|on|regarding|re|for|saying) /i, "");
  const filtered =
    people.length > 0 ||
    categories.length > 0 ||
    base.unread !== null ||
    base.starred ||
    base.attachment ||
    base.from !== null ||
    base.to !== null;
  return { ...base, people, categories, everything: everything && !filtered && !text, text: text || null };
}

/** The selection names something by itself, without a search. */
export const isResolved = (s: Selection): boolean => s.text === null && !isEmptySelection(s);

export const isEmptySelection = (s: Selection): boolean =>
  !s.open &&
  !s.shown &&
  !s.everything &&
  s.people.length === 0 &&
  s.categories.length === 0 &&
  s.unread === null &&
  !s.starred &&
  !s.attachment &&
  s.from === null &&
  s.to === null &&
  s.text === null;

const samePerson = (a: Addr, b: Addr) =>
  a.email.toLowerCase() === b.email.toLowerCase() || (!!a.name && !!b.name && fold(a.name) === fold(b.name));

export function isFrom(row: PilotRow, ref: PersonRef, myEmails: ReadonlySet<string>): boolean {
  const who = personOf(row, myEmails);
  if (!who) return false;
  return ref.matches.length > 0
    ? ref.matches.some((m) => samePerson(m, who))
    : matchPeople(ref.text, [who], { domain: true }).length > 0;
}

/**
 * Whether triage put the row in one of the categories. Without triage (AI off) bulk mail counts as a newsletter,
 * the only kind its headers suggest; `sure` is false then, and the plan does not call it one.
 */
export function inCategory(row: PilotRow, categories: readonly string[]): { match: boolean; sure: boolean } {
  if (row.triage) return { match: categories.includes(row.triage.category), sure: true };
  return { match: row.isBulk && categories.includes("newsletters"), sure: false };
}

/** Whether a row passes every filter (not `open`, `shown`, which name rows by id). */
export function selects(s: Selection, row: PilotRow, myEmails: ReadonlySet<string>): boolean {
  if (s.or && selects(s.or, row, myEmails)) return true;
  if (s.people.length > 0 && !s.people.some((p) => isFrom(row, p, myEmails))) return false;
  if (s.categories.length > 0 && !inCategory(row, s.categories).match) return false;
  const unread = row.unreadCount > 0 || row.labelKeys.includes(SYS.unread);
  if (s.unread !== null && s.unread !== unread) return false;
  if (s.starred && !row.labelKeys.includes(SYS.starred)) return false;
  if (s.attachment && !row.hasAttachments) return false;
  if (s.from !== null && row.lastMessageAt < s.from) return false;
  if (s.to !== null && row.lastMessageAt >= s.to) return false;
  if (s.text !== null) {
    const hay = fold(`${row.subject} ${row.snippet} ${personOf(row, myEmails)?.name ?? ""}`);
    if (
      !fold(s.text)
        .split(" ")
        .every((w) => hay.includes(w))
    )
      return false;
  }
  return true;
}

const quoted = (v: string) => (/[\s()"]/.test(v) ? `"${v.replace(/["\\]/g, "")}"` : v);

/** The selection in the search grammar (packages/mail-model), for when there is no AI to write it. */
export function selectionQuery(s: Selection, timeZone: string): string {
  const any = (terms: string[]) => (terms.length > 1 ? `(${terms.join(" OR ")})` : (terms[0] ?? ""));
  const parts = [
    any(s.people.map((p) => `from:${quoted(p.matches.length === 1 ? p.matches[0]!.email : p.text)}`)),
    any(s.categories.map((c) => `category:${c}`)),
    s.unread === null ? "" : s.unread ? "is:unread" : "is:read",
    s.starred ? "is:starred" : "",
    s.attachment ? "has:attachment" : "",
    s.from === null ? "" : `after:${formatDay(s.from, timeZone)}`,
    s.to === null ? "" : `before:${formatDay(s.to, timeZone)}`,
    s.text ?? "",
  ];
  let out = parts.filter(Boolean).join(" ");
  if (s.or) out = any([out, selectionQuery(s.or, timeZone)].map((x) => (x.includes(" ") ? `(${x})` : x)));
  const not = s.except ? selectionQuery(s.except, timeZone) : "";
  return not ? `${out} -(${not})`.trim() : out;
}
