// The month of the time picker as rows of seven days, Monday first. Pure.
import { addDays, type Day, wallToUtc } from "./pilot.ts";

export interface MonthDay extends Day {
  /** Before today: it can be read but not chosen. */
  gone: boolean;
}

export const sameDay = (a: Day | null, b: Day | null): boolean =>
  !!a && !!b && a.y === b.y && a.m === b.m && a.d === b.d;

/** Weeks of a month; days of its neighbours are null. */
export function weeksOf(year: number, month: number, today: Day): (MonthDay | null)[][] {
  const lead = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const now = Date.UTC(today.y, today.m - 1, today.d);
  const days: (MonthDay | null)[] = [
    ...Array<null>(lead).fill(null),
    ...Array.from({ length: count }, (_, i) => ({
      y: year,
      m: month,
      d: i + 1,
      gone: Date.UTC(year, month - 1, i + 1) < now,
    })),
  ];
  while (days.length % 7 !== 0) days.push(null);
  return Array.from({ length: days.length / 7 }, (_, i) => days.slice(i * 7, i * 7 + 7));
}

export const stepMonth = (at: { y: number; m: number }, by: 1 | -1): { y: number; m: number } => {
  const m = at.m + by;
  return m === 0 ? { y: at.y - 1, m: 12 } : m === 13 ? { y: at.y + 1, m: 1 } : { y: at.y, m };
};

/** Times offered for a day: whole ones that are still ahead. */
export function timesOf(day: Day, now: number, timeZone: string): { label: string; at: number }[] {
  return [
    ["Morning", 8],
    ["Noon", 12],
    ["Afternoon", 15],
    ["Evening", 18],
  ]
    .map(([label, h]) => ({
      label: label as string,
      at: wallToUtc(day.y, day.m, day.d, h as number, 0, timeZone),
    }))
    .filter((t) => t.at > now + 60_000);
}

export { addDays };
