// The page: today's mail as prose. Three paragraphs (who needs you, what is worth knowing, what was set aside),
// one sentence per conversation, each with the threads it stands for. The `brief` feature writes the sentences
// when it runs; without it they are built from sender, subject and snippet, and say no more than those do.
// What the person did is said in the past tense, and earlier days are compressed from the thread rows.
import type { Brief, ThreadBrief } from "@akatsuki/ai";
import { type AsideGroup, asideKind, type Decision, type FyiItem, type Run } from "./run.ts";
import { DAY_NAMES, dayAndMonth, daysBetween, onPhrase, untilPhrase, zonedParts } from "./time.ts";
import type { Addr, PilotRow } from "./types.ts";
import {
  CATEGORY_NOUNS,
  capitalize,
  cleanSubject,
  clip,
  countOf,
  firstNameOf,
  listOf,
  listSome,
  numberWord,
  personOf,
  quoted,
  shortNameOf,
  stop,
} from "./words.ts";

/** `full` needs the person, `soft` is worth reading, `faint` may be skipped. */
export type Ink = "full" | "soft" | "faint";

export interface PageSegment {
  text: string;
  /** What this piece stands for; empty for connecting words. */
  threadIds: string[];
}

export interface PageSentence {
  /** Stable across rewrites: the thread id, or the role of a sentence without one. */
  id: string;
  role: "lead" | "person" | "group" | "done";
  segments: PageSegment[];
  threadIds: string[];
  ink: Ink;
}

export interface PageParagraph {
  kind: "needs" | "knowing" | "aside" | "past";
  sentences: PageSentence[];
}

const plain = (text: string): PageSegment => ({ text, threadIds: [] });

const sentence = (
  id: string,
  role: PageSentence["role"],
  ink: Ink,
  segments: PageSegment[],
): PageSentence => ({
  id,
  role,
  ink,
  segments,
  threadIds: [...new Set(segments.flatMap((s) => s.threadIds))],
});

export const sentenceText = (s: PageSentence): string => s.segments.map((x) => x.text).join("");
export const paragraphText = (p: PageParagraph): string => p.sentences.map(sentenceText).join(" ");

/** Marks the first mention of `name` as the part that stands for the thread; the rest stays plain. */
function linkName(text: string, name: string, threadId: string): PageSegment[] {
  const letter = /[\p{L}\p{N}]/u;
  let at = name ? text.indexOf(name) : -1;
  // "Al" is not the start of "Also".
  while (at >= 0 && (letter.test(text[at - 1] ?? "") || letter.test(text[at + name.length] ?? "")))
    at = text.indexOf(name, at + 1);
  if (at < 0) return [{ text, threadIds: [threadId] }];
  return [
    plain(text.slice(0, at)),
    { text: name, threadIds: [threadId] },
    plain(text.slice(at + name.length)),
  ].filter((s) => s.text !== "");
}

// ───────────── sentences without AI ─────────────

const GREETING =
  /^(?:(?:hi|hello|hey|dear|good (?:morning|afternoon|evening))\b[^,.!?:]{0,40}[,.!:]?|(?:morning|ciao|hallo|hoi|salut|bonjour|liebe[r]?)\b[^,.!?:]{0,40}[,!])\s+/i;

/** Whole sentences of a snippet. Providers cut snippets, so the last one counts only when it ends. */
function sentencesOf(snippet: string): string[] {
  const text = snippet.replace(/\s+/g, " ").trim().replace(GREETING, "");
  return (text.match(/[^.!?]+[.!?]+(?=\s|$)/g) ?? []).map((s) => s.trim()).filter((s) => s.length > 1);
}

/** What a conversation is, from its headers and snippet only. Quotes are quoted, nothing is concluded. */
export function plainSentence(
  row: PilotRow,
  person: { firstName: string },
  reason?: Decision["reason"],
  /** Who and what about, without the first line of the message. */
  terse = false,
): string {
  const who = person.firstName;
  const subject = clip(cleanSubject(row.subject), 70);
  const about = subject ? ` about ${quoted(subject)}` : "";
  if (reason === "returned") return stop(`The conversation with ${who}${about} is back`);
  // A machine does not write to anyone.
  if (row.isBulk) return stop(`${who} sent ${subject ? quoted(subject) : "something"}`);
  const said = sentencesOf(row.snippet);
  const question = said.find((s) => s.endsWith("?") && s.length <= 140);
  if (question) return `${who} asks: “${capitalize(question.replace(/^.*: (?=\p{Lu})/u, ""))}”`;
  if (reason === "asked") return stop(`${who} is waiting for an answer${about}`);
  const first = terse && subject ? undefined : said[0];
  if (first && first.length <= 120) return `${who} wrote${about}: “${capitalize(first)}”`;
  return stop(`${who} wrote${about || " to you"}`);
}

/** Sentences of the brief's prose that speak of exactly one conversation. */
function proseByThread(brief: Brief): Map<string, string> {
  const out = new Map<string, string>();
  let text = "";
  let ids = new Set<string>();
  const close = () => {
    const [only] = ids;
    if (ids.size === 1 && only && !out.has(only)) out.set(only, text.trim());
    text = "";
    ids = new Set();
  };
  for (const segment of brief.segments) {
    const pieces = segment.text.split(/(?<=[.!?]["”]?)(?=\s)/);
    for (const [i, piece] of pieces.entries()) {
      text += piece;
      if (segment.threadId && piece.trim()) ids.add(segment.threadId);
      if (i < pieces.length - 1 || /[.!?]["”]?\s*$/.test(piece)) close();
    }
  }
  return out;
}

// ───────────── what the person did ─────────────

/** What was acted on: people by name, or a count of a kind. */
export interface PastObject {
  threadIds: readonly string[];
  /** First names (`firstNameOf`), each once. */
  names: readonly string[];
  /** Triage category when every conversation has the same one. */
  category?: string | null;
}

export type PastEvent = PastObject &
  (
    | {
        kind: "replied";
        /** `ReplyState.stance` at the moment of sending: null once the text was changed. */
        stance?: string | null;
      }
    | { kind: "wrote"; subject?: string }
    | { kind: "scheduled"; at: number }
    | { kind: "snoozed"; until: number }
    | { kind: "reminded"; at: number }
    | { kind: "labelled"; label: string }
    /** `names` are the senders. */
    | { kind: "blocked" | "unsubscribed" }
    | { kind: "archived" | "trashed" | "spam" | "read" | "unread" | "starred" | "unstarred" }
  );

const YES =
  /^(?:(?:accept|agree|approve|join|attend)(?: (?:it|this|to (?:it|this)|the \w+|[\d.]+))?|confirm|sounds good|i'm in|(?:say )?yes(?:, (?!but\b).+| to (?:it|this|both|all))?)$/i;
const NO =
  /^(?:decline|refuse|reject|pass|turn (?:it )?down|(?:say )?no(?:, (?!but\b).+)?)(?: (?:politely|kindly|gently|for now))?$/i;

/** "You told Ravi yes." from the name of the reply that was sent as it was. */
function repliedSentence(who: string, stance: string | null | undefined): string {
  const s = (stance ?? "").replace(/[.!]+$/, "").trim();
  if (YES.test(s)) return `You told ${who} yes.`;
  if (NO.test(s)) return `You told ${who} no.`;
  if (/^(?:say )?(?:thanks|thank you|thank (?:them|him|her))$/i.test(s)) return `You thanked ${who}.`;
  const verb = /^(ask|suggest|propose|confirm|offer|request) (.+)$/i.exec(s);
  if (verb) {
    const named = verb[2]!.startsWith(`${who} `) ? verb[2]!.slice(who.length + 1) : verb[2]!;
    const rest = named.replace(/^(?:them|him|her) /i, "");
    switch (verb[1]!.toLowerCase()) {
      case "ask":
        return /^(?:for|about|if|whether|to|what|when|where|how|why|who|which)\b/i.test(rest)
          ? `You asked ${who} ${rest}.`
          : `You asked ${who} for ${rest}.`;
      case "request":
        return `You asked ${who} for ${rest}.`;
      case "confirm":
        return `You confirmed ${rest} with ${who}.`;
      case "offer":
        return `You offered ${who} ${rest}.`;
      default:
        return `You ${verb[1]!.toLowerCase() === "suggest" ? "suggested" : "proposed"} ${rest} to ${who}.`;
    }
  }
  return `You answered ${who}.`;
}

/**
 * One sentence for something that happened. Call it once the action has succeeded; it states a fact. Names up to
 * three people, counts beyond that.
 */
export function pastTense(event: PastEvent, ctx: { now: number; timeZone: string }): string {
  const n = event.threadIds.length;
  const people = listOf(event.names);
  const named = event.names.length > 0 && event.names.length <= 3 && !event.category;
  const [one, many] = CATEGORY_NOUNS[event.category ?? ""] ?? ["conversation", "conversations"];
  const things = event.category
    ? countOf(n, one, many)
    : n === 1 && named
      ? `the conversation with ${people}`
      : countOf(n, one, many) + (named && event.names.length === 1 ? ` with ${people}` : "");
  switch (event.kind) {
    case "replied":
      return repliedSentence(people || "them", event.stance);
    case "wrote":
      return stop(
        `You wrote to ${people || "them"}${event.subject ? ` about ${quoted(clip(cleanSubject(event.subject), 70))}` : ""}`,
      );
    case "scheduled":
      return `Your message to ${people || "them"} goes out ${onPhrase(event.at, ctx.now, ctx.timeZone)}.`;
    case "snoozed":
      return `You put ${named && event.names.length === n ? people : things} off until ${untilPhrase(event.until, ctx.now, ctx.timeZone)}.`;
    case "reminded":
      return `You set a reminder about ${things} for ${untilPhrase(event.at, ctx.now, ctx.timeZone)}.`;
    case "labelled":
      return stop(`You labelled ${things} ${event.label}`);
    case "blocked":
      return `You blocked ${listSome(event.names, 3) || "them"}.`;
    case "unsubscribed":
      return `You asked ${listSome(event.names, 3) || "them"} to stop writing.`;
    case "archived":
      return `You archived ${things}.`;
    case "trashed":
      return `You moved ${things} to the trash.`;
    case "spam":
      return `You reported ${things} as spam.`;
    case "read":
      return `You marked ${things} as read.`;
    case "unread":
      return `You marked ${things} as unread.`;
    case "starred":
      return `You starred ${things}.`;
    case "unstarred":
      return `You removed the star from ${things}.`;
  }
}

/** The object of a past event from the rows that were acted on. */
export function pastObject(rows: readonly PilotRow[], myEmails: ReadonlySet<string>): PastObject {
  const kinds = new Set(rows.map((r) => r.triage?.category ?? null));
  const [only] = kinds;
  // "the conversation with Lena" says more than "one personal message".
  const category =
    kinds.size === 1 && only && only !== "personal" && only !== "important" && only !== "other" ? only : null;
  return {
    threadIds: rows.map((r) => r._id),
    names: [...new Set(rows.map((r) => shortNameOf(r, personOf(r, myEmails))))],
    category,
  };
}

// ───────────── today ─────────────

export interface PageInput<T extends PilotRow> {
  /** From `buildRun`. */
  run: Run<T>;
  /** The `brief` feature's result, also while it streams; null when AI is off. */
  brief?: Brief | null;
  /** Finished thread briefs: used for conversations the page brief says nothing about. */
  threadBriefs?: ReadonlyMap<string, ThreadBrief>;
  /** What was done today, oldest first. Undone events are left out by the caller. */
  events?: readonly PastEvent[];
  /** `pageOrder` of the page on screen, so a sentence is rewritten where it stood. */
  order?: readonly string[];
  /**
   * False when nothing has read the mail (AI is off, or has no consent): then who needs an answer is not known, and
   * the page only says who wrote. A triage left on the rows from before does not change that. Left out, it is taken
   * from what there is: a triage on a conversation of today, a page brief or a thread brief.
   */
  judged?: boolean;
  /** Sentences without AI say who and what about, and leave out the first line of the message. */
  terse?: boolean;
  now: number;
  timeZone: string;
}

/** People on the "worth knowing" paragraph before it turns into a count. */
const KNOWING_MAX = 8;

export function buildPage<T extends PilotRow>(input: PageInput<T>): PageParagraph[] {
  const { run, brief } = input;
  const prose = brief ? proseByThread(brief) : new Map<string, string>();
  const write = (item: Decision<T> | FyiItem<T>, ink: Ink): PageSentence => {
    const id = item.threadId;
    const text =
      brief?.what[id]?.trim() ||
      prose.get(id) ||
      input.threadBriefs?.get(id)?.tldr.trim() ||
      plainSentence(item.thread, item.person, "reason" in item ? item.reason : undefined, input.terse);
    return sentence(id, "person", ink, linkName(stop(text), item.person.firstName, id));
  };

  const events = (input.events ?? []).map((e) =>
    sentence(e.threadIds[0] ?? `done:${e.kind}`, "done", "faint", [
      { text: pastTense(e, input), threadIds: [...e.threadIds] },
    ]),
  );
  const done = new Map(events.map((s) => [s.id, s]));
  const placed = new Map((input.order ?? []).map((id, i) => [id, i]));
  /** Sentences on screen keep their place; new ones follow, and what was done goes last. */
  const inOrder = (list: PageSentence[]): PageSentence[] =>
    list
      .map((s, i) => ({ s, at: placed.get(s.id) ?? placed.size + i }))
      .sort((a, b) => a.at - b.at)
      .map((x) => x.s);

  const deciding = run.decisions.map((d) => write(d, "full"));
  const judged =
    input.judged ??
    ((!!brief && (brief.segments.length > 0 || Object.keys(brief.what).length > 0)) ||
      (input.threadBriefs?.size ?? 0) > 0 ||
      run.decisions.length === 0 ||
      [...run.decisions, ...run.fyi].some((d) => !!d.thread.triage));
  const needs: PageParagraph = {
    kind: "needs",
    sentences: [
      sentence("lead:needs", "lead", "full", [plain(needsLead(run.decisions, judged))]),
      ...inOrder([...deciding, ...[...done.values()].filter((s) => !deciding.some((d) => d.id === s.id))]),
    ],
  };
  const out = [needs];

  if (run.fyi.length > 0) {
    const shown = run.fyi.length > KNOWING_MAX + 1 ? run.fyi.slice(0, KNOWING_MAX) : run.fyi;
    const more = run.fyi.slice(shown.length);
    out.push({
      kind: "knowing",
      sentences: [
        sentence("lead:knowing", "lead", "soft", [plain("Worth knowing.")]),
        ...inOrder(shown.map((f) => write(f, "soft"))),
        ...(more.length > 0
          ? [
              sentence("more:knowing", "group", "soft", [
                {
                  text: `${capitalize(numberWord(more.length))} more`,
                  threadIds: more.map((f) => f.threadId),
                },
                plain(` came from ${listSome([...new Set(more.map((f) => f.person.firstName))], 3)}.`),
              ]),
            ]
          : []),
      ],
    });
  }
  if (run.setAside.length > 0)
    out.push({
      kind: "aside",
      sentences: [
        sentence("lead:aside", "lead", "faint", [plain("Set aside.")]),
        sentence("groups", "group", "faint", groupSegments(run.setAside)),
      ],
    });
  return out;
}

/** The ids on the page in reading order: pass them back as `order`. */
export const pageOrder = (paragraphs: readonly PageParagraph[]): string[] =>
  paragraphs.flatMap((p) => p.sentences.filter((s) => s.role !== "lead").map((s) => s.id));

/**
 * "Three people need you.", counting people, not conversations; machines are not people. Mail that nobody has judged
 * is only known to have come: "Three people wrote to you."
 */
function needsLead(decisions: readonly Decision[], judged: boolean): string {
  if (decisions.length === 0) return judged ? "Nobody needs you." : "Nobody is waiting for an answer.";
  const machine = decisions.some(
    (d) =>
      d.thread.isBulk ||
      !d.person.email ||
      /^(?:no-?reply|donotreply|notifications?|alerts?)\b/i.test(d.person.email),
  );
  const n = machine ? decisions.length : new Set(decisions.map((d) => d.person.email)).size;
  const who = countOf(n, machine ? "conversation" : "person", machine ? "conversations" : "people");
  if (!judged) return `${capitalize(who)} ${machine ? "arrived" : "wrote to you"}.`;
  return `${capitalize(who)} ${n === 1 ? "needs" : "need"} you.`;
}

/** "Six newsletters, two receipts and one notification." with each group its own segment. */
function groupSegments(groups: readonly Pick<AsideGroup, "phrase" | "threadIds">[]): PageSegment[] {
  return groups.flatMap((g, i) => [
    ...(i === 0 ? [] : [plain(i === groups.length - 1 ? " and " : ", ")]),
    { text: i === 0 ? capitalize(g.phrase) : g.phrase, threadIds: g.threadIds },
    ...(i === groups.length - 1 ? [plain(".")] : []),
  ]);
}

// ───────────── earlier days ─────────────

export interface PastDay {
  /** YYYY-MM-DD in the zone. */
  id: string;
  /** "Yesterday", "Monday", "14 December". */
  title: string;
  paragraph: PageParagraph;
}

/** People named one by one on a past day before the rest becomes a count. */
const PAST_NAMES_MAX = 4;

/**
 * Earlier days, newest first, from thread rows (any place, read or not). A day says whom the person wrote to, who
 * wrote, and how much else came. Every row before today is in exactly one sentence.
 */
export function pastDays(
  rows: readonly PilotRow[],
  ctx: { now: number; timeZone: string; myEmails: ReadonlySet<string> },
): PastDay[] {
  const days = new Map<number, PilotRow[]>();
  const seen = new Set<string>();
  for (const row of [...rows].sort((a, b) => b.lastMessageAt - a.lastMessageAt)) {
    const ago = -daysBetween(ctx.now, row.lastMessageAt, ctx.timeZone);
    if (ago < 1 || seen.has(row._id)) continue;
    seen.add(row._id);
    days.set(ago, [...(days.get(ago) ?? []), row]);
  }
  return [...days].map(([ago, list]) => {
    const at = list[0]!.lastMessageAt;
    const p = zonedParts(at, ctx.timeZone);
    return {
      id: `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`,
      title:
        ago === 1 ? "Yesterday" : ago < 7 ? DAY_NAMES[p.weekday]! : dayAndMonth(at, ctx.now, ctx.timeZone),
      paragraph: { kind: "past", sentences: pastSentences(list, ctx.myEmails) },
    };
  });
}

function pastSentences(rows: readonly PilotRow[], myEmails: ReadonlySet<string>): PageSentence[] {
  const mine: PilotRow[] = [];
  const theirs: PilotRow[] = [];
  const machine = new Map<string, PilotRow[]>();
  for (const row of rows) {
    const kind = asideKind(row);
    if (row.lastFrom && myEmails.has(row.lastFrom.email.toLowerCase())) mine.push(row);
    else if (kind) machine.set(kind, [...(machine.get(kind) ?? []), row]);
    else theirs.push(row);
  }
  return [
    ...byPerson(mine, myEmails, true),
    ...byPerson(theirs, myEmails, false),
    ...(machine.size > 0
      ? [
          sentence("groups", "group", "faint", [
            ...groupSegments(
              [...machine].map(([kind, list]) => ({
                phrase: countOf(list.length, ...(CATEGORY_NOUNS[kind] as [string, string])),
                threadIds: list.map((r) => r._id),
              })),
            ).slice(0, -1),
            plain(" came in."),
          ]),
        ]
      : []),
  ];
}

/**
 * One piece per person with what it was about, read as one flowing sentence: "You wrote to Aiko about “Budget”, to
 * Noah about “Demo” and to Mara." Each piece keeps its own id, so it can still be opened on its own. Beyond the first
 * few, one piece stands for everyone else.
 */
function byPerson(
  rows: readonly PilotRow[],
  myEmails: ReadonlySet<string>,
  /** The person wrote these; otherwise they came in. */
  mine: boolean,
): PageSentence[] {
  const people = new Map<string, { who: Addr | null; names: string[]; rows: PilotRow[] }>();
  for (const row of rows) {
    const who = personOf(row, myEmails);
    // What the person wrote went to everyone in the conversation.
    const all = mine ? row.participants.filter((p) => !myEmails.has(p.email.toLowerCase())) : [];
    const key = all.length > 1 ? row._id : (who?.email.toLowerCase() ?? "");
    const names = all.length > 0 ? [...new Set(all.map(firstNameOf))] : [shortNameOf(row, who)];
    const entry = people.get(key) ?? { who, names, rows: [] };
    entry.rows.push(row);
    people.set(key, entry);
  }
  const all = [...people.values()];
  const named = all.length > PAST_NAMES_MAX + 1 ? all.slice(0, PAST_NAMES_MAX) : all;
  const rest = all.slice(named.length);
  type Piece = { id: string; role: PageSentence["role"]; text: string; ids: string[] };
  /** The verb is said once, by the first piece it is true of. */
  let verb = "";
  const say = (next: string): string => {
    const again = verb === next;
    verb = next;
    return again ? "" : ` ${next}`;
  };
  const pieces: Piece[] = named.map(({ who, names, rows: list }, i) => {
    const subjects = [...new Set(list.map((r) => clip(cleanSubject(r.subject), 50)).filter(Boolean))].map(
      quoted,
    );
    const about = subjects.length > 0 ? ` about ${listSome(subjects, 2)}` : "";
    // A note the person sent to one of their own addresses.
    const self = mine && !!who && myEmails.has(who.email.toLowerCase());
    const name = self ? "yourself" : listSome(names, 3);
    let text: string;
    if (mine) text = `${i === 0 ? "You wrote to" : "to"} ${name}${about}`;
    else if (list.every((r) => r.isBulk) && subjects.length > 0)
      text = `${name}${say("sent")} ${listSome(subjects, 2)}`;
    else if (about) text = `${name}${say("wrote")}${about}`;
    else {
      verb = "";
      text = `${name} wrote to you`;
    }
    return { id: list[0]!._id, role: "person", text, ids: list.map((r) => r._id) };
  });
  if (rest.length > 0) {
    const ids = rest.flatMap((p) => p.rows.map((r) => r._id));
    const n = new Set(rest.flatMap((p) => p.names)).size;
    pieces.push({
      id: `more:${ids[0]}`,
      role: "group",
      text: mine ? `to ${numberWord(n)} more` : `${numberWord(n)} more wrote`,
      ids,
    });
  }
  return pieces.map((p, i) => {
    const joined = i === 0 ? p.text : i === pieces.length - 1 ? `and ${p.text}` : p.text;
    // Three or more pieces with their own "and" inside need the comma before the last one.
    const end = i === pieces.length - 1 ? stop(joined) : pieces.length > 2 ? `${joined},` : joined;
    return sentence(p.id, p.role, "faint", [{ text: end, threadIds: p.ids }]);
  });
}

/** The heading of the page: "Tuesday" and "23 December". */
export function pageDate(now: number, timeZone: string): { weekday: string; date: string } {
  return { weekday: DAY_NAMES[zonedParts(now, timeZone).weekday]!, date: dayAndMonth(now, now, timeZone) };
}
