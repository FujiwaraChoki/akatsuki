// Dates as a person says them.
import { DAY_NAMES, dayAndMonth, daysBetween, zonedParts } from "@akatsuki/pilot";

const two = (n: number) => String(n).padStart(2, "0");

/** "09:04", "Yesterday, 16:20", "Monday, 11:05", "12 December, 08:15". */
export function sentWhen(at: number, now: number, tz: string): string {
  const p = zonedParts(at, tz);
  const clock = `${two(p.h)}:${two(p.min)}`;
  const days = daysBetween(at, now, tz);
  if (days <= 0) return clock;
  if (days === 1) return `Yesterday, ${clock}`;
  if (days < 7) return `${DAY_NAMES[p.weekday]}, ${clock}`;
  return `${dayAndMonth(at, now, tz)}, ${clock}`;
}

/** When it is needed, short enough to be read with the ask: "By noon today.", "By Friday." The mail has the rest. */
export function dueSentence(d: { text: string; due: string }, now: number, tz: string): string {
  const [y, m, day] = d.due.split("-").map(Number) as [number, number, number];
  const at = Date.UTC(y, m - 1, day, 11);
  const days = daysBetween(now, at, tz);
  const clock = d.text.match(/\bnoon\b|\b\d{1,2}[:.]\d{2}\b/i)?.[0].toLowerCase();
  const when =
    days === 0
      ? "today"
      : days === 1
        ? "tomorrow"
        : days > 1 && days < 7
          ? DAY_NAMES[new Date(at).getUTCDay()]!
          : dayAndMonth(at, now, tz);
  if (days < 0) return days === -1 ? "It was due yesterday." : `It was due on ${dayAndMonth(at, now, tz)}.`;
  return !clock ? `By ${when}.` : days <= 1 ? `By ${clock} ${when}.` : `By ${when}, ${clock}.`;
}
