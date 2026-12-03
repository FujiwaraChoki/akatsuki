// Home (D-140), the pure parts: greeting, the count sentence shown without AI, the "Also today" line, and the
// merge that keeps a conversation on screen for the session after it was read (opening an item marks it read,
// and unread is part of why some items are on Home; it should only leave when it is handled).
import { HOME_SECTIONS, type HomeReason, type HomeSection, SYS } from "@akatsuki/mail-model";
import type { ThreadRow } from "../backend/types.ts";
import { wallToUtc, zonedParts } from "../mail/snoozeTimes.ts";

export interface HomeItemView {
  thread: ThreadRow;
  section: HomeSection;
  reason: HomeReason;
}

export const SECTION_TITLE: Record<HomeSection, string> = {
  reply: "Waiting on you",
  important: "Important",
  today: "Back today",
};

/** Start of the local day in `tz` (ms). */
export function dayStartOf(now: number, tz: string): number {
  const p = zonedParts(now, tz);
  return wallToUtc(p.y, p.m, p.d, 0, 0, tz);
}

/** "Good morning, Sam" (morning 5–11, afternoon 12–17, evening otherwise). */
export function greeting(now: number, tz: string, name?: string | null): string {
  const h = zonedParts(now, tz).h;
  const part = h >= 5 && h < 12 ? "morning" : h >= 12 && h < 18 ? "afternoon" : "evening";
  const first = name?.trim().split(/\s+/)[0];
  return first ? `Good ${part}, ${first}` : `Good ${part}`;
}

/** "Wednesday, 2 December". */
export function homeDate(now: number, tz: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: tz,
  }).format(now);
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many.replace("{n}", String(n)));
const NUMBER_WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
const count = (n: number) => NUMBER_WORDS[n] ?? String(n);

/** The brief without AI: "Three people are waiting on you. One important, two back today." */
export function countSentence(items: readonly HomeItemView[]): string {
  const by = (s: HomeSection) => items.filter((i) => i.section === s).length;
  const reply = by("reply");
  const important = by("important");
  const today = by("today");
  if (reply + important + today === 0) return "Nothing needs you right now.";
  const rest = [
    important ? `${count(important).toLowerCase()} important` : null,
    today ? `${count(today).toLowerCase()} back today` : null,
  ].filter(Boolean);
  const tail = rest.length ? `${rest.join(", ")}.` : "";
  if (!reply) return `${tail.charAt(0).toUpperCase()}${tail.slice(1)}`;
  const head = plural(reply, "One person is waiting on you.", `${count(reply)} people are waiting on you.`);
  return tail ? `${head} ${tail.charAt(0).toUpperCase()}${tail.slice(1)}` : head;
}

const CATEGORY_WORD: Record<string, [string, string]> = {
  updates: ["update", "updates"],
  newsletters: ["newsletter", "newsletters"],
  promotions: ["promotion", "promotions"],
  receipts: ["receipt", "receipts"],
  calendar: ["invite", "invites"],
  notifications: ["notification", "notifications"],
  personal: ["personal", "personal"],
  important: ["important", "important"],
  other: ["other", "other"],
};
const CATEGORY_ORDER = Object.keys(CATEGORY_WORD);

/** "23 updates · 4 newsletters · 2 other", largest first, or null when nothing else came in today. */
export function restLine(rest: Record<string, number>): string | null {
  const parts = Object.entries(rest)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1] || CATEGORY_ORDER.indexOf(a[0]) - CATEGORY_ORDER.indexOf(b[0]))
    .map(([c, n]) => {
      const [one, many] = CATEGORY_WORD[c] ?? [c, c];
      return `${n} ${n === 1 ? one : many}`;
    });
  return parts.length ? parts.join(" · ") : null;
}

const sortKey = (i: HomeItemView) =>
  i.section === "reply"
    ? i.thread.lastMessageAt
    : i.section === "today"
      ? -(i.thread.returnedAt ?? 0)
      : -i.thread.lastMessageAt;

/** Screen order (`buildHome`'s): sections, then reply oldest first, important newest first, today by return. */
export function orderHome(items: HomeItemView[]): HomeItemView[] {
  return items
    .map((x, i) => ({ x, i }))
    .sort(
      (a, b) =>
        HOME_SECTIONS.indexOf(a.x.section) - HOME_SECTIONS.indexOf(b.x.section) ||
        sortKey(a.x) - sortKey(b.x) ||
        a.i - b.i,
    )
    .map(({ x }) => x);
}

/** Still something Home would show if it were unread: in the inbox, not snoozed, and not answered by the user. */
export function stillOpen(t: ThreadRow, myEmails: ReadonlySet<string>): boolean {
  if (!t.labelKeys.includes(SYS.inbox)) return false;
  if (t.snoozedUntil !== undefined || t.labelKeys.includes("sys:snoozed")) return false;
  const from = t.lastFrom?.email.toLowerCase();
  return !(from !== undefined && myEmails.has(from));
}

/**
 * The items on screen: the server's, plus the ones shown earlier this session that dropped off only because they
 * were read (`seen`, with their freshest rows), minus the ones handled here (they fold into "Handled").
 */
export function mergeHome(
  server: readonly HomeItemView[],
  seen: ReadonlyMap<string, HomeItemView>,
  handled: ReadonlySet<string>,
  myEmails: ReadonlySet<string>,
): HomeItemView[] {
  const ids = new Set(server.map((i) => i.thread._id as string));
  const kept = [...seen.values()].filter((i) => !ids.has(i.thread._id) && stillOpen(i.thread, myEmails));
  return orderHome([...server, ...kept]).filter((i) => !handled.has(i.thread._id));
}
