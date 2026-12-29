// A letter as greeting, paragraphs and sign-off, and the changes an instruction can ask for: shorter, warmer, more
// formal, one more sentence, another day. Everything here works on any text, not only on the prepared replies.
import type { Conversation } from "./dsl.ts";
import { PEOPLE, type PersonKey, SENDERS } from "./people.ts";

export interface Draft {
  greeting: string;
  paragraphs: string[];
  /** The sign-off with the name, or "". */
  close: string;
}

const first = (name: string) => name.trim().split(/\s+/)[0] ?? "";
export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The person Sami would be answering. */
export function correspondent(c: Conversation): PersonKey | null {
  const them = [...c.letters].reverse().find((l) => l.from in PEOPLE);
  if (them) return them.from as PersonKey;
  const to = c.letters.at(-1)?.to?.find((k) => k !== "me");
  return (to as PersonKey | undefined) ?? null;
}

const FORMAL_NAMES: Partial<Record<PersonKey, string>> = {
  albrecht: "Dear Mr Albrecht,",
  petra: "Guten Morgen Frau Lang",
  clara: "Dear Clara,",
  daniel: "Dear Daniel,",
  vera: "Dear Vera,",
  ruth: "Hi Mum,",
};

export function greet(key: PersonKey): string {
  return FORMAL_NAMES[key] ?? `Hi ${first(PEOPLE[key].name)},`;
}

export function greetingFor(c: Conversation): string {
  if (c.greeting) return c.greeting;
  const key = correspondent(c);
  if (key) return greet(key);
  return c.letters.some((l) => l.from in SENDERS) ? "Hello," : "Hi,";
}

export function signOffFor(c: Conversation, name: string): string {
  if (!name) return "";
  if (c.signOff === "Sami Brandt") return `Kind regards,\n${name}`;
  if (isGerman(c)) return `Freundliche Grüsse\n${name}`;
  return c.signOff ? first(name) : `Best,\n${first(name)}`;
}

export const isGerman = (c: Conversation) => /^Guten /.test(c.letters[0]?.text ?? "");

/** The words of a prepared reply; `short` leaves out the sentences in braces. */
export function say(text: string, short = false): string {
  return (short ? text.replace(/\s*\{[^}]*\}/g, "") : text.replace(/[{}]/g, "")).trim();
}

export function compose(d: Draft): string {
  return [d.greeting, ...d.paragraphs, d.close].filter(Boolean).join("\n\n");
}

const GREETING =
  /^(?:hi|hello|hey|dear|good (?:morning|afternoon|evening)|guten|liebe[r]?|ciao|hallo)\b[^\n]{0,70}$/i;
const CLOSE =
  /^(?:best|best regards|kind regards|warm regards|regards|with warm regards|with best wishes|love|big hug|cheers|many thanks|sincerely|yours sincerely|freundliche gr(?:ü|u)(?:ss|ß)e|liebe gr(?:ü|u)(?:ss|ß)e|viele gr(?:ü|u)(?:ss|ß)e),?(?:\n[^\n]{1,60}){0,2}$/i;

export function parse(text: string): Draft {
  const blocks = text
    .replace(/\r\n?/g, "\n")
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);
  let greeting = "";
  let close = "";
  if (blocks.length > 1 && GREETING.test(blocks[0]!)) greeting = blocks.shift()!;
  else if (blocks[0]) {
    // "Hi Ravi,\nthank you …" in one block
    const [line, ...rest] = blocks[0].split("\n");
    if (rest.length > 0 && GREETING.test(line!) && /,$/.test(line!)) {
      greeting = line!;
      blocks[0] = rest.join("\n");
    }
  }
  const last = blocks.at(-1);
  if (
    last &&
    blocks.length > 1 &&
    (CLOSE.test(last) || /^[A-ZÄÖÜ][\p{L}-]+(?: [A-ZÄÖÜ][\p{L}-]+)?$/u.test(last))
  )
    close = blocks.pop()!;
  return { greeting, paragraphs: blocks, close };
}

export const sentences = (p: string): string[] =>
  p
    .match(/[^.!?]+(?:[.!?]+(?=\s|$)|$)(?:\s*)/g)
    ?.map((s) => s.trim())
    .filter(Boolean) ?? [p];

/** Half as long: questions, blanks and the first sentence of a paragraph stay. */
export function shorten(d: Draft): Draft {
  const paragraphs = d.paragraphs.flatMap((p, i) => {
    const all = sentences(p);
    const keep = all.filter((s, n) => (n === 0 && i < 2) || /\?$|\[[^\]]+\]/.test(s));
    return keep.length > 0 ? [keep.join(" ")] : [];
  });
  const kept = paragraphs.length > 0 ? paragraphs : d.paragraphs.slice(0, 1);
  // Two short paragraphs read as one.
  return { ...d, paragraphs: kept.join(" ").length < 220 ? [kept.join(" ")] : kept };
}

const WISHES = /\b(?:christmas|holidays?|break|natale|festtage|weekend|new year)\b/i;

/** `reply`: there is a letter from them to be glad about. */
export function warm(d: Draft, reply = true): Draft {
  const paragraphs = [...d.paragraphs];
  const text = paragraphs.join(" ");
  if (reply && !/^(?:thank|it is (?:so )?good|how nice|that is)/i.test(paragraphs[0] ?? ""))
    paragraphs.unshift("It is good to hear from you.");
  if (!WISHES.test(text)) paragraphs.push("I hope you have a few quiet days over Christmas.");
  else if (!/looking forward/i.test(text)) paragraphs.push("I am looking forward to seeing you soon.");
  const name = d.close.split("\n").at(-1) ?? "";
  return { ...d, paragraphs, close: d.close.includes("\n") ? `Warm regards,\n${name}` : d.close };
}

const PLAIN: readonly (readonly [RegExp, string])[] = [
  [/\bI'm\b/g, "I am"],
  [/\bI'll\b/g, "I will"],
  [/\bI'd\b/g, "I would"],
  [/\bI've\b/g, "I have"],
  [/\bcan't\b/g, "cannot"],
  [/\bdon't\b/g, "do not"],
  [/\bwon't\b/g, "will not"],
  [/\bit's\b/g, "it is"],
  [/\bIt's\b/g, "It is"],
  [/\bGreat, thank you/g, "Thank you"],
  [/\bOf course, /g, "Certainly, "],
  [/\bPerfect, /g, "Thank you, "],
  [/!/g, "."],
];

export function formal(d: Draft, name: string): Draft {
  const names = [...d.greeting.matchAll(/\b(?:hi|hello|hey|dear) ([A-Z][\p{L}-]+)/giu)].map((m) => m[1]!);
  const who = names.filter((n) => !/^(?:both|all|everyone|everybody)$/i.test(n));
  const greeting = who.length > 0 ? `${capital(who.map((n) => `dear ${n}`).join(", "))},` : "Good morning,";
  return {
    greeting: /^(?:Dear|Guten)/.test(d.greeting) ? d.greeting : greeting,
    paragraphs: d.paragraphs.map((p) => PLAIN.reduce((s, [from, to]) => s.replace(from, to), p)),
    close: name ? `Kind regards,\n${name}` : "Kind regards",
  };
}

/** Puts one more sentence in before the last paragraph, where a second thought belongs. */
export function insert(d: Draft, sentence: string): Draft {
  if (d.paragraphs.some((p) => p.includes(sentence))) return d;
  const at = d.paragraphs.length > 2 ? d.paragraphs.length - 1 : d.paragraphs.length;
  return { ...d, paragraphs: [...d.paragraphs.slice(0, at), sentence, ...d.paragraphs.slice(at)] };
}

// ───────────── from an instruction to a sentence ─────────────

const WEEKDAY = "monday|tuesday|wednesday|thursday|friday|saturday|sunday";
const MONTH = "january|february|march|april|may|june|july|august|september|october|november|december";
const MONTHS = MONTH.split("|").map(capital);

/** "monday" → "Monday", "i" → "I", contractions with an apostrophe. */
function tidy(s: string): string {
  return s
    .replace(/[’‘]/g, "'")
    .replace(/\bi\b(?!['.])/g, "I")
    .replace(/\bi'(m|ll|d|ve)\b/gi, (_, x: string) => `I'${x.toLowerCase()}`)
    .replace(/\bim\b/g, "I'm")
    .replace(/\bcant\b/gi, "can't")
    .replace(/\bdont\b/gi, "don't")
    .replace(new RegExp(`\\b(?:${WEEKDAY})s?\\b`, "gi"), capital)
    .replace(new RegExp(`\\b(?:${MONTH.replace("may|", "").replace("march|", "")})\\b`, "gi"), capital)
    .replace(
      new RegExp(`\\b(away|free|busy|out|off|back|here|available|travelling|leaving) (${WEEKDAY})\\b`, "gi"),
      "$1 on $2",
    )
    .replace(/\s+/g, " ")
    .trim();
}

const SINGULAR: Record<string, string> = {
  is: "are",
  was: "were",
  has: "have",
  does: "do",
  "isn't": "aren't",
  "hasn't": "haven't",
  "doesn't": "don't",
};

/** "he has the decks" → "you have the decks": the letter speaks to the person the instruction speaks about. */
function toYou(s: string): string {
  return s
    .replace(
      /\b(?:he|she|they) ((?:always|also|still|already|really|only) )?([\w']+)/gi,
      (_, adverb: string | undefined, verb: string) => {
        const v = verb.toLowerCase();
        const you =
          SINGULAR[v] ??
          (/^(?:\w{2,}[^s'])s$/.test(v) && !/^(?:always|perhaps)$/.test(v)
            ? v.replace(/(ch|sh|x)es$|s$/, "$1")
            : v);
        return `you ${adverb ?? ""}${you}`;
      },
    )
    .replace(/\bhimself|herself\b/gi, "yourself")
    .replace(/\b(?:his|their)\b/gi, "your")
    .replace(/\bher (?=[a-z]+)/gi, "your ")
    .replace(/\b(?:him|her|them)\b/gi, "you");
}

const VERB =
  /\b(?:am|is|are|was|were|will|can|can't|cannot|could|would|should|have|has|had|need|needs|want|wants|works?|do|does|did|don't|won't|may|might|must|love|hope|think|know|like|suits?|fits?|comes?|goes?|starts?|leaves?|leave|arrives?|moves?|agree|accept|prefer|wish|sent|send|paid|signed|finished|booked|\w+'(?:m|ll|re|ve|d|s))\b/i;

/** Turns "away friday" or "i can only do mornings" into a sentence for the letter. */
export function clause(raw: string): string {
  let s = tidy(raw.replace(/^(?:that|and|also|to say|please)\b[,:]? ?/gi, "").replace(/[\s.,;]+$/, ""));
  if (!s) return "";
  // "send her my love": you would not write "send you my love".
  const love =
    /^(?:send|give) (?:him|her|them) (?:my |our )?(love|best|regards|greetings|best wishes)$/i.exec(s);
  if (love) return `I am sending you my ${love[1]!.toLowerCase()}.`;
  s = toYou(s);
  if (/^wish you\b/i.test(s)) s = `I ${s.charAt(0).toLowerCase()}${s.slice(1)}`;
  if (
    /^(?:away|free|busy|out|off|sick|ill|late|back|on holiday|on leave|on the train|in (?:a )?(?:meeting|town)|travelling|working|happy|sorry|not sure)\b/i.test(
      s,
    )
  )
    s = `I am ${s.charAt(0).toLowerCase()}${s.slice(1)}`;
  else if (
    /^(?:can|can't|cannot|could|will|won't|would|need|have|want|prefer|like|agree|love|hope)\b/i.test(s)
  )
    s = `I ${s.charAt(0).toLowerCase()}${s.slice(1)}`;
  else if (!VERB.test(s)) s = `One more thing: ${s}`;
  const question =
    /^(?:can|could|would|will|is|are|do|does|when|what|how|where|who|which) (?:you|it|that|this|the)\b/i.test(
      s,
    );
  return `${capital(s)}${/[.!?]$/.test(s) ? "" : question ? "?" : "."}`;
}

/** "if he can send the decks" → "Can you send the decks?" */
export function question(raw: string): string {
  const s = tidy(raw.replace(/[\s.,;?]+$/, ""));
  const to = /^(?:them |him |her )?to (.+)$/i.exec(s);
  if (to) return `Could you ${toYou(to[1]!)}?`;
  const wanted = /^(?:them |him |her )?for (.+)$/i.exec(s);
  if (wanted) {
    const what = toYou(wanted[1]!);
    if (/\b(?:date|day|time|slot|week)\b/i.test(what) && /^(?:a|an|another)\b/i.test(what))
      return `Could you suggest ${what}?`;
    if (/^(?:the|his|her|their|your|more|details|some)\b/i.test(what)) return `Could you send me ${what}?`;
    return `Would ${what} be possible?`;
  }
  const whether = /^(?:them |him |her )?(?:if|whether) (.+)$/i.exec(s);
  if (whether) {
    const said = toYou(whether[1]!);
    const turned =
      /^(you|we|I|it|that|this|there) (can|could|would|will|are|is|have|has|should|may|do|does)\b ?(.*)$/i.exec(
        said,
      );
    if (turned) {
      const who = turned[1] === "I" ? "I" : turned[1]!.toLowerCase();
      return `${capital(turned[2]!.toLowerCase())} ${who} ${turned[3]}?`;
    }
    const plain = /^(you|we|I|they) (\w+)\b ?(.*)$/.exec(said);
    if (plain && !/^(?:am|were|was)$/.test(plain[2]!))
      return `Do ${plain[1]} ${plain[2]} ${plain[3]}`.trimEnd().concat("?");
    return `Could you tell me whether ${said}?`;
  }
  const wh = /^(?:them |him |her )?((?:when|what|how|where|who|which|why)\b.+)$/i.exec(s);
  if (wh) return `Could you tell me ${toYou(wh[1]!)}?`;
  const about = /^(?:them |him |her )?about (.+)$/i.exec(s);
  if (about) return `Could you tell me more about ${toYou(about[1]!)}?`;
  return `Could you tell me more about ${toYou(s)}?`;
}

/** The day an instruction names: "the 5th" → "5 January", "friday" → "Friday". `now` settles the month. */
export function dayIn(s: string, now: number): string | null {
  const t = s.toLowerCase();
  const dm = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?: of)? (${MONTH})\\b`).exec(t);
  if (dm) return `${Number(dm[1])} ${capital(dm[2]!)}`;
  const md = new RegExp(`\\b(${MONTH}) (?:the )?(\\d{1,2})(?:st|nd|rd|th)?\\b`).exec(t);
  if (md) return `${Number(md[2])} ${capital(md[1]!)}`;
  const nth = /\b(\d{1,2})(?:st|nd|rd|th)\b/.exec(t);
  if (nth) {
    const d = new Date(now + 3_600_000);
    const day = Number(nth[1]);
    const month = (d.getUTCMonth() + (day < d.getUTCDate() ? 1 : 0)) % 12;
    return `${day} ${MONTHS[month]}`;
  }
  const word = new RegExp(
    `\\b(next week|next month|new year|christmas|the holidays|tomorrow|tonight|today|(?:next )?(?:${WEEKDAY}))\\b`,
  ).exec(t);
  if (!word) return null;
  return word[1]!
    .replace(/new year/, "New Year")
    .replace(/christmas/, "Christmas")
    .replace(new RegExp(WEEKDAY), capital);
}

/** "on Saturday", "tomorrow", "on 5 January", "next week". */
export const onDay = (day: string): string =>
  /^(?:next|today|tomorrow|tonight|over|the)/.test(day) ? day : `on ${day}`;

const HOURS = "one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|noon|half past \\w+";
/** The time an instruction names: "at eight", "10:30", "7 pm". */
export function timeIn(s: string): string | null {
  const m = new RegExp(
    `\\b(\\d{1,2}[:.]\\d\\d(?: ?[ap]m)?|\\d{1,2}(?= o'?clock)|(?:${HOURS})(?= o'?clock)|\\d{1,2} ?[ap]m|(?<=(?:at|to|by|around|make it|time is|say) )(?:\\d{1,2}(?!\\d|st|nd|rd|th)|${HOURS}))\\b`,
    "i",
  ).exec(s);
  if (!m) return null;
  const t = m[1]!.toLowerCase().replace(".", ":");
  const pm = /^(\d{1,2})(?::(\d\d))? ?([ap])m$/.exec(t);
  if (pm) return `${(Number(pm[1]) % 12) + (pm[3] === "p" ? 12 : 0)}:${pm[2] ?? "00"}`;
  return /^\d{1,2}$/.test(t) ? `${t}:00` : t;
}

/** Another weekday, date or hour where the text already names one ("make it Sunday", "seven instead"). */
export function swapWhen(text: string, instruction: string, now: number): string {
  let out = text;
  const day = dayIn(instruction, now);
  const time = timeIn(instruction);
  if (time) {
    if (/\[[^\]]*time[^\]]*\]/i.test(out)) {
      out = out.replace(/\[[^\]]*time[^\]]*\]/i, time);
      if (text.startsWith("[")) out = capital(out);
    } else out = out.replace(new RegExp(`\\b(at )(\\d{1,2}:\\d\\d|${HOURS})\\b`, "i"), `$1${time}`);
  }
  if (day) {
    if (/\[[^\]]*(?:day|date)[^\]]*\]/i.test(out)) out = out.replace(/\[[^\]]*(?:day|date)[^\]]*\]/i, day);
    else
      out = out.replace(
        new RegExp(
          `\\b(?:on )?(?:(?:${WEEKDAY})(?:, | )?(?:the )?)?(?:\\d{1,2} (?:${MONTH})|(?:${WEEKDAY})|tomorrow|tonight)\\b`,
          "i",
        ),
        onDay(day),
      );
  }
  return out;
}
