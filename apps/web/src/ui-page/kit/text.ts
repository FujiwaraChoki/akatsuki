// Quotation marks and times the way the page writes them: "07:05", "Monday 18:20", "3 October". One voice with the sentences.
import { daysBetween } from "@akatsuki/pilot";

const cache = new Map<string, Intl.DateTimeFormat>();
const part = (ms: number, tz: string, name: string, options: Intl.DateTimeFormatOptions): string => {
  const key = `${tz}|${name}`;
  let f = cache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat("en-GB", { ...options, timeZone: tz });
    cache.set(key, f);
  }
  return f.format(ms);
};

/** "07:05" */
export const clock = (ms: number, tz: string): string =>
  part(ms, tz, "clock", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const weekday = (ms: number, tz: string) => part(ms, tz, "weekday", { weekday: "long" });
const year = (ms: number, tz: string) => part(ms, tz, "year", { year: "numeric" });
const dayMonth = (ms: number, tz: string) => part(ms, tz, "day", { day: "numeric", month: "long" });

/** When a message was written: "07:05", "Yesterday 18:20", "Monday 18:20", "3 October", "3 October 2025". */
export function stamp(ms: number, now: number, tz: string): string {
  const ago = -daysBetween(now, ms, tz);
  if (ago === 0) return clock(ms, tz);
  if (ago === 1) return `Yesterday ${clock(ms, tz)}`;
  if (ago > 1 && ago < 7) return `${weekday(ms, tz)} ${clock(ms, tz)}`;
  return year(ms, tz) === year(now, tz) ? dayMonth(ms, tz) : `${dayMonth(ms, tz)} ${year(ms, tz)}`;
}

/** The date at the end of an entry: "07:05", "3 Oct", "3 Oct 2025". */
export function entryDate(ms: number, now: number, tz: string): string {
  if (daysBetween(now, ms, tz) === 0) return clock(ms, tz);
  const short = part(ms, tz, "short", { day: "numeric", month: "short" });
  return year(ms, tz) === year(now, tz) ? short : `${short} ${year(ms, tz)}`;
}

/** "Wednesday 23 December 2026, 07:05" */
export const fullStamp = (ms: number, tz: string): string =>
  `${weekday(ms, tz)} ${dayMonth(ms, tz)} ${year(ms, tz)}, ${clock(ms, tz)}`;

/** The exact moment behind a choice: "18:00", "Mon 08:00", "30 Oct 08:00". */
export function moment(ms: number, now: number, tz: string): string {
  const days = daysBetween(now, ms, tz);
  if (days === 0) return clock(ms, tz);
  if (days > 0 && days < 7) return `${part(ms, tz, "wd", { weekday: "short" })} ${clock(ms, tz)}`;
  if (days > 0 && days < 300)
    return `${part(ms, tz, "short", { day: "numeric", month: "short" })} ${clock(ms, tz)}`;
  return `${entryDate(ms, now, tz)} ${clock(ms, tz)}`;
}

/** Quotation marks and apostrophes as a printer sets them. */
export const typeset = (text: string): string =>
  text
    .replace(/(^|[\s([“])"/g, "$1“")
    .replace(/"/g, "”")
    .replace(/(^|[\s([“])'(?=\S)/g, "$1‘")
    .replace(/'/g, "’");

/** "23 December 2026" */
export const fullDay = (ms: number, tz: string): string => `${dayMonth(ms, tz)} ${year(ms, tz)}`;
