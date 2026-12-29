// Times as Page writes them: day before month, 24 hours. Pure.
import { dayAndMonth, daysBetween, onPhrase } from "./pilot.ts";

/** For the end of a line, back and ahead: "07:38", "Mon", "11 Dec", "11 Dec 2025". */
export function rowDate(at: number, now: number, timeZone: string): string {
  const format = (o: Intl.DateTimeFormatOptions, t = at) =>
    new Intl.DateTimeFormat("en-GB", { timeZone, ...o }).format(t);
  const days = -daysBetween(now, at, timeZone);
  if (days === 0) return format({ hour: "2-digit", minute: "2-digit" });
  if (Math.abs(days) < 7) return format({ weekday: "short" });
  // What comes in the next months needs no year; what is past does.
  const year = format({ year: "numeric" }) !== format({ year: "numeric" }, now) && (days > 0 || days < -180);
  return format({ day: "numeric", month: "short", ...(year && { year: "numeric" }) });
}

/**
 * For an entry of the index. Under a heading that names the day only the time is missing; under a month, or a person,
 * the day is.
 */
export function entryDate(at: number, now: number, timeZone: string, alone = false): string {
  const days = Math.abs(daysBetween(now, at, timeZone));
  if (alone || days >= 7) return rowDate(at, now, timeZone);
  return new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" }).format(at);
}

/** "just now", "20 minutes ago", "yesterday", "on 4 December". */
export function ago(at: number, now: number, timeZone: string): string {
  const minutes = Math.round((now - at) / 60_000);
  if (minutes < 2) return "just now";
  if (minutes < 60) return `${minutes} minutes ago`;
  const days = -daysBetween(now, at, timeZone);
  if (days === 0) {
    const hours = Math.round(minutes / 60);
    return hours === 1 ? "an hour ago" : `${hours} hours ago`;
  }
  if (days === 1) return "yesterday";
  return `on ${dayAndMonth(at, now, timeZone)}`;
}

/** When a letter leaves, always with the minute: "on Sunday at 08:00". */
export function leaves(at: number, now: number, timeZone: string): string {
  const phrase = onPhrase(at, now, timeZone);
  if (/\d:\d/.test(phrase)) return phrase;
  const clock = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" }).format(at);
  return `${phrase} at ${clock}`;
}
