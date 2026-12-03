// Home (D-140): which inbox conversations need the user, and why. Rust twin: crates/core::model::home. Both run
// fixtures/home.json. Pure: the caller passes the day boundary, so a Convex query stays deterministic and cached.
//
// A thread is on Home when it is in the inbox, not snoozed, and one of these holds (first match wins):
//   today      returnedAt ≥ dayStart                          a snooze or reminder brought it back today
//   (none)     the newest message is from the user            they already answered; nothing to do
//   reply      triage.needsReply                              a person asked the user something (AI triage)
//   important  the sender is a VIP                            senderPrefs.vip, address or @domain
//   important  triage.category = important, unread            AI triage
//   important  sys:important, unread, not triaged             the provider's own flag (Gmail Important, $Important)
//   reply      unread, not bulk, not triaged                  AI off or not triaged yet: a person wrote directly
// and, for every section but today, the newest message is at most WINDOW_MS old.
// Everything else unread from the last day is counted by triage category in `rest` ("23 updates").
import { domainOf } from "./rules.ts";
import type { TriageCategory } from "./types.ts";

export type HomeSection = "reply" | "important" | "today";
export type HomeReason = "asked" | "unanswered" | "vip" | "important" | "provider_important" | "returned";

/** What Home sees of a thread (a subset of `ThreadRow`). */
export interface HomeFacts {
  labelKeys: readonly string[];
  lastFrom?: { email: string };
  lastMessageAt: number;
  unreadCount: number;
  isBulk: boolean;
  triage?: { category: TriageCategory | string; needsReply: boolean };
  snoozedUntil?: number;
  returnedAt?: number;
}

export interface HomeContext {
  /** Start of the user's local day (ms). "Back today" and the `rest` counts use it. */
  dayStart: number;
  /** The user's own addresses (accounts and identities), lowercased. */
  myEmails: ReadonlySet<string>;
  /** VIP senders: lowercased addresses and `@domain` entries. */
  vips: ReadonlySet<string>;
}

export interface HomeEntry {
  section: HomeSection;
  reason: HomeReason;
}

/** Conversations older than this (by their newest message) leave Home, except ones that came back today. */
export const HOME_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
/** Section order on screen. */
export const HOME_SECTIONS: readonly HomeSection[] = ["reply", "important", "today"];

export function isVip(email: string | undefined, vips: ReadonlySet<string>): boolean {
  if (!email) return false;
  const e = email.toLowerCase();
  return vips.has(e) || vips.has(`@${domainOf(e)}`);
}

/** Why a thread is on Home, or null when it is not. */
export function homeEntry(t: HomeFacts, ctx: HomeContext): HomeEntry | null {
  if (!t.labelKeys.includes("sys:inbox")) return null;
  if (t.snoozedUntil !== undefined || t.labelKeys.includes("sys:snoozed")) return null;
  if (t.returnedAt !== undefined && t.returnedAt >= ctx.dayStart)
    return { section: "today", reason: "returned" };
  const from = t.lastFrom?.email.toLowerCase();
  if (from !== undefined && ctx.myEmails.has(from)) return null;
  if (t.lastMessageAt < ctx.dayStart - HOME_WINDOW_MS) return null;
  const unread = t.unreadCount > 0;
  if (t.triage?.needsReply) return { section: "reply", reason: "asked" };
  if (isVip(from, ctx.vips)) return { section: "important", reason: "vip" };
  if (t.triage)
    return t.triage.category === "important" && unread ? { section: "important", reason: "important" } : null;
  if (unread && t.labelKeys.includes("sys:important"))
    return { section: "important", reason: "provider_important" };
  if (unread && !t.isBulk && from !== undefined) return { section: "reply", reason: "unanswered" };
  return null;
}

/** The `rest` bucket of a thread that is not on Home: its triage category when it is unread and from today. */
export function homeRestCategory(t: HomeFacts, ctx: HomeContext): string | null {
  if (!t.labelKeys.includes("sys:inbox") || t.unreadCount === 0 || t.lastMessageAt < ctx.dayStart)
    return null;
  if (t.snoozedUntil !== undefined || t.labelKeys.includes("sys:snoozed")) return null;
  const from = t.lastFrom?.email.toLowerCase();
  if (from !== undefined && ctx.myEmails.has(from)) return null;
  return t.triage?.category ?? "other";
}

export interface HomeItem<T> extends HomeEntry {
  thread: T;
}

export interface HomeView<T> {
  /** In section order; within a section: reply oldest first (longest waiting), important newest first,
   * today by when it came back, newest first. */
  items: HomeItem<T>[];
  /** Unread inbox mail from today that is not on Home, by triage category ("other" when not triaged). */
  rest: Record<string, number>;
}

const sortKey = (section: HomeSection, t: HomeFacts) =>
  section === "reply" ? t.lastMessageAt : section === "today" ? -(t.returnedAt ?? 0) : -t.lastMessageAt;

/** Home for a set of inbox threads. Ties keep the input order. */
export function buildHome<T extends HomeFacts>(threads: readonly T[], ctx: HomeContext): HomeView<T> {
  const items: (HomeItem<T> & { i: number })[] = [];
  const rest: Record<string, number> = {};
  threads.forEach((thread, i) => {
    const e = homeEntry(thread, ctx);
    if (e) items.push({ ...e, thread, i });
    else {
      const c = homeRestCategory(thread, ctx);
      if (c) rest[c] = (rest[c] ?? 0) + 1;
    }
  });
  items.sort(
    (a, b) =>
      HOME_SECTIONS.indexOf(a.section) - HOME_SECTIONS.indexOf(b.section) ||
      sortKey(a.section, a.thread) - sortKey(b.section, b.thread) ||
      a.i - b.i,
  );
  return { items: items.map(({ i: _i, ...x }) => x), rest };
}

const HOUR_MS = 60 * 60 * 1000;

/** "just now", "1 hour ago", "5 hours ago", "yesterday", "3 days ago" (Rust `home_ago`). */
export function homeAgo(at: number, now: number): string {
  const d = Math.max(0, now - at);
  if (d < HOUR_MS) return "just now";
  if (d < 24 * HOUR_MS) {
    const h = Math.floor(d / HOUR_MS);
    return h === 1 ? "1 hour ago" : `${h} hours ago`;
  }
  const days = Math.floor(d / (24 * HOUR_MS));
  return days === 1 ? "yesterday" : `${days} days ago`;
}

/**
 * The quiet line next to the sender on Home (same on every platform). `at` is the newest message's time, or for
 * `returned` the time it came back.
 */
export function homeWhy(reason: HomeReason, at: number, now: number): string {
  switch (reason) {
    case "asked":
      return `asked you ${homeAgo(at, now)}`;
    case "unanswered":
      return `wrote ${homeAgo(at, now)}`;
    case "vip":
      return "VIP";
    case "important":
      return "important";
    case "provider_important":
      return "marked important";
    case "returned":
      return `back ${homeAgo(at, now)}`;
  }
}
