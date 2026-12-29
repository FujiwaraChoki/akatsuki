// The AI of the showcase. Every conversation brings its own brief and replies (today.ts, older.ts); this file finds
// the conversation a request is about, puts the answer in the shape the feature returns, and has an answer built
// from the message itself for mail the showcase did not write.
import type { StreamedAiFeature } from "@akatsuki/wire";
import type { ScenarioAi } from "../scenario.ts";
import { oneLine } from "../text.ts";
import { type Conversation, SHOWCASE_NOW } from "./dsl.ts";
import {
  compose,
  correspondent,
  formal,
  greetingFor,
  isGerman,
  parse,
  say,
  sentences,
  shorten,
  signOffFor,
  warm,
} from "./letter.ts";
import { letterText, READY_MAILBOX } from "./mailbox.ts";
import { learned, VOICE } from "./notes.ts";
import { PEOPLE, SENDERS } from "./people.ts";
import { searchFor } from "./search.ts";
import { writeLetter, writeReply } from "./write.ts";

type Vars = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");
const firstOf = (name: string) => name.trim().split(/\s+/)[0] ?? "";

// ───────────── which conversation ─────────────

interface Found {
  c: Conversation | null;
  /** Written after everything the showcase knows about this conversation: Sami has answered in the demo. */
  answered: boolean;
  /** The newest message as it stands in the transcript. */
  last: { name: string; text: string; mine: boolean };
}

const LETTERS = READY_MAILBOX.conversations.map((c) => ({
  c,
  texts: c.letters.map((l) => oneLine(letterText(l)).slice(0, 90)),
}));

export function findConversation(transcript: string, name = "Sami Brandt"): Found {
  const flat = oneLine(transcript);
  let best: { c: Conversation; score: number; end: number } | null = null;
  for (const { c, texts } of LETTERS) {
    let score = 0;
    let end = -1;
    for (const t of texts) {
      const at = t.length > 12 ? flat.indexOf(t) : -1;
      if (at < 0) continue;
      score += t.length;
      end = Math.max(end, at);
    }
    if (score > (best?.score ?? 0)) best = { c, score, end };
  }
  const blocks = transcript.split("\n---\n");
  const block = blocks.at(-1) ?? "";
  const from = /^from:\s*(.+)$/im.exec(block)?.[1]?.trim() ?? "";
  const sender = (/^(.*?)\s*<[^>]*>$/.exec(from)?.[1] || from.split("@")[0] || "").replace(/^"|"$/g, "");
  const text = block.replace(/^(?:(?:from|to|cc|date|subject):.*\n?)+/i, "").trim();
  const mine = !!name && firstOf(sender) === firstOf(name);
  const known = best ? best.c.letters.at(-1)! : null;
  return {
    c: best?.c ?? null,
    answered: mine && !!known && !oneLine(text).startsWith(oneLine(letterText(known)).slice(0, 60)),
    last: { name: sender, text, mine },
  };
}

/** The name on the profile, from the context the app sends with a request. */
const nameIn = (vars: Vars): string => {
  const name = /^Name: (.+)$/m.exec(str(vars.context))?.[1]?.trim() ?? str(vars.userName).trim();
  return name === "unknown" ? "" : name;
};
const peopleIn = (vars: Vars) =>
  [...str(vars.context).matchAll(/^- (?:(.+?) )?<?([^\s<>:]+@[^\s<>:]+)>?(?::| \(|,|$)/gm)].map((m) => ({
    name: m[1] ?? "",
    email: m[2]!,
  }));

const withName = (words: string, greeting: string, close: string) =>
  compose({ greeting, paragraphs: say(words).split("\n\n"), close });

// ───────────── briefs ─────────────

function threadBrief(vars: Vars) {
  const name = nameIn(vars);
  const { c, answered, last } = findConversation(str(vars.transcript), name || "Sami Brandt");
  const want = vars.replies === "yes";
  const key = c && correspondent(c);
  const who = key ? firstOf(PEOPLE[key].name) : firstOf(last.name);
  if (answered || (!c && last.mine))
    return {
      tldr:
        who && !last.mine
          ? `You answered ${who}. Nothing is open here at the moment.`
          : `You wrote last${key ? `, and it is ${who}'s turn` : ""}. Nothing is open for you here.`,
      points: [],
      asks: [],
      deadlines: [],
      replies: [],
    };
  if (c)
    return {
      tldr: c.brief.tldr,
      points: c.brief.points ?? [],
      asks: c.brief.asks ?? [],
      deadlines: c.brief.deadlines ?? [],
      replies:
        !want || last.mine
          ? []
          : c.brief.replies
            ? c.brief.replies.map((r) => ({
                label: r.label,
                body: withName(r.say, greetingFor(c), signOffFor(c, name)),
              }))
            : key
              ? plainReplies(greetingFor(c), signOffFor(c, name), isGerman(c))
              : [],
    };
  const lines = sentences(oneLine(last.text.replace(/^(?:hi|hello|dear|good morning)[^\n]*\n+/i, "")));
  const asks = lines.filter((s) => s.endsWith("?")).slice(0, 2);
  return {
    tldr: lines[0]
      ? `${who || "The sender"} writes: “${lines[0]}”`
      : `${who || "The sender"} sent a message without text.`,
    points: lines.slice(1, 3).filter((s) => !s.endsWith("?")),
    asks: asks.map((s) => `Answer: “${s}”`),
    deadlines: [],
    replies: want ? plainReplies(who ? `Hi ${who},` : "Hello,", name ? `Best,\n${firstOf(name)}` : "") : [],
  };
}

/** Three replies that are true under any message. */
const plainReplies = (greeting: string, close: string, german = false) =>
  (german
    ? [
        ["Danke sagen", "Vielen Dank für die Nachricht. Das hilft mir weiter."],
        [
          "Um Zeit bitten",
          "Vielen Dank für die Nachricht. Ich brauche dafür etwas Zeit und melde mich bis [day].",
        ],
        [
          "Telefonieren",
          "Vielen Dank für die Nachricht. Können wir das kurz am Telefon besprechen? Ich bin um [time] erreichbar.",
        ],
      ]
    : [
        ["Say thank you", "Thank you for letting me know. That is helpful."],
        [
          "Ask for time",
          "Thank you for your message. I need a little time for this and will come back to you by [day].",
        ],
        [
          "Ask for a call",
          "Thank you for your message. Could we talk about it on the phone? I am free at [time].",
        ],
      ]
  ).map(([label, words]) => ({ label: label!, body: withName(words!, greeting, close) }));

/** What the page says first about each of the five, most urgent first. */
const URGENT: readonly (readonly [id: string, text: string])[] = [
  ["tomas-launch", "{Tomas} needs a launch date for Kumo before noon"],
  ["ines-contract", "{Ines} closes her office at four and asks about one clause"],
  ["ravi-portfolio", "{Ravi} has to know by noon tomorrow if you will lead his design review"],
  ["lena-kickoff", "{Lena} only needs a time for the kickoff"],
  ["mara-christmas", "{Mara} asks about Friday"],
];

const COUNT = [
  "Nobody",
  "One person",
  "Two people",
  "Three people",
  "Four people",
  "Five people",
  "Six people",
  "Seven people",
  "Eight people",
  "Nine people",
];

interface Item {
  key: string;
  from: string;
  subject: string;
  snippet: string;
  bulk: boolean;
  c: Conversation | null;
}

const bare = (s: string) =>
  oneLine(s)
    .replace(/^(?:(?:re|fwd?|aw):\s*)+/i, "")
    .toLowerCase();
const BY_SUBJECT = new Map(READY_MAILBOX.conversations.map((c) => [bare(c.subject), c]));

function itemsOf(text: string): Item[] {
  return text
    .split(/\n{2,}/)
    .filter((b) => /^key:/m.test(b))
    .map((block) => {
      const field = (f: string) => new RegExp(`^${f}: ?(.*)$`, "m").exec(block)?.[1]?.trim() ?? "";
      const subject = field("subject");
      return {
        key: field("key"),
        from: field("from"),
        subject,
        snippet: field("snippet"),
        bulk: field("bulk") === "yes",
        c: BY_SUBJECT.get(bare(subject)) ?? null,
      };
    });
}

const segments = (text: string, key: string) =>
  text
    .split(/(\{[^}]+\})/)
    .filter(Boolean)
    .map((t) => (t.startsWith("{") ? { text: t.slice(1, -1), key } : { text: t, key: null }));

const senderOf = (i: Item) => /^(.*?)\s*<[^>]*>$/.exec(i.from)?.[1] || i.from.split("@")[0] || "Someone";

function lineFor(i: Item): string {
  if (i.c?.page) return i.c.page.replace(/[{}]/g, "");
  const name = senderOf(i);
  const organisation = Object.values(SENDERS).some((s) => s.name === name);
  const who = organisation || i.bulk ? name : firstOf(name);
  return `${who}: ${i.c?.what ?? sentences(i.snippet)[0] ?? i.subject}`;
}

function homeBrief(vars: Vars) {
  const items = itemsOf(str(vars.items));
  const reasons = new Map(
    str(vars.reasons)
      .split("\n")
      .map((l) => [l.split(":")[0]!.trim(), l.slice(l.indexOf(":") + 1).trim()]),
  );
  const waiting = items.filter((i) => /^(?:asked|unanswered)/.test(reasons.get(i.key) ?? ""));
  const out: { text: string; key: string | null }[] = [];
  const count = COUNT[waiting.length] ?? `${waiting.length} people`;
  out.push({
    text:
      waiting.length === 0
        ? "Nobody is waiting on you this morning."
        : `${count} ${waiting.length === 1 ? "is" : "are"} waiting on you.`,
    key: null,
  });
  const urgent = URGENT.flatMap(([id, text]) => {
    const item = waiting.find((i) => i.c?.id === id);
    return item ? [{ text, key: item.key }] : [];
  });
  const groups = [urgent.slice(0, 2), urgent.slice(2)].filter((g) => g.length > 0);
  for (const group of groups) {
    out.push({ text: " ", key: null });
    group.forEach((u, n) => {
      if (n > 0)
        out.push({
          text: n === group.length - 1 ? (group.length > 2 ? ", and " : ", and ") : ", ",
          key: null,
        });
      out.push(...segments(u.text, u.key));
    });
    out.push({ text: ".", key: null });
  }
  if (urgent.length === 0)
    for (const i of (waiting.length > 0 ? waiting : items.filter((x) => !x.bulk)).slice(0, 2)) {
      out.push({ text: " ", key: null });
      if (i.c?.page) out.push(...segments(i.c.page, i.key));
      else {
        out.push({ text: firstOf(senderOf(i)), key: i.key });
        out.push({ text: ` wrote about “${i.subject.replace(/^re: /i, "")}”.`, key: null });
      }
    }
  return { brief: merge(out), items: items.map((i) => ({ key: i.key, what: lineFor(i) })) };
}

function merge(parts: { text: string; key: string | null }[]) {
  const out: { text: string; key: string | null }[] = [];
  for (const p of parts) {
    const last = out.at(-1);
    if (last && last.key === null && p.key === null) last.text += p.text;
    else out.push({ ...p });
  }
  return out;
}

// ───────────── the rest ─────────────

function triage(vars: Vars) {
  return {
    items: itemsOf(str(vars.items)).map((i) => ({
      key: i.key,
      category: i.c?.category ?? (i.bulk ? "newsletters" : "personal"),
      needsReply:
        i.c?.asks && !/^re:/i.test(i.subject) ? true : !!i.c?.asks && !i.from.includes("Sami Brandt"),
    })),
  };
}

function actions(vars: Vars) {
  const b = threadBrief(vars);
  const { c, last } = findConversation(str(vars.transcript));
  const text = c ? letterText(c.letters.at(-1)!) : last.text;
  const quote = sentences(oneLine(text)).find((s) => s.endsWith("?")) ?? sentences(oneLine(text))[0] ?? "";
  const by = new Map(b.deadlines.map((d) => [d.text, d.due]));
  return {
    actions: [
      ...b.asks.map((title) => ({ kind: "todo", title, due: null, quote })),
      ...[...by].map(([title, due]) => ({ kind: "deadline", title, due, quote })),
    ],
  };
}

const TYPOS: readonly (readonly [RegExp, string])[] = [
  [/\bteh\b/g, "the"],
  [/\brecieve/g, "receive"],
  [/\bdefinately\b/g, "definitely"],
  [/\bseperate/g, "separate"],
  [/\btommorow\b|\btommorrow\b/g, "tomorrow"],
  [/\buntill\b/g, "until"],
  [/\bwich\b/g, "which"],
  [/\bthier\b/g, "their"],
  [/\badress/g, "address"],
  [/\bthx\b/gi, "thank you"],
  [/\bpls\b/gi, "please"],
  [/\bdont\b/g, "don't"],
  [/\bcant\b/g, "can't"],
  [/\bim\b/g, "I'm"],
  [/\bi\b(?=[ '’])/g, "I"],
  [/[ \t]+([,.;!?])/g, "$1"],
  [/ {2,}/g, " "],
];

function rewrite(vars: Vars): string {
  const text = str(vars.text);
  if (vars.style === "fix")
    return TYPOS.reduce((s, [from, to]) => s.replace(from, to), text).replace(
      /(^|[.!?]\s+|\n\n)([a-zäöü])/g,
      (_, a: string, b: string) => a + b.toUpperCase(),
    );
  const d = parse(text);
  const name = d.close.split("\n").at(-1) ?? "";
  // A few words chosen inside a letter must not grow a greeting or a sign-off.
  const whole = !!d.greeting || !!d.close;
  if (vars.style === "shorter") return compose(shorten(d));
  if (vars.style === "friendlier")
    return whole ? compose(warm(d)) : `${text.trimEnd()} Thank you for your patience with this.`;
  if (vars.style === "formal") {
    const f = formal(d, name);
    return whole ? compose(f) : f.paragraphs.join("\n\n");
  }
  return text;
}

function write(vars: Vars): string {
  const name = nameIn(vars) || (vars.context === undefined ? "Sami Brandt" : "");
  const transcript = str(vars.transcript);
  const request = { instruction: str(vars.instruction), draft: str(vars.draft), name, now: SHOWCASE_NOW };
  if (!transcript.trim()) return writeLetter({ ...request, thread: null, to: peopleIn(vars) });
  const { c, last } = findConversation(transcript, name || "Sami Brandt");
  return writeReply({
    ...request,
    thread: c ?? undefined,
    them: { name: last.mine ? (peopleIn(vars)[0]?.name ?? last.name) : last.name, wroteLast: !last.mine },
  });
}

/** What dictation hears, one after the other. Each works as an instruction on any of the five conversations. */
export const DICTATED = [
  "Yes, but after the 5th.",
  "Make it shorter, and add that I am away on Friday.",
  "Ask for a call instead.",
  "Make it a little warmer.",
  "Say no, but politely.",
] as const;

export const showcaseAi: ScenarioAi = {
  text(feature: StreamedAiFeature, vars: Vars) {
    if (feature === "write" || feature === "compose") return write(vars);
    if (feature === "rewrite") return rewrite(vars);
    return null;
  },
  object(feature: StreamedAiFeature, vars: Vars) {
    switch (feature) {
      case "thread_brief":
        return threadBrief(vars);
      case "summarize": {
        const { tldr, points, asks, deadlines } = threadBrief({ ...vars, replies: "no" });
        return { tldr, bullets: points, asks, deadlines };
      }
      case "instant_reply":
        return { replies: threadBrief({ ...vars, replies: "yes" }).replies };
      case "extract_actions":
        return actions(vars);
      case "brief":
        return homeBrief(vars);
      case "triage":
        return triage(vars);
      case "nl_search":
        return searchFor(vars);
      case "learn":
        return learned();
      case "voice_profile":
        return { profile: VOICE };
    }
    return null;
  },
  transcript: (n) => DICTATED[n % DICTATED.length]!,
  pace: { start: 420, word: 32, objectWord: 11, transcribe: 700 },
};
