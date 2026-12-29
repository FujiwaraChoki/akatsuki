// A list of mail under the days it came in, and the short time beside each line.
import { DAY_NAMES, daysBetween, MONTH_NAMES, zonedParts } from "@akatsuki/pilot";

const two = (n: number) => String(n).padStart(2, "0");

/** "Today", "Yesterday", "Monday", "Earlier in December", "November", "November 2025". */
export function dayTitle(at: number, now: number, tz: string): string {
  const days = daysBetween(at, now, tz);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  const p = zonedParts(at, tz);
  if (days < 7) return DAY_NAMES[p.weekday]!;
  const n = zonedParts(now, tz);
  const month = MONTH_NAMES[p.m - 1]!;
  if (p.y !== n.y) return `${month} ${p.y}`;
  return p.m === n.m ? `Earlier in ${month}` : month;
}

/** The time under a day that is named, else the date: "09:04", "12 Dec". */
export function lineWhen(at: number, now: number, tz: string): string {
  const p = zonedParts(at, tz);
  return daysBetween(at, now, tz) < 7
    ? `${two(p.h)}:${two(p.min)}`
    : `${p.d} ${MONTH_NAMES[p.m - 1]!.slice(0, 3)}`;
}

/** Neighbours with the same title stand under it once. */
export function groupBy<T>(rows: readonly T[], title: (row: T) => string): { title: string; rows: T[] }[] {
  const out: { title: string; rows: T[] }[] = [];
  for (const r of rows) {
    const t = title(r);
    const last = out.at(-1);
    if (last?.title === t) last.rows.push(r);
    else out.push({ title: t, rows: [r] });
  }
  return out;
}
