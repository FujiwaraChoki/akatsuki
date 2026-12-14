// Display formatting: dates in the user's time zone (profiles.timezone, §1.3), sender lists, sizes.
import type { ThreadRow } from "../backend/types.ts";

type FmtKind = "day" | "time" | "year" | "md" | "mdy" | "full" | "wk" | "time24";

const FMT_OPTS: Record<FmtKind, Intl.DateTimeFormatOptions> = {
  day: { year: "numeric", month: "2-digit", day: "2-digit" },
  time: { hour: "numeric", minute: "2-digit" },
  year: { year: "numeric" },
  md: { month: "short", day: "numeric" },
  mdy: { month: "short", day: "numeric", year: "numeric" },
  full: { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" },
  wk: { weekday: "short" },
  time24: { hour: "2-digit", minute: "2-digit", hourCycle: "h23" },
};

const cache = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string, kind: FmtKind): Intl.DateTimeFormat {
  const key = `${tz}|${kind}`;
  let f = cache.get(key);
  if (!f) {
    const opts = FMT_OPTS[kind];
    try {
      f = new Intl.DateTimeFormat(undefined, { ...opts, timeZone: tz });
    } catch {
      f = new Intl.DateTimeFormat(undefined, opts);
    }
    cache.set(key, f);
  }
  return f;
}

function dayKey(ms: number, tz: string): string {
  return fmt(tz, "day").format(ms);
}

let cachedNowMin = -1;
let cachedNowTz = "";
let cachedNowDay = "";
let cachedNowYear = "";

function refreshNowCache(now: number, tz: string): void {
  const min = Math.floor(now / 60_000);
  if (min === cachedNowMin && tz === cachedNowTz) return;
  cachedNowMin = min;
  cachedNowTz = tz;
  cachedNowDay = dayKey(now, tz);
  cachedNowYear = fmt(tz, "year").format(now);
}

function nowDayKey(now: number, tz: string): string {
  refreshNowCache(now, tz);
  return cachedNowDay;
}

function nowYearKey(now: number, tz: string): string {
  refreshNowCache(now, tz);
  return cachedNowYear;
}

/** List date: "14:05" today, "Oct 3" this year, "Oct 3, 2025" before. */
export function listDate(ms: number, now: number, tz: string): string {
  if (dayKey(ms, tz) === nowDayKey(now, tz)) return fmt(tz, "time").format(ms);
  const sameYear = fmt(tz, "year").format(ms) === nowYearKey(now, tz);
  return fmt(tz, sameYear ? "md" : "mdy").format(ms);
}

/** Thread view date: "Tue, Oct 3, 14:05". */
export function fullDate(ms: number, tz: string): string {
  return fmt(tz, "full").format(ms);
}

/** A message's time in the reader: "10:56 AM" today, "Tue 10:56 AM" this week, then "Oct 3" / "Oct 3, 2025". */
export function messageWhen(ms: number, now: number, tz: string): string {
  const time = fmt(tz, "time").format(ms);
  if (dayKey(ms, tz) === nowDayKey(now, tz)) return time;
  if (now - ms < 6 * 86_400_000 && ms <= now) return `${fmt(tz, "wk").format(ms)} ${time}`;
  return listDate(ms, now, tz);
}

/** Picker time: "18:00" today, "Wed 08:00" this week, "Oct 30 08:00" later (mono, SPEC §3.7). */
export function pickerWhen(ms: number, now: number, tz: string): string {
  const time = fmt(tz, "time24").format(ms);
  if (dayKey(ms, tz) === nowDayKey(now, tz)) return time;
  if (ms - now < 6.5 * 86_400_000) return `${fmt(tz, "wk").format(ms)} ${time}`;
  return `${fmt(tz, "md").format(ms)} ${time}`;
}

/**
 * The sender column: the other people first ("Mara Okafor" alone, "Mara, Jun" when several), "me" last for
 * the account's own addresses, at most three names.
 */
export function sendersLabel(
  row: Pick<ThreadRow, "participants" | "lastFrom">,
  myEmails: ReadonlySet<string>,
): string {
  const people = row.lastFrom ? [row.lastFrom, ...row.participants] : row.participants;
  const others: { name?: string; email: string }[] = [];
  let me = false;
  for (const p of people) {
    if (myEmails.has(p.email.toLowerCase())) me = true;
    else if (!others.some((o) => o.email === p.email)) others.push(p);
  }
  const names =
    others.length === 1
      ? [displayName(others[0])]
      : others.map((p) => firstName(p.name) || p.email.split("@")[0] || p.email);
  const shown = [...new Set(names)].slice(0, me ? 2 : 3);
  if (me) shown.push("me");
  return shown.join(", ") || "(no sender)";
}

/**
 * Whose avatar leads a row: the last sender unless that is the account itself, else the first other participant,
 * else the account (a thread with only yourself in it).
 */
export function rowPerson(
  row: Pick<ThreadRow, "participants" | "lastFrom">,
  myEmails: ReadonlySet<string>,
): { name?: string; email: string } | undefined {
  const mine = (p: { email: string }) => myEmails.has(p.email.toLowerCase());
  if (row.lastFrom && !mine(row.lastFrom)) return row.lastFrom;
  return row.participants.find((p) => !mine(p)) ?? row.lastFrom ?? row.participants[0];
}

export function displayName(p: { name?: string; email: string } | undefined): string {
  if (!p) return "(unknown sender)";
  return p.name?.trim() || p.email;
}

function firstName(name: string | undefined): string {
  const n = name?.trim();
  if (!n) return "";
  return n.includes(" ") && !n.includes(",") ? n.split(/\s+/)[0]! : n;
}

export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** "99+" above the server cap, like `Badge`. */
export function countLabel(n: number): string {
  return n >= 100 ? "99+" : String(n);
}

/** `nowAt` for `search.threads`, rounded down to the minute so the query cache stays warm (§11.1). */
export function minuteNow(now: number = Date.now()): number {
  return now - (now % 60_000);
}
