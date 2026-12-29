// The command line: one typed or dictated line becomes one intent. Deterministic and local, so it is instant and
// works without AI. `trash` and `spam` come only from explicit words; anything unclear becomes a search, or a
// change to the reply that is open, neither of which touches mail.
import { matchPeople, type PersonRef, readPeople } from "./people.ts";
import { isResolved, NO_SELECTION, parseSelection, type Selection } from "./selection.ts";
import { findWhen } from "./time.ts";
import type { Addr } from "./types.ts";
import { capitalize, clip } from "./words.ts";

export interface CommandLabel {
  _id: string;
  name: string;
  /** With it, a label is only given to mail of its own account. */
  accountId?: string;
}

export interface CommandContext {
  /** The conversation on screen, with the people in it except the user. */
  open?: { threadId: string; people: readonly Addr[] } | null;
  /** A new letter is open instead. */
  letter?: boolean;
  /** Everyone the line can name, most written to first (contacts, then senders of the loaded rows). */
  people: readonly Addr[];
  labels: readonly CommandLabel[];
  now: number;
  timeZone: string;
  /**
   * What the interface can carry out besides the verbs that `useMailActions` has. Without it these commands are
   * understood all the same, and answered with where to find them.
   */
  can?: ReadonlySet<Skill>;
}

export type Skill =
  | "block"
  | "unsubscribe"
  | "forward"
  /** A reply can carry `rest` as well: "tell Tom yes and tell Lena no". Without it the whole line goes to Tom. */
  | "then";

export type Verb =
  | "archive"
  | "snooze"
  | "read"
  | "unread"
  | "star"
  | "unstar"
  | "label"
  | "trash"
  | "spam"
  | "remind"
  /** About the sender of a conversation, not the conversation. Always a plan, one item per sender. */
  | "block"
  | "unsubscribe"
  /** Mail has no such thing: the plan is a question with what can be done instead. */
  | "mute";

export type Place =
  | "home"
  | "all"
  | "inbox"
  | "sent"
  | "drafts"
  | "snoozed"
  | "scheduled"
  | "starred"
  | "spam"
  | "trash"
  | "settings"
  | "help"
  | "label";

export interface ActIntent {
  kind: "act";
  verb: Verb;
  selection: Selection;
  /** `snooze` and `remind`: null when no time was named. */
  until: number | null;
  /** `label`: `id` is null when there is no such label. */
  label: { id: string | null; name: string } | null;
  /** `remind`: what to be reminded of, in the person's words. */
  note: string | null;
  /**
   * What else was said, before or after: "… and tell him thanks", "Tell Tom yes and …". Actions come first, since
   * they wait for a yes; put this back on the line, or run it, when the action is done.
   */
  rest: string | null;
}

export type Intent =
  /** `also`: "tell Tomas and Aiko …" is for all of them, in a conversation they are all in. */
  | { kind: "reply"; to: PersonRef | "open"; also?: readonly PersonRef[]; instruction: string; rest?: string }
  /** Change the reply or letter on screen. */
  | { kind: "revise"; instruction: string }
  | { kind: "compose"; recipients: readonly PersonRef[]; instruction: string; subjectHint: string | null }
  /** "forward the lease to Tomas, saying …". `to` is empty when nobody was named. */
  | { kind: "forward"; what: Selection; to: readonly PersonRef[]; instruction: string }
  /** `guess`: the line was not understood as anything else. Say so when nothing is found. */
  | { kind: "find"; sentence: string; guess: boolean }
  | ActIntent
  | { kind: "undo" }
  /** "send it (tomorrow morning)": move the focus to Send, or to send later. Never send from a command. */
  | { kind: "send"; at: number | null }
  | { kind: "navigate"; to: Place; label: CommandLabel | null };

const PLACES: readonly [Place, RegExp][] = [
  ["home", /^(?:home|today|the page|my day|start)$/],
  ["all", /^(?:all(?: my)? mail|index|the index|everything|archive|the archive)$/],
  ["inbox", /^inbox$/],
  ["sent", /^(?:sent(?: mail| messages)?|outbox)$/],
  ["drafts", /^drafts?$/],
  ["snoozed", /^(?:snoozed(?: mail)?|snoozes)$/],
  ["scheduled", /^scheduled(?: mail| messages)?$/],
  ["starred", /^(?:starred(?: mail)?|stars|favou?rites)$/],
  ["spam", /^(?:spam|junk)(?: folder| mail)?$/],
  ["trash", /^(?:trash|bin|rubbish)(?: folder)?$/],
  ["settings", /^(?:settings|preferences|options)$/],
  ["help", /^(?:help|(?:keyboard )?shortcuts|keys)$/],
];
const GO = /^(?:(?:go|take me|get me|bring me) (?:back )?to|open|show(?: me)?|see|view) (?:the |my )?(.+)$/i;

const POLITE =
  /^(?:(?:hey|ok|okay|so|um+|uh+|well|now|just|please|also|then|and|akatsuki|(?:could|can|would|will) you(?: please)?|i(?:'d| would) like (?:you )?to|i (?:want|need) (?:you )?to|let's|go ahead and)\b[,:]? +)+(?=\S)/i;

const ACT_WORD =
  /\b(?:archive|delete|trash|bin|erase|throw|spam|junk|snooze|star|label|tag|mark|move|clear|remove|unsubscribe|block|mute|forward)\b/i;
/** Parts of a text: "delete the last sentence" edits the reply, it does not delete mail. */
const TEXT_PART =
  /\b(?:sentences?|lines?|paragraphs?|words?|wording|greeting|sign-?off|signature|subject|parts?|bits?|ending|opening|intro|phrase|typos?|tone|p\.?s\.?|commas?|exclamation (?:marks?|points?)|reply|draft|letter|text|bullet points?)\b|["“]/i;

const act = (verb: Verb, selection: Selection, extra: Partial<ActIntent> = {}): ActIntent => ({
  kind: "act",
  verb,
  selection,
  until: null,
  label: null,
  note: null,
  rest: null,
  ...extra,
});

/** Without the words that only introduce what to say: "that", "saying", ":". */
const cleanInstruction = (s: string): string =>
  s
    .trim()
    .replace(/^[.,:;–—-]+\s*/, "")
    .replace(/^and (?:say|tell (?:him|her|them)|write)(?= )/i, "")
    .replace(/^\s*(?:saying|say|to say|with)?\s*(?:that (?=\S))?/i, "")
    .replace(/^[.,:;–—-]+\s*/, "")
    .trim();

/** "Moving dinner" from "about moving dinner, does Friday work". A heuristic; the letter module says more. */
export function aboutOf(instruction: string): string | null {
  const m = /\b(?:about|regarding|re:?) (.+)$/i.exec(instruction);
  if (!m) return null;
  const topic = m[1]!
    .split(
      /[,;:.!?](?:\s|$)| (?:and (?:ask|say|tell|that|whether|if)|because|so that|saying|asking|but|to (?:ask|say|see)|before|if) /i,
    )[0]!
    .replace(/^(?:the|our|my) /i, "")
    .trim();
  return topic ? capitalize(clip(topic, 60)) : null;
}

/** Reads one line. It never throws and never acts: `planCommand` turns the intent into something to confirm. */
export function parseCommand(input: string, ctx: CommandContext): Intent {
  const typed = input.replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
  const line = typed.replace(POLITE, "");
  const asked = line !== typed;
  const s = line
    .replace(/(?:,? please|, (?:thanks|thank you))[.!]*$/i, "")
    .replace(asked ? /[.!?]+$/ : /[.!]+$/, "");
  const lower = s.toLowerCase();
  const writing = !!ctx.open || !!ctx.letter;
  const find = (sentence: string, guess = false): Intent => ({ kind: "find", sentence, guess });
  if (!s) return find("", true);

  if (
    /^(?:undo|revert)(?: (?:that|this|it|the last (?:one|thing|action|change)))?$|^(?:take|put) (?:that|it) back$/.test(
      lower,
    )
  )
    return { kind: "undo" };
  const sending =
    /^(?:send|schedule)(?: (?:it|this|that|the (?:reply|letter|message|mail|email)))?(?: (.+))?$/i.exec(s);
  if (sending) {
    const later = sending[1] && !/^(?:it )?now$/i.test(sending[1]) ? sending[1] : null;
    const when = later && findWhen(later, ctx.now, ctx.timeZone);
    if (!later || (when && !when.rest)) return { kind: "send", at: when ? when.at : null };
  }
  const place = placeOf(s, ctx);
  if (place) return place;
  // Who is blocked stands in the settings.
  if (/^unblock\b/i.test(s)) return { kind: "navigate", to: "settings", label: null };

  // "don't archive this" must never archive.
  if (/^(?:don't|do not|never|no need to|stop)\b/i.test(s))
    return writing && !ACT_WORD.test(s) ? { kind: "revise", instruction: s } : find(typed, true);
  if (
    writing &&
    /^(?:delete|remove|cut|drop|erase|clear|clean up|tidy up|fix|move|put|mark)\b/i.test(s) &&
    TEXT_PART.test(s)
  )
    return { kind: "revise", instruction: s };

  // One action at a time: "archive it and tell him thanks" archives, and hands back the rest.
  const more =
    /,? and (?:then )?(?=(?:tell|ask|thank|reply|write|archive|delete|trash|mark|label|snooze|star|remind|block|mute|unsubscribe|forward)\b)/i;
  const [head, rest] = [s.split(more)[0]!, s.split(more).slice(1).join(" and ") || null];
  const only = rest && !/^remind me\b/i.test(s) ? parseAct(head, ctx) : null;
  const action =
    only && only !== "refused"
      ? { ...only, rest: only.selection.open ? named(rest as string, ctx) : rest }
      : (parseRemind(s, ctx) ?? parseAct(s, ctx));
  if (action === "refused") return find(typed, true);
  if (action) return action;
  const two = parseTwo(s, ctx);
  if (two) return two;
  const passOn = parseForward(s, ctx);
  if (passOn) return passOn;

  const letter = parseWrite(s, ctx);
  if (letter) return letter;

  const search =
    /^(?:find(?: me)?|search(?: for)?|look (?:for|up)|show(?: me)?|list|get me|open|where(?:'s| is| are)|who|which|did|has|have|do i have|is there|are there|how many|any|read)\b/i;
  const question = /^(?:what(?! about\b)|when|how(?! about\b)|was|were|is|are|does|do)\b/i;
  /** Dictation drops question marks, and "when I'm back, I'll call" is something to write. */
  const plainly =
    /^(?:what (?:did|do|does|is|are|was|were|has|have|needs?|happened)|when (?:did|do|does|is|was)|does)\b/i;
  if (search.test(s) || plainly.test(s) || (question.test(s) && (!writing || /\?$/.test(typed))))
    return find(
      s.replace(/^(?:find(?: me)?|search(?: for)?|look (?:for|up)|show(?: me)?|list|get me|open) /i, ""),
    );
  // Printing is not something a reply can be changed into.
  if (writing && !/^(?:print|download)\b/i.test(s)) return { kind: "revise", instruction: s };
  return find(typed, true);
}

/** Verbs that only mail has. The others ("delete the file") can also be something to say to someone. */
const MAIL_VERB = /^(?:archive|snooze|star|unstar|label|tag|block|unsubscribe|mute|remind me|forward)\b/i;
const NEXT =
  /,? (?:and|then)(?: then| also| please)* (?=(?:archive|snooze|star|unstar|flag|label|tag|mark|move|put|delete|trash|bin|block|unsubscribe|mute|remind me|tell|ask|reply to|answer|write to)\b)/gi;

const HERE = /^(?:say|reply|answer|write)(?: back)?(?: with| that|:)? (?!to\b)(.+)$/i;
/** "reply yes" is nobody's once the conversation is archived, so it takes the name along: "tell Ravi yes". */
function named(rest: string, ctx: CommandContext): string {
  const said = HERE.exec(rest)?.[1];
  const [only, ...others] = ctx.open?.people ?? [];
  if (!said || !only || others.length > 0 || /\b(?:to|with) \p{Lu}/u.test(rest)) return rest;
  return `tell ${only.name || only.email} ${said}`;
}

/**
 * "Tell Tom yes and archive the contract" is two things, and the second is none of Tom's business. The action comes
 * back as the intent, because it waits for a yes, and the reply as its `rest`. "Tell Tom to sign it and archive the
 * emails" is one thing, asked of Tom; so is "tell Lena you will call and delete the file".
 */
function parseTwo(s: string, ctx: CommandContext): Intent | null {
  for (const m of s.matchAll(NEXT)) {
    const head = s.slice(0, m.index);
    const tail = s.slice(m.index + m[0].length);
    const here = named(head, ctx);
    if (here !== head) {
      const next = parseAct(tail, ctx);
      if (next && next !== "refused") return { ...next, rest: here };
    }
    const said = parseWrite(head, ctx);
    if (said?.kind !== "reply" && said?.kind !== "compose") continue;
    if (
      /^(?:ask them )?(?:please |not )?to /i.test(said.instruction) ||
      /^\S+ them to /i.test(said.instruction)
    )
      return null;
    const modal =
      /\b(I|we)?(?:'ll| (?:will|can|could|would|should|must|may|might|want to|need to|have to|am going to|are going to))\b(?! be\b)[^,.;]*$/i.exec(
        said.instruction,
      );
    // "you can sign it and archive the email" is about what they do.
    if (modal && !(modal[1] && MAIL_VERB.test(tail))) continue;
    const next = parseCommand(tail, ctx);
    // "tell Tom yes and tell Lena no": one after the other.
    if (next.kind === "reply" || next.kind === "compose") {
      const ref = next.kind === "compose" ? next.recipients[0] : next.to === "open" ? null : next.to;
      if (ctx.can?.has("then") && said.kind === "reply" && ref && ref.matches.length > 0)
        return { ...said, rest: tail };
      continue;
    }
    if (next.kind !== "act") continue;
    // "archive it" after a name is about the conversation with that person.
    const who = said.kind === "reply" ? (said.to === "open" ? [] : [said.to]) : [];
    const selection =
      next.selection.open && who.length > 0
        ? { ...NO_SELECTION, phrase: next.selection.phrase, people: who, limit: 1 }
        : next.selection;
    return { ...next, selection, rest: next.rest ? `${head} and ${next.rest}` : head };
  }
  return null;
}

/** "forward this to Lena", "forward the lease from Mara to Tomas and say thanks". */
function parseForward(s: string, ctx: CommandContext): Intent | null {
  const m = /^(?:forward|fwd|pass (?:this|it) on|send (?:this|it) on)\b ?(.*)$/i.exec(s);
  if (!m) return null;
  const words = m[1]!;
  const intent = (phrase: string, to: readonly PersonRef[], rest: string): Intent => ({
    kind: "forward",
    // The newest one is meant either way.
    what: parseSelection(phrase.replace(/\b(?:last|latest|newest|most recent) /i, ""), ctx),
    to,
    instruction: cleanInstruction(rest),
  });
  let unknown: Intent | null = null;
  for (const at of ` ${words}`.matchAll(/ to (?=\S)/gi)) {
    const phrase = words.slice(0, Math.max(0, at.index - 1)).trim();
    const read = readPeople(words.slice(at.index + at[0].length - 1), ctx.people, { loose: true });
    if (read.refs.length === 0) continue;
    if (read.refs.every((r) => r.matches.length > 0)) return intent(phrase, read.refs, read.rest);
    unknown ??= intent(phrase, read.refs, read.rest);
  }
  return unknown ?? intent(words, [], "");
}

function placeOf(s: string, ctx: CommandContext): Intent | null {
  const go = GO.exec(s);
  const name = (go?.[1] ?? s).toLowerCase();
  const label = ctx.labels.find((l) => l.name.toLowerCase() === name.replace(/ label$/, ""));
  if (go && label) return { kind: "navigate", to: "label", label };
  // "archive" and "everything" alone are not places; "go to the archive" is.
  const hit = PLACES.find(([to, re]) => re.test(name) && (go || to !== "all" || /mail|index/.test(name)));
  return hit ? { kind: "navigate", to: hit[0], label: null } : null;
}

/** "refused": the line names a mail action this command line does not do, or denies one. */
function parseAct(s: string, ctx: CommandContext): ActIntent | "refused" | null {
  const select = (phrase: string) =>
    /^(?:(?:my|the)(?: whole| entire)? )?inbox$/i.test(phrase.trim())
      ? { ...NO_SELECTION, phrase, everything: true }
      : parseSelection(phrase, ctx);
  /** Softer words ("clear", "put aside") act only on something that is clearly mail. */
  const soft = (phrase: string): Selection | null => {
    const sel = select(phrase);
    const mail = isResolved(sel) && sel.people.every((p) => p.matches.length > 0);
    return mail && !(sel.open && (ctx.open || ctx.letter)) ? sel : null;
  };
  const first = (...patterns: RegExp[]): RegExpExecArray | null => {
    for (const re of patterns) {
      const m = re.exec(s);
      if (m) return m;
    }
    return null;
  };

  const sender =
    /^(block|mute|unsubscribe)\b ?(?:me )?(?:from )?(.*)$/i.exec(s) ??
    /^(?:opt (?:me )?out (?:of|from)|(?:sign|take|get) me off)()(?: (.*))?$/i.exec(s);
  if (sender) {
    const verb = (sender[1]!.toLowerCase() || "unsubscribe") as "block" | "mute" | "unsubscribe";
    const phrase = (sender[2] ?? "")
      .replace(
        /^(?:(?:this|that|the) )?(?:sender|person|list|mailing list|newsletter|address|guy|company)$/i,
        "this",
      )
      .replace(/^(?:him|her)$/i, "this")
      .replace(/^(?:all |any |the )?(?:mail|e-?mails?|messages) from /i, "from ");
    const sel =
      !ctx.open || !/^them$/i.test(phrase) ? select(phrase) : { ...NO_SELECTION, phrase, open: true };
    // "block out Thursday afternoon" is something to write when there is something to write in.
    const mail = isResolved(sel) && sel.people.every((p) => p.matches.length > 0);
    return mail || verb === "unsubscribe" || !(ctx.open || ctx.letter) ? act(verb, sel) : null;
  }
  if (/\b(?:not|isn't) (?:spam|junk)\b/i.test(s)) return "refused";
  const junk = first(
    /^(?:report|mark|flag|move|send|put) (.*?) ?(?:as|to|in|into) (?:the )?(?:spam|junk)(?: folder)?$/i,
    /^(?:report|mark) (?:as )?(?:spam|junk):? ?(.*)$/i,
    /^spam (.+)$/i,
    /^((?:this|that|it))(?:'s| is) (?:spam|junk)$/i,
  );
  if (junk) return act("spam", select(junk[1]!));
  const bin = first(
    /^(?:permanently )?(?:delete|trash|bin|erase)\b ?(.*?)(?: (?:permanently|forever))?$/i,
    /^throw (?:away|out) (.+)$/i,
    /^throw (.+?) (?:away|out)$/i,
    /^(?:move|put|send) (.+?) (?:to|in|into) (?:the |my )?(?:trash|bin|rubbish)$/i,
  );
  if (bin) return act("trash", select(bin[1]!));

  const mark = /^(?:mark|set) (.*?) ?(?:as )?(read|unread|seen|unseen)$/i.exec(s);
  if (mark) return act(/^un/i.test(mark[2]!) ? "unread" : "read", select(mark[1]!));
  // "mark as read everything from Lena"
  const marked = /^(?:mark|set) (?:as )?(read|unread|seen|unseen) (.+)$/i.exec(s);
  if (marked) return act(/^un/i.test(marked[1]!) ? "unread" : "read", select(marked[2]!));
  const done = first(/^(?:mark|set) (.*?) ?(?:as )?done$/i, /^(?:(?:i'm |we're )?done(?: with (.+))?)$/i);
  if (done) return act("archive", select(done[1] ?? ""));

  const unstar = first(/^unstar\b ?(.*)$/i, /^remove the stars? ?(?:from )?(.*)$/i);
  if (unstar) return act("unstar", select(unstar[1]!));
  const star = first(
    /^(?:star|flag)\b ?(.*)$/i,
    /^(?:add|put) a star (?:to|on) (.+)$/i,
    /^mark (.*?) ?(?:as )?starred$/i,
  );
  if (star) return act("star", select(star[1]!));

  if (/^(?:label|tag)$/i.test(s)) return act("label", select(""));
  const label = parseLabel(s, ctx);
  if (label) return act("label", select(label.what), { label: label.label });

  const archive = first(
    /^(?:archive|file away)\b ?(.*)$/i,
    /^(?:move|put|send) (.+?) (?:to|in|into) (?:the |my )?archive$/i,
  );
  if (archive) return act("archive", select(archive[1]!));

  const later = first(
    /^(?:snooze)\b ?(.*)$/i,
    /^()(?:(?:do|answer|handle) (?:this|it) )?(?:later|not now)$/i,
  );
  if (later) {
    const when = findWhen(later[1]!, ctx.now, ctx.timeZone);
    return act(
      "snooze",
      select(when?.rest ?? later[1]!.replace(/ (?:for later|until|till)$| (?:until|till) .*$/i, "")),
      {
        until: when?.at ?? null,
      },
    );
  }
  const off = /^(?:put off|postpone|defer|delay|hide|put|push|bring) (.+)$/i.exec(s);
  if (off) {
    const when = findWhen(off[1]!, ctx.now, ctx.timeZone);
    const particle = /^(?:put|push|bring) /i.test(s) && !/^put off /i.test(s);
    const what = (when?.rest ?? off[1]!).replace(/ (?:off|back)$/i, "");
    if (!particle || what !== (when?.rest ?? off[1]!)) {
      const sel = select(what);
      const known = isResolved(sel) && sel.people.every((p) => p.matches.length > 0);
      if (known && (when || !particle)) return act("snooze", sel, { until: when?.at ?? null });
    }
  }

  const tidy = first(
    /^(?:clear(?: out| away| up)?|clean (?:up|out)|sweep(?: up| away)?|tidy(?: up| away)?|get rid of|remove|dismiss) (.+?)(?: (?:from|out of) (?:my |the )?inbox)?$/i,
    /^(?:clear|sweep|tidy) (.+?) (?:away|out|up)$/i,
  );
  const tidied = tidy && soft(tidy[1]!);
  if (tidied) return act("archive", tidied);
  const aside = first(/^(?:set aside|put away) (.+)$/i, /^(?:set|put) (.+?) (?:aside|away)$/i);
  if (aside) {
    const sel = select(aside[1]!);
    if (isResolved(sel)) return act("archive", sel);
  }
  return null;
}

function parseLabel(
  s: string,
  ctx: CommandContext,
): { what: string; label: NonNullable<ActIntent["label"]> } | null {
  const named = (name: string) => {
    const wanted = name
      .replace(/^(?:the )?(?:label )?["“]?/i, "")
      .replace(/["”]?(?: label| folder)?$/i, "")
      .toLowerCase();
    return ctx.labels.find((l) => l.name.toLowerCase() === wanted) ?? null;
  };
  const known = (l: CommandLabel) => ({ id: l._id, name: l.name });
  const label = (name: string) => {
    const l = named(name);
    return l ? known(l) : { id: null, name: name.replace(/^["“]|["”]$/g, "") };
  };
  let m = /^(?:label|tag)(?: (.+?))? (?:as|with) (.+)$/i.exec(s);
  if (m) return { what: m[1] ?? "", label: label(m[2]!) };
  m = /^(?:add|apply|put) (?:the |a )?label (.+?) (?:to|on) (.+)$/i.exec(s);
  if (m) return { what: m[2]!, label: label(m[1]!) };
  m = /^(?:add|apply|put) (?:the )?(.+?) label (?:to|on) (.+)$/i.exec(s);
  if (m) return { what: m[2]!, label: label(m[1]!) };
  // Without the word "label", only a label that exists counts: "put the receipts in Taxes".
  m = /^(?:put|move|file|sort) (.+?) (?:in|into|to|under) (.+)$/i.exec(s);
  const target = m && named(m[2]!);
  if (m && target) return { what: m[1]!, label: known(target) };
  m = /^(?:label|tag) (.+)$/i.exec(s);
  if (!m) return null;
  const words = m[1]!.split(" ");
  for (let i = 0; i < words.length; i++) {
    const l = named(words.slice(i).join(" "));
    if (l) return { what: words.slice(0, i).join(" "), label: known(l) };
  }
  const last = words[words.length - 1]!;
  return words.length > 1 && /^\p{Lu}/u.test(last)
    ? { what: words.slice(0, -1).join(" "), label: { id: null, name: last } }
    : null;
}

function parseRemind(s: string, ctx: CommandContext): ActIntent | null {
  const prefixed = /^(.+?),? remind me\b ?(.*)$/i.exec(s);
  const lead = prefixed ? findWhen(prefixed[1]!, ctx.now, ctx.timeZone) : null;
  const body = lead && !lead.rest ? prefixed![2]! : (/^remind me\b ?(.*)$/i.exec(s)?.[1] ?? null);
  if (body === null) return null;
  const when = lead && !lead.rest ? { rest: body, at: lead.at } : findWhen(body, ctx.now, ctx.timeZone);
  const until = when?.at ?? null;
  const topic = /^(?:again )?(?:about|of)\b/i.test(when?.rest ?? body);
  const rest = (when?.rest ?? body).replace(/^(?:again )?(?:about|of|to|that|when|if)\b ?/i, "").trim();
  const what =
    /^(?:reply to|answer|respond to|get back to|write(?: back)? to|call|ask|email|mail)\b ?(.*)$/i.exec(rest);
  const selection = parseSelection(what?.[1] ?? rest, ctx);
  const note =
    selection.open || /\b(?:doesn't|don't|does not|hasn't|nobody|no one)\b/i.test(rest) ? null : rest;
  if (isResolved(selection)) return act("remind", selection, { until, note });
  const named = { ...NO_SELECTION, phrase: rest };
  const person = readPeople(what?.[1] ?? rest, ctx.people).refs.filter((r) => r.matches.length > 0);
  if (person.length > 0) return act("remind", { ...named, people: person }, { until, note });
  // "remind me to pay the rent" with a conversation open is about that conversation.
  return act("remind", ctx.open && !topic ? { ...named, open: true } : selection, { until, note });
}

const PRONOUN = /^(?:him|her|them|back|everyone|all)\b[,:]? ?/i;

/** Replies and new messages. */
function parseWrite(s: string, ctx: CommandContext): Intent | null {
  const inOpen = (ref: PersonRef) =>
    !!ctx.open &&
    (matchPeople(ref.text, ctx.open.people).length === 1 ||
      ref.matches.some((m) => ctx.open!.people.some((p) => p.email.toLowerCase() === m.email.toLowerCase())));
  const reply = (refs: readonly PersonRef[], instruction: string): Intent => {
    const [ref, ...also] = refs;
    if (!ref || refs.every(inOpen)) return { kind: "reply", to: "open", instruction };
    return { kind: "reply", to: ref, ...(also.length > 0 && { also }), instruction };
  };
  const compose = (recipients: readonly PersonRef[], instruction: string): Intent => ({
    kind: "compose",
    recipients,
    instruction,
    subjectHint: aboutOf(instruction),
  });

  // "reply yes", "reply to Ravi: yes", "answer Lena that…", "get back to Mara and say…"
  const answer = /^(?:reply|respond|answer|(?:write|get) back)(?: all| to all)?(?: to)?\b[,:]? ?(.*)$/i.exec(
    s,
  );
  if (answer) {
    const rest = answer[1]!;
    const pronoun = PRONOUN.exec(rest);
    if (pronoun) return reply([], cleanInstruction(rest.slice(pronoun[0].length)));
    const read = readPeople(rest, ctx.people, { loose: /^\S+ (?:back )?to /i.test(s) });
    // "reply Yes" is an answer, not a person called Yes.
    const people = /^\S+ (?:back )?to /i.test(s) || read.refs.every((r) => r.matches.length > 0);
    return people ? reply(read.refs, cleanInstruction(read.rest)) : reply([], cleanInstruction(rest));
  }

  // "tell Ravi yes", "ask Lena whether…", "thank Aiko for…", "let Mara know that…", "remind Lena about…"
  const say =
    /^(tell|ask|thank|let|inform|remind|congratulate|invite|wish|apologi[sz]e to|say to) (.+)$/i.exec(s);
  if (say) {
    const verb = say[1]!.toLowerCase();
    const pronoun = PRONOUN.exec(say[2]!);
    const read = pronoun
      ? { refs: [], rest: say[2]!.slice(pronoun[0].length) }
      : readPeople(say[2]!, ctx.people, { loose: verb === "tell" || verb === "let" });
    // "ask for a new date" names nobody: it says how to change the open reply.
    if (pronoun || read.refs.length > 0) {
      // An invitation starts something new; it does not answer whatever they wrote last.
      if ((verb === "invite" || verb === "wish") && !pronoun && !read.refs.every(inOpen))
        return compose(read.refs, `${verb} them ${read.rest}`.trim());
      const rest = verb === "let" ? read.rest.replace(/^know ?/i, "") : read.rest;
      const instruction =
        verb === "tell" || verb === "let" || verb === "inform" || verb === "say to"
          ? /^to /i.test(rest)
            ? `ask them ${rest}`
            : cleanInstruction(rest)
          : verb.startsWith("apologi")
            ? `apologise ${rest}`.trim()
            : `${verb} them ${rest}`.trim();
      return reply(read.refs, instruction);
    }
  }
  // "introduce Noah to Lena" goes to both.
  const intro = /^introduce (.+?) (?:to|and|with) (.+)$/i.exec(s);
  if (intro) {
    const both = [intro[1]!, intro[2]!].map((name) => readPeople(name, ctx.people));
    if (both.every((r) => r.refs.length > 0)) {
      const refs = both.flatMap((r) => r.refs);
      return compose(
        refs,
        `introduce ${refs.map((r) => r.text).join(" and ")} to each other${both[1]!.rest ? ` ${both[1]!.rest}` : ""}`,
      );
    }
  }
  const yes = /^(?:say )(.+?) to (.+)$/i.exec(s);
  if (yes) {
    // "say no to Mara's offer"
    const [, owner, thing] = /^(.+?)'s (.+)$/.exec(yes[2]!) ?? [];
    if (owner && matchPeople(owner, ctx.people).length > 0)
      return reply([{ text: owner, matches: matchPeople(owner, ctx.people) }], `${yes[1]} to their ${thing}`);
    const read = readPeople(yes[2]!, ctx.people);
    if (read.refs.length > 0 && read.refs.every((r) => r.matches.length > 0))
      return reply(read.refs, [yes[1]!, read.rest].filter(Boolean).join(" "));
  }

  // "write to Tomas about…", "email Tomas…", "send Tomas a note…", "write a thank you note to Aiko for…"
  if (
    /^(?:write|compose|new|(?:a )?new (?:message|mail|email|letter)|(?:write|compose|start|create) (?:a |an )?(?:new )?(?:message|mail|email|letter))$/i.test(
      s,
    )
  )
    return compose([], "");
  const kind =
    /^(?:write|draft|compose|send|start|create)(?: me)? (?:a |an |another )?((?:[\p{L}'-]+ ){0,5}?)(e-?mail|mail|message|note|letter|line|reply|card|invitation) to (.+)$/iu.exec(
      s,
    ) ?? /^()(?:a )?new (e-?mail|mail|message|letter) to (.+)$/i.exec(s);
  if (kind) {
    const read = readPeople(kind[3]!, ctx.people, { loose: true });
    const sort = kind[1]!.replace(/\b(?:new|short|quick)\b ?/gi, "").trim();
    if (read.refs.length > 0)
      return compose(
        read.refs,
        [sort && `${sort} ${kind[2]}`, cleanInstruction(read.rest)].filter(Boolean).join(" "),
      );
  }
  const direct =
    /^(?:write|send|drop|shoot) (.+?) (?:a |an )((?:[\p{L}'-]+ ){0,3}?)(e-?mail|mail|message|note|letter|line|invitation|card|reminder)\b ?(.*)$/iu.exec(
      s,
    );
  if (direct) {
    const read = readPeople(direct[1]!, ctx.people, { loose: true });
    const sort = direct[2]!.replace(/\b(?:new|short|quick)\b ?/gi, "").trim();
    if (read.refs.length > 0 && !read.rest)
      return compose(
        read.refs,
        [sort && `${sort} ${direct[3]}`, cleanInstruction(direct[4]!)].filter(Boolean).join(" "),
      );
  }
  const to = /^(?:write|draft|compose|e-?mail|mail|message|text|ping|contact)( to)? (.+)$/i.exec(s);
  if (to) {
    const read = readPeople(to[2]!, ctx.people, { loose: !!to[1] });
    if (read.refs.length > 0) return compose(read.refs, cleanInstruction(read.rest));
    // "write that I'm away Friday": a change to what is open, otherwise a letter without a recipient yet.
    if (!ctx.open && !ctx.letter && /^(?:write|draft|compose)/i.test(s))
      return compose([], cleanInstruction(to[2]!));
  }
  return null;
}
