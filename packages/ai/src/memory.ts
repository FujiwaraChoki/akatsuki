// What Akatsuki remembers about the person (ARCHITECTURE §12.8): who they are, how they write, who their people
// are. One small document, built on the device by the `learn` feature from the user's own sent mail, edited by
// the user in Settings, and synced between their devices only as ciphertext (packages/vault). Every feature that
// writes or reads for the user gets it through `renderContext`.
import { senderName } from "./sender.ts";
import { type Addr, charLength, formatAddr } from "./transcript.ts";

export interface MemoryPerson {
  /** Lower-case address. */
  email: string;
  note: string;
}

export interface Memory {
  v: 1;
  about: string;
  voice: string;
  /** User-entered descriptions take precedence over later inferences from sent mail. */
  manualAbout?: boolean;
  manualVoice?: boolean;
  people: MemoryPerson[];
  facts: string[];
  /** ms; when `learn` last ran. */
  learnedAt: number;
  /** ms; date of the newest sent message `learn` has seen, so the next run only reads newer mail. */
  seenUntil: number;
}

export const MEMORY_LIMITS = {
  about: 1200,
  voice: 2000,
  people: 60,
  note: 160,
  facts: 40,
  fact: 160,
} as const;

export const EMPTY_MEMORY: Memory = {
  v: 1,
  about: "",
  voice: "",
  people: [],
  facts: [],
  learnedAt: 0,
  seenUntil: 0,
};

const cut = (s: string, max: number) => {
  const c = Array.from(s.trim());
  return c.length <= max ? c.join("") : c.slice(0, max).join("");
};
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
const EMAIL = /^[^\s@<>,]+@[^\s@<>,]+\.[^\s@<>,]+$/;

/** Clamps anything (a model's answer, a synced blob, a user's edit) into a valid memory. Never throws. */
export function normalizeMemory(value: unknown, base: Memory = EMPTY_MEMORY): Memory {
  const o = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const str = (v: unknown, fallback: string) => (typeof v === "string" ? v : fallback);
  const num = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
  const seen = new Set<string>();
  const people: MemoryPerson[] = [];
  for (const p of Array.isArray(o.people) ? o.people : base.people) {
    if (!p || typeof p !== "object") continue;
    const email = str((p as MemoryPerson).email, "")
      .trim()
      .toLowerCase();
    const note = cut(oneLine(str((p as MemoryPerson).note, "")), MEMORY_LIMITS.note);
    if (!EMAIL.test(email) || !note || seen.has(email)) continue;
    seen.add(email);
    people.push({ email, note });
    if (people.length === MEMORY_LIMITS.people) break;
  }
  const facts: string[] = [];
  for (const f of Array.isArray(o.facts) ? o.facts : base.facts) {
    const text = typeof f === "string" ? cut(oneLine(f), MEMORY_LIMITS.fact) : "";
    if (!text || facts.includes(text)) continue;
    facts.push(text);
    if (facts.length === MEMORY_LIMITS.facts) break;
  }
  return {
    v: 1,
    about: base.manualAbout ? base.about : cut(str(o.about, base.about), MEMORY_LIMITS.about),
    voice: base.manualVoice ? base.voice : cut(str(o.voice, base.voice), MEMORY_LIMITS.voice),
    ...((base.manualAbout || o.manualAbout === true) && { manualAbout: true }),
    ...((base.manualVoice || o.manualVoice === true) && { manualVoice: true }),
    people,
    facts,
    learnedAt: num(o.learnedAt, base.learnedAt),
    seenUntil: num(o.seenUntil, base.seenUntil),
  };
}

/** Clearing a field lets Akatsuki learn it again. Unchanged fields retain their source. */
export function editMemory(memory: Memory, patch: { about?: string; voice?: string }): Memory {
  const next = normalizeMemory({ ...memory, ...patch });
  if (next.about !== memory.about) next.manualAbout = !!next.about;
  if (next.voice !== memory.voice) next.manualVoice = !!next.voice;
  return next;
}

export function isEmptyMemory(m: Memory | null | undefined): boolean {
  return !m || (!m.about && !m.voice && m.people.length === 0 && m.facts.length === 0);
}

/** `{{memory}}` for `learn`: the current memory as plain text, or null when there is none. */
export function renderMemory(m: Memory | null | undefined): string | null {
  if (isEmptyMemory(m)) return null;
  const mem = m!;
  const parts: string[] = [];
  if (mem.about) parts.push(`About:\n${mem.about}`);
  if (mem.voice) parts.push(`Writing style:\n${mem.voice}`);
  if (mem.people.length > 0)
    parts.push(`People:\n${mem.people.map((p) => `- ${p.email}: ${p.note}`).join("\n")}`);
  if (mem.facts.length > 0) parts.push(`Facts:\n${mem.facts.map((f) => `- ${f}`).join("\n")}`);
  return parts.join("\n\n");
}

/** Who the user is, apart from what was learned: from the account, never from a model. */
export interface Person {
  name: string;
  /** Every address the user sends from (accounts and send-as identities). */
  addresses: string[];
}

export interface Correspondent {
  email: string;
  name?: string | null;
  /** Messages the user sent to / received from this address (`contacts`), when known. */
  sentCount?: number;
  receivedCount?: number;
  vip?: boolean;
}

export const CONTEXT_MAX_CHARS = 8000;

/**
 * `{{context}}`: the `<about_user>` block of `brief` and `write`. Identity first, then what was learned, then the
 * people of this conversation (only them: a thread never carries the rest of the address book), then facts.
 * Cut from the end to fit `CONTEXT_MAX_CHARS`, so identity and style always survive.
 */
export function renderContext(input: {
  person: Person;
  memory?: Memory | null;
  /** The other participants of the thread or the recipients of the draft. */
  correspondents?: Correspondent[];
}): string {
  const { person } = input;
  const mem = input.memory ?? EMPTY_MEMORY;
  const own = new Set(person.addresses.map((a) => a.toLowerCase()));
  const lines: string[] = [`Name: ${senderName(person.name) || "unknown"}`];
  if (person.addresses.length > 0) lines.push(`Addresses: ${person.addresses.join(", ")}`);
  if (mem.about) lines.push(`About: ${oneLine(mem.about)}`);
  if (mem.voice) lines.push(`Writing style: ${oneLine(mem.voice)}`);

  const notes = new Map(mem.people.map((p) => [p.email, p.note]));
  const people: string[] = [];
  const seen = new Set<string>();
  for (const c of input.correspondents ?? []) {
    const email = c.email.trim().toLowerCase();
    if (!email || own.has(email) || seen.has(email)) continue;
    seen.add(email);
    const bits: string[] = [];
    const note = notes.get(email);
    if (note) bits.push(note);
    if (c.vip) bits.push("Marked as VIP by the user.");
    const sent = c.sentCount ?? 0;
    const received = c.receivedCount ?? 0;
    if (sent + received > 0) bits.push(`${sent} sent to them, ${received} received from them.`);
    else if (!note) bits.push("No earlier mail with them.");
    people.push(`- ${formatAddr({ name: c.name, email } as Addr)}: ${bits.join(" ")}`);
    if (people.length === 12) break;
  }
  if (people.length > 0) lines.push("People in this conversation:", ...people);
  if (mem.facts.length > 0) lines.push("Things to remember:", ...mem.facts.map((f) => `- ${f}`));

  let out = lines.join("\n");
  while (charLength(out) > CONTEXT_MAX_CHARS && lines.length > 2) {
    lines.pop();
    out = lines.join("\n");
  }
  return charLength(out) > CONTEXT_MAX_CHARS ? Array.from(out).slice(0, CONTEXT_MAX_CHARS).join("") : out;
}

/** One sent message as evidence for `learn`. */
export interface SentSample {
  to: string[];
  /** ms. */
  date: number;
  /** The user's own text, quoted history stripped. */
  text: string;
}

export const LEARN_SAMPLE_MAX = 12;
const SAMPLE_TEXT_MAX = 3000;

/** `{{evidence}}` for `learn`: newest first, each sample capped, the whole capped at `maxChars`. */
export function renderEvidence(samples: SentSample[], maxChars = 40_000): string {
  const blocks: string[] = [];
  let used = 0;
  const sorted = [...samples].sort((a, b) => b.date - a.date).slice(0, LEARN_SAMPLE_MAX);
  for (const [i, s] of sorted.entries()) {
    const text = cut(s.text.replace(/\r\n?/g, "\n"), SAMPLE_TEXT_MAX);
    if (!text) continue;
    const block = `Sample ${i + 1}\nTo: ${s.to.map((a) => a.toLowerCase()).join(", ")}\n\n${text}`;
    if (used + charLength(block) + 2 > maxChars) break;
    used += charLength(block) + 2;
    blocks.push(block);
  }
  return blocks.join("\n\n");
}

/** Learn again when there is new sent mail and the last run is at least this old. */
export const LEARN_MIN_INTERVAL_MS = 24 * 60 * 60 * 1000;

export function shouldLearn(memory: Memory | null, newestSentAt: number, now: number): boolean {
  if (!memory || memory.learnedAt === 0) return newestSentAt > 0;
  return newestSentAt > memory.seenUntil && now - memory.learnedAt >= LEARN_MIN_INTERVAL_MS;
}
