// The `write` feature of the showcase: a reply or a new letter from an instruction. The conversations bring their
// own answers for what people usually ask (yes, no, after a date, a call); everything else is built from the
// instruction itself, so the text never promises more than the person said.
import { type Conversation, type ReplyKind, SHOWCASE_NOW } from "./dsl.ts";
import {
  capital,
  clause,
  compose,
  correspondent,
  type Draft,
  dayIn,
  formal,
  greet,
  greetingFor,
  insert,
  isGerman,
  onDay,
  parse,
  question,
  say,
  sentences,
  shorten,
  signOffFor,
  swapWhen,
  timeIn,
  warm,
} from "./letter.ts";
import { WHO } from "./notes.ts";
import { PEOPLE, type PersonKey } from "./people.ts";

export interface WriteRequest {
  instruction: string;
  /** The text on the sheet, or "". */
  draft: string;
  /** The conversation being answered; null for a new letter, undefined for one the showcase did not write. */
  thread: Conversation | null | undefined;
  /** The other person of an unknown thread, and whether their message is the newest. */
  them?: { name: string; wroteLast: boolean } | null;
  /** For a new letter: first the people it goes to. */
  to?: readonly { name: string; email: string }[];
  /** "Sami Brandt"; "" when the profile has no name. */
  name: string;
  now?: number;
}

const firstOf = (name: string) => name.trim().split(/\s+/)[0] ?? "";
const norm = (s: string) => s.replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();

/** What an instruction asks for, taken apart. `rest` is what no rule recognised. */
interface Wish {
  shorter: boolean;
  warmer: boolean;
  formal: boolean;
  german: boolean;
  kind: ReplyKind | null;
  call: boolean;
  time: boolean;
  askBack: boolean;
  after: string | null;
  asks: string[];
  adds: string[];
  thanks: string | null;
  swap: boolean;
  drop: string | null;
  replace: [string, string] | null;
  polish: boolean;
  rest: string;
}

const SAYS =
  /(?:^|[,;.] ?|\b(?:and|but|also|please) )*\b(?:add|mention|include|say|tell (?:him|her|them)|let (?:him|her|them) know|note|write|explain|point out)(?: also)?(?: that)?\b:? (?!yes\b|no\b)(.+?)(?=[,;.] (?:and |but )?(?:ask|make|keep|thank|also (?:ask|add))\b| and (?:ask|make|keep|thank)\b|$)/gi;
const ASKS =
  /(?:^|[,;.] ?|\b(?:and|but|also|please|just) )*\b(?:ask|check|find out)\b (.+?)(?=[,;.] (?:and |but )?(?:add|say|tell|make|keep|thank|mention)\b| and (?:add|say|tell|make|keep|thank|mention)\b|$)/gi;

/** `answers`: the instruction may say yes or no to a letter. A new letter has nothing to agree to. */
export function readWish(instruction: string, now: number, answers = true): Wish {
  let s = toThem(norm(instruction)).replace(/[.!]+$/, "");
  const take = (re: RegExp): boolean => {
    const hit = re.test(s);
    re.lastIndex = 0;
    if (hit) s = s.replace(re, " ").replace(/\s+/g, " ").trim();
    return hit;
  };
  const wish: Wish = {
    shorter: false,
    warmer: false,
    formal: false,
    german: false,
    kind: null,
    call: false,
    time: false,
    askBack: false,
    after: null,
    asks: [],
    adds: [],
    thanks: null,
    swap: false,
    drop: null,
    replace: null,
    polish: false,
    rest: "",
  };

  const swapped = /\b(?:replace|change) ["“]?(.+?)["”]? (?:with|to|by) ["“]?(.+?)["”]?$/i.exec(s);
  if (swapped) {
    wish.replace = [swapped[1]!, swapped[2]!];
    return wish;
  }
  const dropped =
    /\b(?:remove|drop|delete|leave out|take out|without|skip|don't mention)\b (?:the )?(?:part |bit |sentence |line )?(?:about |with |on )?(?:the )?(.+)$/i.exec(
      s,
    );
  if (dropped) {
    wish.drop = dropped[1]!;
    return wish;
  }

  wish.german = take(
    /\b(?:(?:write|answer|reply|say it|translate)(?: it| this)? )?(?:in|into|to|auf) (?:german|deutsch)\b/gi,
  );
  wish.call = take(
    /\b(?:(?:and |but |also )?(?:ask|suggest|propose|offer|request|say|set up)(?: (?:him|her|them))?(?: for| to have| to set up| we have| we do| to)? )?(?:a |have a |do a )?(?:(?:quick |short |phone |video )*call(?: instead| first)?(?! (?:it|him|her|them|the|you|me)\b)|to (?:talk|speak)(?: on the phone| instead)?|(?:talk|speak) on the phone)\b/gi,
  );
  wish.time = take(
    /\b(?:(?:ask|buy|need|get|request)(?: (?:him|her|them|me|us))?(?: for)?(?: some| a bit| a little)? (?:more )?time(?: to (?:think|decide)(?: about it)?)?|(?:i |let me |i'll |i want to |i need to )?(?:think about it|sleep on it|decide later)|not sure yet|get back to (?:him|her|them)(?: later)?)\b/gi,
  );
  wish.askBack = take(
    /\b(?:ask|answer|reply)(?: (?:him|her|them))? (?:with )?a question(?: back| first)?\b/gi,
  );

  const tone =
    "(?:(?:and|but|also|please|then|just|a bit|a little|much|even|more|make (?:it|this|that)|keep (?:it|this|that)|sound|be|say it|write it|in a|in) )*";
  wish.shorter = take(
    new RegExp(
      `${tone}\\b(?:shorter|shorten(?: it| this)?|short|brief(?:er|ly)?|concise(?:ly)?|tighter|less wordy|cut it down|to the point|one sentence|two sentences|fewer words)\\b`,
      "gi",
    ),
  );
  wish.warmer = take(
    new RegExp(
      `${tone}\\b(?:warm(?:er|ly)?|friendl(?:y|ier)|kinder|kind|nicer|nice|personal|softer|gentler|less (?:formal|cold|stiff)|casual|relaxed|cheerful|funnier|happier)\\b(?: tone)?`,
      "gi",
    ),
  );
  wish.formal = take(
    new RegExp(
      `${tone}\\b(?:formal(?:ly)?|polite(?:r|ly)?|professional(?:ly)?|businesslike|serious)\\b(?: tone)?`,
      "gi",
    ),
  );
  wish.polish = take(
    /\b(?:make it better|improve(?: it| this)?|polish(?: it| this)?|fix (?:the )?(?:typos|grammar|spelling)|proofread|rewrite(?: it| this)?|try again|(?:say it|again) differently|another version)\b/gi,
  );

  if (take(/\b(?:just )?say (?:thanks|thank you)$/i)) wish.thanks = "";
  s = s.replace(SAYS, (_, what: string) => {
    wish.adds.push(what.trim());
    return " ";
  });
  s = s.replace(ASKS, (_, what: string) => {
    wish.asks.push(what.trim());
    return " ";
  });
  const thanks = /\bthank(?:s| you)?(?: (?:him|her|them))?(?: for (.+))?$/i.exec(s);
  if (thanks && wish.thanks === null) {
    wish.thanks = thanks[1]?.trim() ?? "";
    s = s.slice(0, thanks.index);
  }

  s = s.replace(/\s+/g, " ").trim();
  const after = /\b(?:but |only |just |not (?:before|until) |after |from )+(?:the )?.+$/i.exec(s);
  if (after && /\b(?:after|not before|not until|from)\b/i.test(after[0])) {
    wish.after = dayIn(after[0], now);
    if (wish.after) s = s.slice(0, after.index).trim();
  }
  if (!answers) wish.kind = null;
  else if (
    take(
      /^(?:no|nope)\b(?: (?:thanks|thank you))?|\b(?:decline|say no|refuse|reject|turn (?:it|this|him|her|them) down|not interested|pass on (?:it|this)|cancel)\b(?: (?:it|this|politely|kindly|nicely|for now|the invitation))*/gi,
    )
  )
    wish.kind = "no";
  else if (
    take(
      /^(?:yes|yep|yeah|sure|ok|okay)\b|\b(?:accept|say yes|agree|confirm|approve|sounds good|works for me|count me in|i'm in|that's fine|go ahead)\b(?: (?:it|this|to it|to this|the invitation))*/gi,
    )
  )
    wish.kind = "yes";
  if (wish.after && !wish.kind) wish.kind = "yes";
  // "No, but politely" asks for tact, not for "Dear".
  if (wish.kind === "no" && !/\b(?:formal|professional|business)/i.test(instruction)) wish.formal = false;

  wish.swap =
    /\b(?:make it|move it|change it|instead|rather|better on|not \w+day)\b/i.test(s) &&
    !!(dayIn(s, now) ?? timeIn(s));
  wish.rest = s
    .replace(/^(?:[,;:.\s]|and\b|but\b|also\b|please\b|then\b|so\b)+/i, "")
    .replace(/(?:[,;.\s]|\band|\bbut|\bplease)+$/i, "")
    .replace(
      /^(?:(?:write|draft|send|give)(?: (?:me|him|her|them))?(?: (?:a|the|an))? ?(?:reply|answer|email|mail|message|letter|note)?(?: to (?:him|her|them|this|it))?|reply|answer|respond|make it|keep it)$/i,
      "",
    )
    .trim();
  return wish;
}

/** "ask Clara if" → "ask them if": the letter goes to Clara. */
const toThem = (s: string) =>
  s.replace(
    /\b(ask|tell|thank|remind|wish|let|congratulate) (?:the )?(\p{Lu}[\p{L}]+|landlord|accountant|team|others|everyone|everybody)\b/giu,
    (all, verb: string, who: string) =>
      /^(?:landlord|accountant|team|others|everyone|everybody)$/i.test(who) ||
      (/^\p{Lu}/u.test(who) && personIn(who))
        ? `${verb} them`
        : all,
  );

const REPLY_WORDS = /[^\p{L}\d]+/u;
const EMPTY_WORDS = new Set([
  "the",
  "a",
  "an",
  "to",
  "for",
  "her",
  "him",
  "them",
  "it",
  "on",
  "in",
  "and",
  "say",
  "ask",
  "yes",
  "no",
  "not",
  "of",
  "i",
  "my",
]);

/** The prepared reply an instruction names: "wait for the 18th", "keep the old wording". */
function named(c: Conversation, instruction: string): number | null {
  const words = new Set(
    instruction
      .toLowerCase()
      .split(REPLY_WORDS)
      .filter((w) => w && !EMPTY_WORDS.has(w)),
  );
  let best: { i: number; score: number } | null = null;
  for (const [i, r] of (c.brief.replies ?? []).entries()) {
    const label = r.label
      .toLowerCase()
      .split(REPLY_WORDS)
      .filter((w) => w && !EMPTY_WORDS.has(w));
    if (label.length === 0) continue;
    const hit = label.filter((w) => words.has(w));
    const score = hit.length / label.length + (hit.some((w) => /\d/.test(w)) ? 0.5 : 0);
    if (score >= 0.75 && (!best || score > best.score)) best = { i, score };
  }
  return best?.i ?? null;
}

export function letterFor(c: Conversation, words: string, name: string, short = false): string {
  return compose({
    greeting: greetingFor(c),
    paragraphs: say(words, short).split("\n\n"),
    close: signOffFor(c, name),
  });
}

/** The braces of a prepared reply are lost once it is on the sheet: find the reply again to shorten it well. */
function shorter(c: Conversation | null | undefined, d: Draft, name: string): Draft {
  const text = compose(d);
  const all = c ? [...(c.brief.replies ?? []).map((r) => r.say), ...Object.values(c.write ?? {})] : [];
  for (const words of all) {
    if (words && c && words.includes("{") && letterFor(c, words, name) === text)
      return parse(letterFor(c, words, name, true));
  }
  return shorten(d);
}

/** A statement that takes something back: added to a letter that says yes, it would contradict it. */
const LIMITS =
  /^(?:I|we)\b.*\b(?:only|not|cannot|but|instead|too|unfortunately|\w+n't)\b|^(?:I|we) (?:will|can) sign\b/i;

export function writeReply(r: WriteRequest): string {
  const now = r.now ?? SHOWCASE_NOW;
  const c = r.thread ?? null;
  const wish = readWish(r.instruction, now);
  const first = c?.brief.replies?.[0]?.say;
  // A change to a text that is not there yet is a change to the first reply.
  if (first && !r.draft.trim()) {
    const fills = first.includes("[time]") && wish.rest.length < 16 && timeIn(`at ${wish.rest}`);
    if (wish.shorter || wish.drop || wish.replace || fills)
      return writeReply({ ...r, draft: letterFor(c!, first, r.name) });
  }
  const answered = c ? c.letters.at(-1)!.from === "me" : r.them?.wroteLast === false;
  const frame = {
    greeting: c ? greetingFor(c) : r.them ? `Hi ${firstOf(r.them.name)},` : "Hello,",
    close: c ? signOffFor(c, r.name) : r.name ? `Best,\n${firstOf(r.name)}` : "",
  };
  const letter = (words: string): Draft => ({ ...frame, paragraphs: say(words).split("\n\n") });
  const reply = (kind: ReplyKind) => c?.brief.replies?.find((x) => x.kind === kind)?.say;
  const german = !!c && isGerman(c);

  let base: Draft | null = r.draft.trim() ? parse(r.draft) : null;
  const changes = !!base;
  let understood = wish.shorter || wish.warmer || wish.formal || wish.polish;
  // "no lunch" is not a no to the letter when the letter speaks of lunch.
  const without = /^(?:please )?no (\p{L}{4,})$/iu.exec(norm(r.instruction))?.[1]?.toLowerCase();
  if (base && without && r.draft.toLowerCase().includes(without)) {
    wish.kind = null;
    wish.rest = "";
    wish.drop = without;
  }

  // Which answer.
  const pick = c ? named(c, norm(r.instruction)) : null;
  let answer: string | null = null;
  if (german && (wish.kind || wish.call || wish.time || wish.askBack)) {
    answer = wish.call
      ? "Können wir das kurz am Telefon besprechen? Ich bin um [time] erreichbar."
      : wish.kind === "no"
        ? "Vielen Dank für Ihre Nachricht. Das ist mir im Moment leider nicht möglich."
        : wish.time
          ? "Vielen Dank für Ihre Nachricht. Ich melde mich in den nächsten Tagen."
          : "Vielen Dank für Ihre Nachricht. Das passt so für mich.";
  } else if (wish.german) {
    answer =
      c?.write?.german ??
      (answered
        ? "Darf ich kurz nachfragen, ob es hier schon etwas Neues gibt?"
        : "Vielen Dank für die Nachricht. Ich melde mich so bald wie möglich mit einer ausführlichen Antwort.");
  } else if (wish.after) {
    const own = c?.write?.after?.replace("<date>", wish.after);
    answer =
      own ?? `Yes, gladly. It only has to be after ${wish.after} on my side.\n\nWould that work for you?`;
  } else if (wish.call)
    answer =
      c?.write?.call ??
      "Could we talk about this on the phone rather than by mail? It is quicker that way. I am free at [time].";
  else if (wish.askBack)
    answer = c?.write?.question ?? "Before I answer, I have one question: [your question]?";
  else if (wish.time)
    answer =
      c?.write?.time ??
      "Thank you for your message. I need a little more time for this and will come back to you by [day].";
  else if (pick !== null) answer = c!.brief.replies![pick]!.say;
  else if (wish.kind) {
    answer =
      reply(wish.kind) ??
      (wish.kind === "yes"
        ? answered
          ? "Yes, this still works for me."
          : "Yes, that works for me. Thank you for letting me know."
        : answered
          ? "I am sorry, I have to change my answer. This does not work for me after all."
          : "Thank you for your message. I am sorry, but I have to say no this time.");
  }
  if (answer !== null) {
    base = letter(answer);
    if (wish.german && !german && c)
      base = {
        ...base,
        greeting: germanGreeting(c),
        close: r.name ? `${c.signOff ? "" : "Liebe Grüsse\n"}${firstOf(r.name)}` : "Liebe Grüsse",
      };
    understood = true;
  }

  // Nothing on the sheet yet and no decision named: what was said is the letter.
  let own = [...wish.adds, ...(answer === null && wish.rest && !wish.swap ? [wish.rest] : [])]
    .map(clause)
    .filter(Boolean);
  const asked = wish.asks.map(question);
  const thanks = wish.thanks === null ? null : german ? "Vielen Dank." : thanksFor(wish.thanks);
  if (base && answer === null && !german && own.length > 0) {
    // "say 10:00 is good" fills in the time, and "I can come at eleven" moves the one that is there.
    const line = own.join(" ");
    const moved =
      timeIn(line) && (/\[time\]/.test(r.draft) || /\b(?:come|be there|arrive|make it) at\b/i.test(line))
        ? swapAll(base, line, now)
        : base;
    if (compose(moved) !== compose(base)) {
      base = moved;
      own = [];
      understood = true;
    } else if (own.some((x) => LIMITS.test(x))) base = null;
  }
  if (!base) {
    if (german && own.length + asked.length > 0)
      return compose(
        letter(
          asked.length > 0
            ? "Vielen Dank für Ihre Nachricht. Ich habe noch eine kurze Frage dazu: [Ihre Frage]"
            : "Vielen Dank für Ihre Nachricht. [Ihre Antwort]",
        ),
      );
    const thankful =
      wish.thanks === "" &&
      own.length + asked.length === 0 &&
      c?.brief.replies?.find((x) => /thank|well done/i.test(x.label));
    if (thankful) return finish(letter(thankful.say));
    if (own.length + asked.length > 0 || thanks) {
      base = {
        ...frame,
        paragraphs: [
          [thanks ?? (answered ? "" : openingOf(c)), ...own].filter(Boolean).join(" "),
          ...asked,
        ].filter(Boolean),
      };
      return finish(base);
    }
    base = letter(
      c?.brief.replies?.[0]?.say ??
        (answered
          ? german
            ? "Darf ich kurz nachfragen, ob es hier schon etwas Neues gibt?"
            : "A short question about this: is there any news on your side?"
          : german
            ? "Vielen Dank für Ihre Nachricht. Ich melde mich so bald wie möglich."
            : "Thank you for your message. I will read it properly and come back to you."),
    );
    if (wish.swap) base = swapAll(base, wish.rest, now);
    return finish(base);
  }

  // Changes to what is there.
  if (wish.shorter) base = shorter(c, base, r.name);
  if (wish.replace) {
    const [from, to] = wish.replace;
    const text = compose(base);
    // "the 13th" is "13 January" in the letter.
    const date = dayIn(from, now);
    const day = dayIn(to, now);
    if (date && day && text.includes(date)) return text.replace(date, day);
    const at = text.toLowerCase().indexOf(from.toLowerCase());
    if (at >= 0) return `${text.slice(0, at)}${to}${text.slice(at + from.length)}`;
    const moved = swapWhen(text, to, now);
    return moved === text ? compose(insert(base, clause(to))) : moved;
  }
  if (wish.drop) {
    const words = wish.drop
      .toLowerCase()
      .split(REPLY_WORDS)
      .filter((w) => w.length > 2 && !EMPTY_WORDS.has(w));
    const about = (x: string) => words.some((w) => x.toLowerCase().includes(w));
    const paragraphs = base.paragraphs
      .map((p) =>
        sentences(p)
          // What follows the sentence that opens a paragraph belongs to it.
          .filter((x, _, all) => !about(x) && (base!.paragraphs.length === 1 || !about(all[0]!)))
          .join(" "),
      )
      .filter(Boolean);
    return compose(paragraphs.length > 0 ? { ...base, paragraphs } : shorten(base));
  }
  if (
    wish.swap ||
    (wish.rest && /^(?:at |around |say )?[\w: ]{1,12}$/i.test(wish.rest) && timeIn(`at ${wish.rest}`))
  ) {
    const moved = swapAll(base, /\bat\b/.test(wish.rest) ? wish.rest : `at ${wish.rest}`, now);
    if (compose(moved) !== compose(base)) {
      base = moved;
      understood = true;
      own.length = 0;
    }
  }
  if (thanks)
    base = {
      ...base,
      paragraphs: [
        /^thank/i.test(base.paragraphs[0] ?? "")
          ? base.paragraphs[0]!
          : `${thanks} ${base.paragraphs[0] ?? ""}`.trim(),
        ...base.paragraphs.slice(1),
      ],
    };
  for (const s of own)
    if (!understood || wish.adds.length > 0 || s.split(" ").length > 3) base = insert(base, s);
  for (const s of asked) base = insert(base, s);
  return finish(base);

  function finish(d: Draft): string {
    let out = d;
    if (wish.shorter && !base) out = shorter(c, out, r.name);
    if (/\b(?:typos|grammar|spelling|proofread)\b/i.test(r.instruction)) return compose(out);
    if (wish.polish && changes && !wish.shorter && !wish.warmer && !wish.formal)
      out = another(c, out) ?? shorten(out);
    if (wish.warmer) out = warm(out, !answered);
    if (wish.formal) out = formal(out, r.name);
    return compose(out);
  }
}

/** "Thank you for asking me." when the conversation's own replies begin like that. */
function openingOf(c: Conversation | null): string {
  for (const x of c?.brief.replies ?? []) {
    const start = /^Thank you for [\p{L} ]+?(?=[.,])/u.exec(x.say)?.[0];
    if (start) return `${start}.`;
  }
  return "Thank you for your message.";
}

/** "Say it differently": the next prepared reply of the same kind, else null. */
function another(c: Conversation | null, d: Draft): Draft | null {
  const replies = c?.brief.replies ?? [];
  const at = replies.findIndex((r) => say(r.say).split("\n\n")[0] === d.paragraphs[0]);
  const next = at < 0 ? undefined : replies.find((r, i) => i !== at && r.kind === replies[at]!.kind);
  return next ? { ...d, paragraphs: say(next.say).split("\n\n") } : null;
}

const swapAll = (d: Draft, instruction: string, now: number): Draft => {
  let done = false;
  return {
    ...d,
    paragraphs: d.paragraphs.map((p) => {
      if (done) return p;
      const next = swapWhen(p, instruction, now);
      done = next !== p;
      return next;
    }),
  };
};

function thanksFor(what: string): string {
  return what
    ? `Thank you for ${what.replace(/^(?:his|her|their)\b/i, "your").replace(/[.!]+$/, "")}.`
    : "Thank you very much.";
}

function germanGreeting(c: Conversation): string {
  const key = correspondent(c);
  if (/both/i.test(c.greeting ?? "")) return "Hallo zusammen";
  return key ? `Hallo ${firstOf(PEOPLE[key].name)}` : "Guten Tag";
}

// ───────────── new letters ─────────────

const personIn = (word: string): PersonKey | null => {
  const w = word.toLowerCase();
  const hit = Object.entries(PEOPLE).find(
    ([, p]) => p.name.toLowerCase() === w || firstOf(p.name).toLowerCase() === w,
  );
  return hit ? (hit[0] as PersonKey) : null;
};
const keyOf = (email: string) =>
  (Object.entries(PEOPLE).find(([, p]) => p.email === email.toLowerCase())?.[0] as PersonKey | undefined) ??
  null;

const INVOICES: Record<string, { to: PersonKey; line: string }> = {
  "2026-134": {
    to: "aiko",
    line: "This is a friendly question about invoice 2026-134 over CHF 12,400. It is due on 17 January, and I would like to be sure that it has reached the right desk.\n\nCould you tell me whether it is already scheduled for payment? If anything is missing on it, I will send you a new one the same day.",
  },
  "2026-131": {
    to: "daniel",
    line: "Invoice 2026-131 was paid on 22 December, thank you. Everything is settled from our side.",
  },
};

export function writeLetter(r: WriteRequest): string {
  const now = r.now ?? SHOWCASE_NOW;
  const text = norm(r.instruction);
  const people = toThem(text);
  // A letter that exists is changed like a reply.
  if (r.draft.trim()) return writeReply({ ...r, thread: undefined, them: null });

  const names = [...new Set(text.match(/\b\p{Lu}[\p{L}-]+\b/gu) ?? [])]
    .map(personIn)
    .filter((k): k is PersonKey => !!k);
  const to = r.to?.length ? r.to : names.slice(0, 1).map((k) => PEOPLE[k]);
  const keys = to.map((p) => keyOf(p.email));
  const friends =
    keys.length > 0 && keys.every((k) => k && ["mara", "ruth", "sofia", "kwame", "nils", "vera"].includes(k));
  const firsts = to.map((p) => firstOf(p.name || p.email.split("@")[0] || ""));
  const greeting =
    to.length === 0
      ? "Hello,"
      : to.length === 1
        ? keys[0]
          ? greet(keys[0]).replace("Guten Morgen Frau Lang", "Dear Ms Lang,")
          : `Hi ${capital(firsts[0]!)},`
        : to.length === 2
          ? `Hi ${firsts.map(capital).join(", hi ")},`
          : "Hi all,";
  const name = firstOf(r.name);
  const close = !name
    ? ""
    : friends
      ? name
      : keys[0] === "albrecht" || keys[0] === "petra"
        ? `Kind regards,\n${r.name}`
        : `Best,\n${name}`;
  const done = (d: Partial<Draft> & { paragraphs: string[] }) => {
    let out: Draft = { greeting, close, ...d };
    const wish = readWish(tones(text), now, false);
    if (wish.shorter) out = shorten(out);
    if (wish.warmer) out = warm(out, false);
    if (wish.formal) out = formal(out, r.name);
    return compose(out);
  };

  const day = dayIn(text, now);
  const time = timeIn(text);
  const when = [day && onDay(day), time && `at ${time}`].filter(Boolean).join(" ");
  const place = /\b(?:at|in) (?:the )?(\p{Lu}[\p{L}'-]+(?: \p{Lu}[\p{L}'-]+)*)/u.exec(text)?.[0];
  const where =
    place &&
    !/\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\b/.test(
      place,
    )
      ? ` ${place}`
      : "";

  const intro = /\bintroduc\w*\b|\bintro\b|\bconnect \w+ (?:with|to|and)\b/i.test(text);
  if (intro) {
    const pair = [...new Set([...names, ...keys.filter((k): k is PersonKey => !!k)])].slice(0, 2);
    if (pair.length === 2) {
      const [a, b] = pair.map((k) => firstOf(PEOPLE[k].name)) as [string, string];
      const line = (k: PersonKey, n: string) => `${n} ${WHO[k] ?? "is a friend of mine"}.`;
      return done({
        greeting: `Hi ${a}, hi ${b},`,
        paragraphs: [
          "I would like to introduce the two of you, because I think you will have a lot to talk about.",
          `${line(pair[0]!, a).slice(0, -1)}, and ${line(pair[1]!, b)}`,
          "I will leave the rest to you. A coffee in January would be a good start.",
        ],
      });
    }
    return done({
      paragraphs: [
        `I would like to introduce you to ${pair[0] ? firstOf(PEOPLE[pair[0]].name) : "[name]"}. I think you will have a lot to talk about.`,
        "Is it all right if I put the two of you in touch by mail?",
      ],
    });
  }

  if (/\binvoice|\bpayment reminder|\boutstanding|\boverdue/i.test(text)) {
    const number = /\b20\d\d-\d+\b/.exec(text)?.[0] ?? (keys.includes("aiko") ? "2026-134" : null);
    const known = number ? INVOICES[number] : undefined;
    if (known) return done({ paragraphs: known.line.split("\n\n") });
    return done({
      paragraphs: [
        `This is a friendly question about invoice ${number ?? "[invoice number]"}. I have not seen the payment yet, and I would like to be sure that the invoice has reached the right desk.`,
        "Could you tell me when we can expect it? If anything is missing on the invoice, I will send you a new one the same day.",
      ],
    });
  }

  // "dinner moves to eight", "the train leaves at 9:02, meet at the station": news, not a question.
  const news =
    /^(?:(?:tell|say|let)\b.*? )?(?:that )?(?:the |our |my )?[\p{L}]+(?: [\p{L}]+)? (?:moves|is|are|was|starts?|leaves?|begins?|has|will)\b/iu.test(
      people.replace(/^(?:tell|let) (?:him|her|them)(?: know)? ?/i, ""),
    );
  const meal = /\b(dinner|lunch|breakfast|brunch|coffee|drinks?|a walk)\b/i.exec(text)?.[1]?.toLowerCase();
  if (meal && !news && !/\b(?:thank|sorry|cancel)/i.test(text)) {
    if (/\b(?:mov(?:e|ing)|postpon\w+|reschedul\w+|shift|push)\b/i.test(text)) {
      const target = [day && onDay(day), time && `at ${time}`].filter(Boolean).join(" ");
      return done({
        paragraphs: [
          `Would it be all right to move our ${meal}? ${target ? `${capital([day, time && `at ${time}`].filter(Boolean).join(" "))} would work better for me.` : "It would work better for me on [new day]."}`,
          `I am sorry for the change. If that does not suit you, tell me what does, and I will arrange the rest.`,
        ],
      });
    }
    const thing =
      meal === "a walk"
        ? "go for a walk"
        : /^(?:coffee|drinks?)$/.test(meal)
          ? `have ${meal === "coffee" ? "a coffee" : "a drink"}`
          : `have ${meal}`;
    return done({
      paragraphs: [
        `Would you like to ${thing} with me${when ? ` ${when}` : " on [day]"}${where}? We have not had a quiet evening to talk for a while.`.replace(
          /a quiet evening to talk/,
          meal === "dinner" || /^drinks?$/.test(meal) ? "a quiet evening to talk" : "time for a proper talk",
        ),
        meal === "a walk"
          ? "If another day suits you better, tell me which one."
          : `If that does not suit you, tell me what does. I will book ${/^(?:coffee|drinks?)$/.test(meal) ? "us a corner" : "a table"} once I know.`,
      ],
    });
  }

  if (/\bbirthday\b/i.test(text))
    return done({
      paragraphs: [
        "Happy birthday. I hope the day is a good one, with cake and without any mail that needs an answer.",
        "I am looking forward to raising a glass with you soon.",
      ],
    });
  if (/\bcongratulat/i.test(text)) {
    const on = /\b(?:on|for) (.+)$/i.exec(text)?.[1]?.replace(/[.!]+$/, "");
    return done({
      paragraphs: [
        `Congratulations${on ? ` on ${on.replace(/^(?:his|her|their) /i, "your ")}` : ""}. That is very good news, and well deserved.`,
        "I would love to hear more about it when you have a moment.",
      ],
    });
  }
  if (
    /\b(?:merry christmas|happy new year|season'?s? greetings|christmas wishes|happy holidays)\b/i.test(text)
  )
    return done({
      paragraphs: [
        "Thank you for this year. It was a pleasure to work with you, and I mean the difficult weeks too.",
        "I wish you a calm Christmas and a good start into the new year.",
      ],
    });

  const cancelled = /\bcancel(?:ling)?\b (?:my |our |the )?(.+)$/i.exec(text)?.[1]?.replace(/[.!]+$/, "");
  if (cancelled)
    return done({
      paragraphs: [
        `I am sorry, but I have to cancel ${/^(?:dinner|lunch|breakfast|brunch|drinks|coffee)\b/i.test(cancelled) ? clause(cancelled).replace(/^One more thing: |\.$/g, "") : `our ${cancelled}`}.`,
        "Could we find another day? Tell me what suits you, and I will be there.",
      ],
    });

  const thank = /\bthank(?:s| you)?\b(?: \w+)??(?: for (.+))?$/i.exec(text);
  if (thank && !/\b(?:ask|tell)\b/i.test(text)) {
    const what = thank[1]?.replace(/[.!]+$/, "").replace(/^(?:his|her|their) /i, "your ");
    return done({
      paragraphs: [
        `Thank you for ${what ?? "your help"}. It means a lot to me, and I wanted you to know.`,
        "If there is anything I can do in return, please tell me.",
      ],
    });
  }
  if (/\b(?:running|be) (?:[\w-]+ ){0,4}late\b|\blate for\b/i.test(text)) {
    const mins = /\b(\d+|ten|fifteen|twenty|thirty) ?min/i.exec(text)?.[1];
    return done({
      paragraphs: [
        `I am running ${mins ? `about ${mins} minutes` : "a little"} late, I am sorry. Please start without me if you need to.`,
      ],
    });
  }
  if (/\b(?:apolog\w+|sorry)\b/i.test(text)) {
    if (/\blate (?:reply|answer|response)\b/i.test(text))
      return done({
        paragraphs: [
          "I am sorry for the late reply. The days before the break were full, and your message deserved better.",
          "[your answer]",
        ],
      });
    const why = /\b((?:for|about|that) .+)$/i.exec(text)?.[1]?.replace(/[.!]+$/, "");
    return done({
      paragraphs: [
        `I am sorry ${why ? why.replace(/\bi\b/g, "I") : "about this"}. That should not have happened.`,
        "Please tell me how I can put it right.",
      ],
    });
  }
  if (
    !news &&
    /\b(?:meet(?:ing)?|call|speak|talk|catch up)\b/i.test(text) &&
    !/\b(?:tell|say|let)\b/i.test(text)
  ) {
    const about = /\babout (.+?)(?= (?:on|at|next|tomorrow)\b|$)/i.exec(text)?.[1]?.replace(/[.!]+$/, "");
    const call = /\b(?:call|speak|talk|phone)\b/i.test(text);
    return done({
      paragraphs: [
        `Could we ${call ? "speak" : "meet"}${about ? ` about ${about}` : ""}${when ? ` ${when}` : " on [day] at [time]"}${where}? Half an hour should be enough.`,
        `If that does not suit you, please suggest another time, and I will make it work.`,
      ],
    });
  }

  const wish = readWish(
    people
      .replace(
        /^(?:write|send|draft|compose)(?: (?:an?|the))?(?: (?:e?mail|message|letter|note))?(?: to [\p{L} ]+?)?(?= (?:about|that|saying|asking|and)\b)(?: (?:about|that|saying|and))?/iu,
        "",
      )
      .replace(/^[^:]{0,40}\b(?:short|formal|brief|friendly|polite|warm)[^:]{0,20}: /i, "")
      .trim() || people,
    now,
    false,
  );
  if (wish.german)
    return done({
      greeting: firsts.length === 1 ? `Hallo ${capital(firsts[0]!)}` : "Hallo zusammen",
      paragraphs: ["[deine Nachricht]"],
      close: name ? (friends ? name : `Liebe Grüsse\n${name}`) : "",
    });
  const gratitude = wish.adds.find((x) => /^thank(?:s| you) for /i.test(x));
  if (gratitude) {
    wish.thanks = gratitude.replace(/^thank(?:s| you) for /i, "");
    wish.adds = wish.adds.filter((x) => x !== gratitude);
  }
  const said = [...wish.adds, ...(wish.rest ? [wish.rest.replace(/^about /i, "")] : [])];
  const topic = said.find((x) => clause(x).startsWith("One more thing:") || VERBLESS.test(x));
  const lines = said
    .map((x) => (x === topic ? `I am writing about ${x.replace(/^about /i, "")}. [your message]` : clause(x)))
    .filter(Boolean);
  const trouble = /\b(?:broken|problem|does not work|doesn't work|not working|missing|wrong|leak\w*)\b/i.test(
    lines.join(" "),
  );
  const asks = wish.asks.map(question);
  const thanked = wish.thanks === null ? "" : thanksFor(wish.thanks);
  const paragraphs = [[thanked, ...lines].filter(Boolean).join(" "), asks.join(" ")].filter(Boolean);
  const last =
    asks.length > 0
      ? "Thank you in advance."
      : trouble
        ? "Could you tell me what we can do about it, and by when?"
        : topic
          ? ""
          : /\bmove[sd]?\b/i.test(lines.join(" "))
            ? "I hope that still works for you."
            : "Tell me if you have any questions.";
  return done({
    paragraphs: paragraphs.length > 0 ? [...paragraphs, last].filter(Boolean) : ["[your message]"],
  });
}

/** A topic, not a statement: "the poster", "moving the kickoff". */
const VERBLESS =
  /^(?:the|our|my|a|an|moving|changing|planning|finishing|starting)\b(?!.*\b(?:is|are|was|were|will|can|could|has|have|needs?|should|leaves|starts|begins|ends|moves|opens|closes|works|arrives)\b)/i;

/** Only the words about tone, so that "lunch in a nice place" does not warm the letter. */
const tones = (s: string) =>
  /^([^:]{0,40}\b(?:short|formal|brief|friendly|polite|warm)[^:]{0,20}): /i.exec(s)?.[1] ??
  /(?:,|\band\b|\bbut\b|\bmake it\b|\bkeep it\b) ?((?:make it |keep it |more |very )?(?:short(?:er)?|brief|warm(?:er)?|friendly|formal|polite)\b.*)$/i.exec(
    s,
  )?.[1] ??
  "";
