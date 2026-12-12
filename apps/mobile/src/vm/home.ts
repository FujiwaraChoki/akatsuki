// Home view-model (D-140): the conversations `mail.home` says need the user, in its order, grouped into
// sections, each with the quiet "why" line, the AI "what" line (or the snippet when there is no brief), and the
// items the user handled here folded into "Handled" with Undo. Also the greeting, the date line, the local count
// sentence shown in place of the brief, the "Also today" line, and the input and cache rule for the AI brief.
// Pure: no React, no network; the screen is app/(app)/home.tsx.
import type { BriefItem } from "@akatsuki/ai";
import { type HomeReason, type HomeSection, homeAgo, homeWhy } from "@akatsuki/mail-model";
import { displayName } from "./format.ts";
import type { ThreadRowLike } from "./threadList.ts";
import { addDays, wallTime, zonedInstant } from "./zoned.ts";

/** A `mail.home` thread: a `ThreadRow` (the list fields plus the two Home reads). */
export interface HomeThread extends ThreadRowLike {
  isBulk: boolean;
  returnedAt?: number;
}

/** One `mail.home` item. */
export interface HomeApiItem {
  thread: HomeThread;
  section: HomeSection;
  reason: HomeReason;
}

export interface HomeData {
  items: readonly HomeApiItem[];
  rest: Readonly<Record<string, number>>;
}

export const SECTION_TITLES: Record<HomeSection, string> = {
  reply: "Waiting on you",
  important: "Important",
  today: "Back today",
};

export interface Addr {
  name?: string;
  email: string;
}

export interface HomeItemModel {
  id: string;
  accountId: string;
  section: HomeSection;
  reason: HomeReason;
  /** The person (or sender) the item is about. */
  from: Addr | null;
  name: string;
  firstName: string;
  /** Lowercased sender address, for the avatar. */
  email: string | null;
  /** "asked you 2 days ago", "VIP", "back 1 hour ago". */
  why: string;
  /** Short metadata shown beside the sender. VoiceOver uses the full reason. */
  detail: string;
  /** The brief's one line for it, else the snippet. */
  what: string;
  whatFromAi: boolean;
  subject: string;
  unread: boolean;
  /** An action on it is still travelling to the provider. */
  pending: boolean;
  /** `lastMessageAt` when the view was built (a newer message brings a handled item back). */
  lastMessageAt: number;
  accessibilityLabel: string;
}

export interface HomeSectionModel {
  id: HomeSection;
  title: string;
  items: HomeItemModel[];
}

/** What the user did to an item on Home. */
export type HandledVerb = "Archived" | "Snoozed until tomorrow" | "Replied";

export interface HandledEntry {
  id: string;
  item: HomeItemModel;
  verb: HandledVerb;
  /** Puts it back (the action's own undo); null when it cannot be undone from here (a sent reply). */
  undo: (() => void) | null;
}

/** The sender Home names: the newest message's sender, else the first participant who is not the user. */
export function homeSender(thread: HomeThread, selfEmails: ReadonlySet<string>): Addr | null {
  const last = thread.lastFrom;
  if (last && !selfEmails.has(last.email.toLowerCase())) return last;
  return thread.participants.find((p) => !selfEmails.has(p.email.toLowerCase())) ?? last ?? null;
}

/** "Ana" from "Ana Lopez"; the local part for an address without a name. */
export function firstNameOf(addr: Addr | null): string {
  if (!addr) return "them";
  const name = displayName(addr);
  return name.includes("@") ? name : (name.split(/\s+/)[0] ?? name);
}

/** The AI "when" of an item: when it came back for `returned`, else its newest message. */
export function homeAt(item: Pick<HomeApiItem, "thread" | "reason">): number {
  return item.reason === "returned"
    ? (item.thread.returnedAt ?? item.thread.lastMessageAt)
    : item.thread.lastMessageAt;
}

export function homeItemModel(
  item: HomeApiItem,
  opts: { now: number; selfEmails: ReadonlySet<string>; what?: Readonly<Record<string, string>> },
): HomeItemModel {
  const t = item.thread;
  const from = homeSender(t, opts.selfEmails);
  const name = displayName(from);
  const ai = opts.what?.[t._id]?.trim();
  const what = ai || t.snippet.trim();
  const why = homeWhy(item.reason, homeAt(item), opts.now);
  const subject = t.subject.trim() || "(no subject)";
  const unread = t.unreadCount > 0 || t.labelKeys.includes("sys:unread");
  return {
    id: t._id,
    accountId: t.accountId,
    section: item.section,
    reason: item.reason,
    from,
    name,
    firstName: firstNameOf(from),
    email: from?.email.toLowerCase() ?? null,
    why,
    detail: item.reason === "unanswered" ? homeAgo(homeAt(item), opts.now) : why,
    what,
    whatFromAi: !!ai,
    subject,
    unread,
    pending: t.pendingOpCount > 0,
    lastMessageAt: t.lastMessageAt,
    accessibilityLabel: [unread ? "Unread." : null, `${name}, ${why}.`, what, subject]
      .filter(Boolean)
      .join(" "),
  };
}

/** Whether a handled entry still hides the thread (a newer message brings it back to Home). */
export function isHidden(
  handled: readonly HandledEntry[],
  thread: Pick<HomeThread, "_id" | "lastMessageAt">,
) {
  return handled.some((h) => h.id === thread._id && thread.lastMessageAt <= h.item.lastMessageAt);
}

/** The sections on screen, in `mail.home`'s order, without empty ones and without handled items. */
export function homeSections(
  data: HomeData | undefined,
  opts: {
    now: number;
    selfEmails: ReadonlySet<string>;
    what?: Readonly<Record<string, string>>;
    handled?: readonly HandledEntry[];
  },
): HomeSectionModel[] {
  const out: HomeSectionModel[] = [];
  for (const it of data?.items ?? []) {
    if (opts.handled && isHidden(opts.handled, it.thread)) continue;
    let sec = out.find((s) => s.id === it.section);
    if (!sec) {
      sec = { id: it.section, title: SECTION_TITLES[it.section], items: [] };
      out.push(sec);
    }
    sec.items.push(homeItemModel(it, opts));
  }
  return out;
}

const countOf = (sections: readonly HomeSectionModel[], id: HomeSection) =>
  sections.find((s) => s.id === id)?.items.length ?? 0;

/**
 * The sentence in place of the brief when AI is off or unavailable: "3 people are waiting on you. 2 important.
 * 1 back today." Nothing at all: "Nothing needs you right now."
 */
export function countSentence(sections: readonly HomeSectionModel[]): string {
  const reply = countOf(sections, "reply");
  const important = countOf(sections, "important");
  const today = countOf(sections, "today");
  if (reply + important + today === 0) return "Nothing needs you right now.";
  const parts = [
    reply === 0
      ? "Nobody is waiting on you."
      : reply === 1
        ? "1 person is waiting on you."
        : `${reply} people are waiting on you.`,
  ];
  if (important > 0) parts.push(`${important} important.`);
  if (today > 0) parts.push(`${today} back today.`);
  return parts.join(" ");
}

/** "Good morning" until noon, "Good afternoon" until 18:00, then "Good evening" (the user's zone). */
export function greeting(hour: number, firstName?: string | null): string {
  const g = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const name = firstName?.trim();
  return name ? `${g}, ${name}` : g;
}

/** The first word of the profile name; null without one (the email's local part is not a greeting). */
export function greetingName(name: string | null | undefined): string | null {
  const first = name?.trim().split(/\s+/)[0];
  return first || null;
}

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** "Tuesday 2 December" in the user's zone (the mono line under the greeting). */
export function homeDate(now: number, timeZone: string): string {
  const w = wallTime(now, timeZone);
  return `${DAY_NAMES[w.weekday]} ${w.day} ${MONTH_NAMES[w.month - 1]}`;
}

/** Local midnight of `now` in the user's zone: `mail.home`'s `dayStart`. */
export function dayStartOf(now: number, timeZone: string): number {
  const w = wallTime(now, timeZone);
  return zonedInstant(w.year, w.month, w.day, 0, 0, timeZone);
}

/** The next local midnight (when Home rolls over to a new day). */
export function nextDayStart(now: number, timeZone: string): number {
  const d = addDays(wallTime(now, timeZone), 1);
  return zonedInstant(d.year, d.month, d.day, 0, 0, timeZone);
}

const REST_WORDS: Record<string, [string, string]> = {
  important: ["important", "important"],
  personal: ["personal", "personal"],
  updates: ["update", "updates"],
  newsletters: ["newsletter", "newsletters"],
  promotions: ["promotion", "promotions"],
  receipts: ["receipt", "receipts"],
  calendar: ["invite", "invites"],
  notifications: ["notification", "notifications"],
  other: ["other", "other"],
};

/** "Also today 23 updates · 4 newsletters · 1 other", largest first; null when there is nothing else. */
export function restLine(rest: Readonly<Record<string, number>> | undefined): string | null {
  const parts = Object.entries(rest ?? {})
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([k, n]) => {
      const [one, many] = REST_WORDS[k] ?? [k, k];
      return `${n} ${n === 1 ? one : many}`;
    });
  return parts.length > 0 ? `Also today ${parts.join(" · ")}` : null;
}

// ───────────── handled ─────────────

/** Adds an entry, newest first (handling the same thread again replaces its entry). */
export function addHandled(list: readonly HandledEntry[], entry: HandledEntry): HandledEntry[] {
  return [entry, ...list.filter((h) => h.id !== entry.id)];
}

export function removeHandled(list: readonly HandledEntry[], id: string): HandledEntry[] {
  return list.filter((h) => h.id !== id);
}

/** "Archived · Travel plans" for a Handled row. */
export function handledText(h: HandledEntry): string {
  return `${h.verb} · ${h.item.subject}`;
}

// ───────────── the AI brief ─────────────

/** The brief's input items (packages/ai `BriefItem`: the triage headers and snippet, plus why and when). */
export function briefItems(items: readonly HomeApiItem[], selfEmails: ReadonlySet<string>): BriefItem[] {
  return items.map((it) => {
    const t = it.thread;
    const from = homeSender(t, selfEmails);
    const fromEmail = from?.email.toLowerCase();
    return {
      threadId: t._id,
      from: from ?? null,
      to: t.participants.filter((p) => p.email.toLowerCase() !== fromEmail).slice(0, 10),
      subject: t.subject,
      snippet: t.snippet,
      listId: null,
      isBulk: t.isBulk,
      hasAttachments: t.hasAttachments,
      reason: it.reason,
      at: homeAt(it),
    };
  });
}

/** What a brief was written for: the day and the threads it covered. */
export interface BriefCoverage {
  dayStart: number;
  ids: readonly string[];
}

/**
 * Whether the brief has to be written (again): none yet, a new day, or a conversation on Home that it does not
 * cover. Items leaving Home (handled, answered) do not cost another run.
 */
export function briefStale(
  cached: BriefCoverage | null | undefined,
  dayStart: number,
  ids: readonly string[],
): boolean {
  if (ids.length === 0) return false;
  if (!cached || cached.dayStart !== dayStart) return true;
  const covered = new Set(cached.ids);
  return ids.some((id) => !covered.has(id));
}

export interface BriefSegment {
  text: string;
  threadId: string | null;
}

/** The brief's segments with links only to items still on screen (a handled name reads as plain text). */
export function briefSegments(
  segments: readonly BriefSegment[],
  visibleIds: ReadonlySet<string>,
): BriefSegment[] {
  return segments.map((s) =>
    s.threadId && !visibleIds.has(s.threadId) ? { text: s.text, threadId: null } : s,
  );
}

// ───────────── avatars ─────────────

/** Up to two initials: "Lena Fischer" → "LF", "support@x.io" → "S". */
export function initials(name: string, email?: string | null): string {
  const words = name
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length > 0 && !name.includes("@"))
    return words
      .slice(0, 2)
      .map((w) => Array.from(w)[0]!.toUpperCase())
      .join("");
  const local = (email ?? name).split("@")[0] ?? "";
  const ch = Array.from(local.replace(/[^\p{L}\p{N}]/gu, ""))[0];
  return ch ? ch.toUpperCase() : "?";
}

/**
 * The addresses still to ask `POST /v1/avatars` for, lowercased and deduplicated, in batches of at most `max`
 * (the worker's limit is 50).
 */
export function avatarBatches(
  emails: readonly (string | null | undefined)[],
  known: (email: string) => boolean,
  max = 50,
): string[][] {
  const todo = [
    ...new Set(emails.flatMap((e) => (e ? [e.trim().toLowerCase()] : [])).filter((e) => e && !known(e))),
  ];
  const out: string[][] = [];
  for (let i = 0; i < todo.length; i += max) out.push(todo.slice(i, i + max));
  return out;
}
