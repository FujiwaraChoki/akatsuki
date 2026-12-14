// The assistant on mobile (ARCHITECTURE §12.8, §12.9), pure parts: who the user is and who is in front of them
// (the `<about_user>` input), whether a conversation is prepared by itself, what the brief shows for each state
// of its run, the evidence `learn` reads from sent mail, and how the device key is laid out in SecureStore.
// Nothing here talks to a network or to storage.
import {
  type AiConsent,
  type BriefState,
  briefPlan,
  type Correspondent,
  EMPTY_MEMORY,
  isEmptyMemory,
  MEMORY_LIMITS,
  type Memory,
  normalizeMemory,
  type Person,
  proactiveAllowed,
  type SentSample,
  type ThreadBrief,
} from "@akatsuki/ai";

interface Addr {
  name?: string | null;
  email: string;
}

export interface PeopleMessage {
  from?: Addr | null;
  to: readonly Addr[];
  cc?: readonly Addr[];
}

/** `vault.correspondents` takes at most this many addresses. */
export const MAX_PEOPLE = 12;

/** The user as the account knows them: display name and every address they send from. */
export function personOf(name: string, selfEmails: Iterable<string>): Person {
  return { name, addresses: [...new Set([...selfEmails].map((e) => e.toLowerCase()))].sort() };
}

/**
 * The other people of a conversation, newest message first (the latest sender leads), without the user's own
 * addresses, at most 12: only they go into the context, never the rest of the address book.
 */
export function threadPeople(messages: readonly PeopleMessage[], selfEmails: ReadonlySet<string>): Addr[] {
  const seen = new Set<string>();
  const out: Addr[] = [];
  const add = (a: Addr | null | undefined) => {
    const email = a?.email.trim().toLowerCase();
    if (!email || selfEmails.has(email) || seen.has(email) || out.length >= MAX_PEOPLE) return;
    seen.add(email);
    out.push(a?.name ? { name: a.name, email } : { email });
  };
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]!;
    add(m.from);
    for (const a of m.to) add(a);
    for (const a of m.cc ?? []) add(a);
  }
  return out;
}

export interface CorrespondentRow {
  email: string;
  name?: string;
  sentCount: number;
  receivedCount: number;
  vip: boolean;
}

/** Joins the people of the conversation with what the account knows about them (`vault.correspondents`). */
export function correspondentsFor(
  people: readonly Addr[],
  rows: readonly CorrespondentRow[] | null | undefined,
): Correspondent[] {
  const byEmail = new Map((rows ?? []).map((r) => [r.email.toLowerCase(), r]));
  return people.map((p) => {
    const r = byEmail.get(p.email);
    const name = p.name ?? r?.name;
    return {
      email: p.email,
      ...(name ? { name } : {}),
      ...(r ? { sentCount: r.sentCount, receivedCount: r.receivedCount, vip: r.vip } : {}),
    };
  });
}

/** The newest message was sent by the user. */
export function lastFromSelf(
  messages: readonly { from?: Addr | null; isOutbound?: boolean }[],
  selfEmails: ReadonlySet<string>,
): boolean {
  const last = messages[messages.length - 1];
  if (!last) return false;
  return last.isOutbound === true || (!!last.from && selfEmails.has(last.from.email.toLowerCase()));
}

export interface BriefThread {
  messageCount: number;
  lastFromSelf: boolean;
  textChars: number;
  triage?: { category: string; needsReply: boolean } | null;
}

export type BriefMode =
  /** Prepared when the conversation opens. */
  | { kind: "auto"; replies: boolean }
  /** Allowed, but this conversation is not worth a request (machine mail, a short exchange already answered). */
  | { kind: "skip" }
  /** Not automatic (older consent, or the switch is off): one menu item runs it. */
  | { kind: "manual"; replies: boolean }
  /** AI is off. */
  | { kind: "off" };

/** How the brief of this conversation comes about. `ready` is whether the `brief` feature can run here. */
export function briefMode(
  consent: AiConsent | null | undefined,
  ready: boolean,
  thread: BriefThread,
): BriefMode {
  if (!consent?.grantedAt || thread.messageCount === 0) return { kind: "off" };
  if (!proactiveAllowed(consent)) return { kind: "manual", replies: !thread.lastFromSelf };
  if (!ready) return { kind: "skip" };
  const plan = briefPlan({ consent, ...thread });
  return plan.run ? { kind: "auto", replies: plan.replies } : { kind: "skip" };
}

/** "Prepare this conversation" is in the More menu only when nothing prepares it automatically. */
export function showPrepareItem(mode: BriefMode): boolean {
  return mode.kind === "manual";
}

export interface BriefPanel {
  /** Nothing to show (idle, or a finished brief with nothing in it). */
  visible: boolean;
  /** Still streaming. */
  busy: boolean;
  tldr: string;
  points: string[];
  asks: string[];
  deadlines: string[];
  /** Tappable only when done: a half-streamed reply must not land in a draft. */
  replies: { label: string; body: string }[];
  error: { message: string; retryable: boolean } | null;
}

const NO_PANEL: BriefPanel = {
  visible: false,
  busy: false,
  tldr: "",
  points: [],
  asks: [],
  deadlines: [],
  replies: [],
  error: null,
};

function deadlineText(d: ThreadBrief["deadlines"][number]): string {
  return d.due ? `${d.text} (${d.due})` : d.text;
}

/** What the conversation shows for a state of the brief. */
export function briefPanel(state: BriefState, opts: { hidden?: boolean } = {}): BriefPanel {
  if (state.status === "idle") return NO_PANEL;
  if (state.status === "error")
    return { ...NO_PANEL, visible: true, error: { message: state.message, retryable: state.retryable } };
  const b = state.brief;
  const busy = state.status === "running";
  const replies = busy ? [] : b.replies;
  const hasText = !!b.tldr || b.points.length > 0 || b.asks.length > 0 || b.deadlines.length > 0;
  if (opts.hidden) return { ...NO_PANEL, visible: false, busy, replies };
  return {
    visible: busy || hasText,
    busy,
    tldr: b.tldr,
    points: b.points,
    asks: b.asks,
    deadlines: b.deadlines.map(deadlineText),
    replies,
    error: null,
  };
}

// ───────────── memory ─────────────

/** A memory that has never learned takes its writing style from the older synced voice profile. */
export function seedMemory(memory: Memory | null, voiceProfile: string | null | undefined): Memory {
  const base = memory ?? EMPTY_MEMORY;
  if (!isEmptyMemory(base) || !voiceProfile?.trim()) return base;
  return normalizeMemory({ ...base, voice: voiceProfile });
}

/** Parses the decrypted blob; anything unreadable is an empty memory. */
export function parseMemory(text: string | null): Memory | null {
  if (text === null) return null;
  try {
    return normalizeMemory(JSON.parse(text));
  } catch {
    return null;
  }
}

export { editMemory } from "@akatsuki/ai";

export function removePerson(memory: Memory, email: string): Memory {
  return { ...memory, people: memory.people.filter((p) => p.email !== email) };
}

export function removeFact(memory: Memory, fact: string): Memory {
  return { ...memory, facts: memory.facts.filter((f) => f !== fact) };
}

/**
 * Two devices saved at once: keep what the other one stored and lay this device's edit over it. Text fields take
 * the local value; people and facts are the union, local first.
 */
export function mergeMemory(remote: Memory | null, local: Memory): Memory {
  if (!remote) return local;
  return {
    ...normalizeMemory({
      about: remote.manualAbout && !local.manualAbout ? remote.about : local.about || remote.about,
      voice: remote.manualVoice && !local.manualVoice ? remote.voice : local.voice || remote.voice,
      manualAbout: local.manualAbout || remote.manualAbout,
      manualVoice: local.manualVoice || remote.manualVoice,
      people: [...local.people, ...remote.people],
      facts: [...local.facts, ...remote.facts],
    }),
    learnedAt: Math.max(local.learnedAt, remote.learnedAt),
    seenUntil: Math.max(local.seenUntil, remote.seenUntil),
  };
}

export const MEMORY_FIELD_MAX = MEMORY_LIMITS;

export interface SentCandidate {
  to: readonly Addr[];
  cc?: readonly Addr[];
  date: number;
  /** The user's own text with quoted history stripped; empty when the body could not be read. */
  text: string;
}

export const LEARN_SAMPLES = 12;

/** Evidence for `learn`: the user's own messages newer than what was already seen, newest first, at most 12. */
export function sentSamples(candidates: readonly SentCandidate[], seenUntil: number): SentSample[] {
  return candidates
    .filter((c) => c.date > seenUntil && c.text.trim().length > 0)
    .sort((a, b) => b.date - a.date)
    .slice(0, LEARN_SAMPLES)
    .map((c) => ({
      to: [...c.to, ...(c.cc ?? [])].map((a) => a.email.toLowerCase()).slice(0, 10),
      date: c.date,
      text: c.text,
    }));
}

// ───────────── the device key in SecureStore ─────────────

/**
 * SecureStore values should stay under 2,048 bytes (iOS warns above it and some Android keystores refuse). The
 * hybrid key record is about 1.7 kB of JSON, so its two parts are kept as two entries.
 */
export const VAULT_SECRET_KEY = "vault.device.secret";
export const VAULT_PUBLIC_KEY = "vault.device.public";

export function splitDeviceRecord(record: string): { secret: string; public: string } | null {
  try {
    const o = JSON.parse(record) as { publicKey?: unknown; secretKey?: unknown };
    if (typeof o.publicKey !== "string" || typeof o.secretKey !== "string") return null;
    return { secret: o.secretKey, public: o.publicKey };
  } catch {
    return null;
  }
}

export function joinDeviceRecord(secret: string | null, pub: string | null): string | null {
  return secret && pub ? JSON.stringify({ publicKey: pub, secretKey: secret }) : null;
}

/** Where the vault stands for this device, in the words of the Memory screen. */
export function vaultStatusText(kind: "loading" | "none" | "ready" | "waiting"): string {
  switch (kind) {
    case "loading":
      return "Checking this device.";
    case "none":
      return "Nothing remembered yet. Akatsuki starts learning from your sent mail once AI is on.";
    case "ready":
      return "Stored end-to-end encrypted. Only your devices can read it.";
    case "waiting":
      return "This device cannot read your memory yet. Approve it from a device that can, or enter your recovery code.";
  }
}
