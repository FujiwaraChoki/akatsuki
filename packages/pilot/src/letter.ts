// A new message from one sentence: who it goes to, what the `write` feature is asked for, and a subject. `write`
// returns only a body, so the subject is a local guess: it is short, it always comes from the person's own words
// or the finished text, and it stays editable.
import { aboutOf, parseCommand } from "./command.ts";
import { matchPeople, type PersonRef, readPeople } from "./people.ts";
import type { Addr } from "./types.ts";
import { capitalize, clip } from "./words.ts";

export interface LetterStart {
  to: Addr[];
  cc: Addr[];
  bcc: Addr[];
  /** Names that are nobody yet, or several people. Ask; `choices` may be empty. */
  unresolved: { text: string; field: "to" | "cc" | "bcc"; choices: Addr[] }[];
  /** For the `write` feature. Empty when the line only named people: ask what to say. */
  instruction: string;
  /** From the instruction; run `subjectFor` again when the text is there and the person has not changed it. */
  subject: string;
}

export interface LetterContext {
  /** Known people, most written to first. */
  people: readonly Addr[];
  /** Contacts for a name (`contacts.search`). Asked only for names `people` does not settle. */
  lookup?: (name: string) => Promise<readonly Addr[]> | readonly Addr[];
}

/** "with the subject Keys", "subject: Keys", `subject "Keys"`, but not "the subject is closed". */
const SUBJECT =
  /[,;]? ?(?:\b(?:and )?with (?:the |a )?subject(?: line)?:? |\b(?:the )?subject(?: line)?(?:: ?| (?=["“]))|(?<=[,;.] )subject(?: line)? )(?:["“]([^"”]+)["”]|(.+?)(?=$|[,;]|\. ))/i;
const COPY = /[,;]? ?(?:and )?\b(bcc|cc|copy in|copy)\b:? (?=\S)/i;

/** Reads "tell Tomas dinner moves to eight, cc Lena" or "Tomas about moving dinner". */
export async function startLetter(line: string, ctx: LetterContext): Promise<LetterStart> {
  let text = line.replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
  const people = [...ctx.people];
  const refs: { ref: PersonRef; field: "to" | "cc" | "bcc" }[] = [];

  const subject = SUBJECT.exec(text);
  if (subject)
    text = `${text.slice(0, subject.index)}${text.slice(subject.index + subject[0].length)}`.trim();
  for (;;) {
    const copy = COPY.exec(text);
    if (!copy) break;
    const read = readPeople(text.slice(copy.index + copy[0].length), people);
    // "copy the numbers" names nobody and belongs to the message.
    if (read.refs.length === 0) break;
    const field = /^bcc$/i.test(copy[1]!) ? "bcc" : "cc";
    refs.push(...read.refs.map((ref) => ({ ref, field }) as const));
    text = `${text.slice(0, copy.index)} ${read.rest.replace(/^[,;] ?/, "")}`.trim();
  }

  const read = await readLine(text, people, ctx.lookup);
  refs.push(...read.refs.map((ref) => ({ ref, field: "to" }) as const));

  const out: LetterStart = {
    to: [],
    cc: [],
    bcc: [],
    unresolved: [],
    instruction: read.instruction,
    subject: subject ? (subject[1] ?? subject[2])!.trim().replace(/\.$/, "") : subjectFor(read.instruction),
  };
  for (const { ref, field } of refs) {
    let choices = [...ref.matches];
    if (choices.length === 0 && ctx.lookup) {
      const found = await ctx.lookup(ref.text);
      choices = matchPeople(ref.text, found);
    }
    if (choices.length === 1) out[field].push(choices[0]!);
    else out.unresolved.push({ text: ref.text, field, choices });
  }
  return out;
}

async function readLine(
  text: string,
  people: Addr[],
  lookup: LetterContext["lookup"],
): Promise<{ refs: readonly PersonRef[]; instruction: string }> {
  const parse = () => {
    const intent = parseCommand(text, { people, labels: [], now: 0, timeZone: "UTC" });
    if (intent.kind === "compose" && (intent.recipients.length > 0 || !intent.instruction))
      return { refs: intent.recipients, instruction: intent.instruction };
    if (intent.kind === "reply" && intent.to !== "open")
      return { refs: [intent.to, ...(intent.also ?? [])], instruction: intent.instruction };
    // "Tomas about moving dinner"
    const start = readPeople(text, people);
    if (start.refs.length > 0 && start.refs.every((r) => r.matches.length > 0))
      return { refs: start.refs, instruction: start.rest.replace(/^[,:;–—-]+ */, "") };
    // "happy birthday to Aiko"
    const to = / to (?=\S+)/g;
    for (let m = to.exec(text); m; m = to.exec(text)) {
      const r = readPeople(text.slice(m.index + m[0].length), people);
      const ends = !r.rest || /^(?:[,.;:]|(?:about|for|that|saying|and|on|with)\b)/i.test(r.rest);
      if (ends && r.refs.length > 0 && r.refs.every((x) => x.matches.length > 0))
        return { refs: r.refs, instruction: `${text.slice(0, m.index)} ${r.rest}`.trim() };
    }
    return intent.kind === "compose" ? { refs: [], instruction: intent.instruction } : null;
  };
  const first = parse();
  if (first && first.refs.length > 0) return first;
  // Names the loaded people do not have: ask the contacts about the words a name can start at.
  if (lookup) {
    const at = [text, ...[...text.matchAll(/ to (?=\S)/g)].map((m) => text.slice(m.index + m[0].length))];
    for (const rest of at.slice(0, 3)) {
      const word = rest.split(" ")[0]!.replace(/[,;:.!?]+$/, "");
      if (word.length < 2) continue;
      const found = matchPeople(word, await lookup(word));
      if (found.length === 0) continue;
      people.push(...found);
      const again = parse();
      if (again && again.refs.length > 0) return again;
    }
  }
  return first ?? { refs: [], instruction: text };
}

const FILLER =
  /^(?:(?:i hope (?:you(?:'re| are)|this|all|everything)[^.!?]*[.!?]|hope (?:you|all)[^.!?]*[.!?]|i(?:'m| am) (?:writing|reaching out) (?:to (?:let you know|ask|say|tell you)(?: that| if| whether)?|about|because)|i (?:just )?(?:want|need|would like|wanted)(?:ed)? to (?:let you know|ask|say|tell you|check)(?: that| if| whether)?|(?:just )?(?:a )?quick (?:note|question|one)(?: that| to say(?: that)?)?[:,.]?|just|so|also|please|by the way,?)\s+)+/i;
const GREETING = /^(?:(?:hi|hello|hey|dear|good (?:morning|afternoon|evening))\b.{0,60}|.{1,40}[,!])$/i;

/**
 * A short subject. First what the instruction says it is about ("about moving dinner" → "Moving dinner"), then
 * "Thank you for …", then the first sentence of the text without its greeting and small talk. "" when there is
 * nothing to go by.
 */
export function subjectFor(instruction: string, body = ""): string {
  const topic = aboutOf(instruction);
  if (topic) return topic;
  const thanks = /\bthank(?:s| you| them| him| her)?(?: note)? for ([^,.;!?]+)/i.exec(instruction);
  if (thanks) return clip(`Thank you for ${thanks[1]!.trim()}`, 60);
  // "invite Kwame to dinner on Saturday" is about dinner on Saturday.
  const invited =
    /^(?:please )?invite .{1,60}? to (?:a |an |the |our |my )?((?:birthday |new year's |team )?(?:breakfast|brunch|lunch|dinner|drinks|coffee|party|workshop|meeting|kickoff|call|opening|launch|concert|exhibition)\b[^,.;!?]*)/i.exec(
      instruction.replace(/[’‘]/g, "'").trim(),
    );
  if (invited) return capitalize(clip(invited[1]!.trim(), 60));
  const lines = body
    .replace(/[’‘]/g, "'")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length > 1 && GREETING.test(lines[0]!)) lines.shift();
  const start = (lines[0] ?? "")
    .replace(/^(?:hi|hello|hey|dear)\b[^,!.]{0,40}[,!] */i, "")
    .replace(FILLER, "");
  const sentence = /^.*?[.!?](?=\s|$)/.exec(start)?.[0] ?? start;
  // A fill-in in the subject line would be sent as it is.
  if (!sentence || /\[[^\]]+\]/.test(sentence)) return "";
  return capitalize(clip(sentence.replace(/[.!,;:]+$/, ""), 60));
}
