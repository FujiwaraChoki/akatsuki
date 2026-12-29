// How the index is divided: by day, then by month, or by the first letter of a name.
import { dayAndMonth, daysBetween, nameOf, personOf } from "@akatsuki/pilot";
import type { ThreadRow } from "../../backend/types.ts";

export interface Group<T> {
  title: string;
  rows: T[];
}

const monthOf = (ms: number, now: number, tz: string): string => {
  const month = (at: number, o: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-GB", { ...o, timeZone: tz }).format(at);
  const same = month(ms, { year: "numeric" }) === month(now, { year: "numeric" });
  const name = month(ms, { month: "long" });
  if (same) return name === month(now, { month: "long" }) ? `Earlier in ${name}` : name;
  return `${name} ${month(ms, { year: "numeric" })}`;
};

export function dayTitle(ms: number, now: number, tz: string): string {
  const days = daysBetween(now, ms, tz);
  if (days === 0) return "Today";
  if (days === -1) return "Yesterday";
  if (days === 1) return "Tomorrow";
  // The next January needs no year.
  if (days > 1)
    return days < 7
      ? weekday(ms, tz)
      : days < 300
        ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: tz }).format(ms)
        : dayAndMonth(ms, now, tz);
  return days > -7 ? weekday(ms, tz) : monthOf(ms, now, tz);
}
const weekday = (ms: number, tz: string): string =>
  new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: tz }).format(ms);

export function byDate<T>(rows: readonly T[], at: (row: T) => number, now: number, tz: string): Group<T>[] {
  const groups = new Map<string, Group<T>>();
  for (const row of rows) {
    const title = dayTitle(at(row), now, tz);
    const g = groups.get(title);
    if (g) g.rows.push(row);
    else groups.set(title, { title, rows: [row] });
  }
  return [...groups.values()];
}

/** A to Z by the name of the person, their newest conversation first. Names that begin otherwise stand at the end. */
export function byPerson(rows: readonly ThreadRow[], myEmails: ReadonlySet<string>): Group<ThreadRow>[] {
  const named = rows.map((row) => ({ row, name: nameOf(personOf(row, myEmails)) }));
  named.sort(
    (a, b) =>
      a.name.localeCompare(b.name, "en", { sensitivity: "base" }) ||
      b.row.lastMessageAt - a.row.lastMessageAt,
  );
  const groups = new Map<string, Group<ThreadRow>>();
  for (const { row, name } of named) {
    const first = name.normalize("NFD").charAt(0).toUpperCase();
    const title = /[A-Z]/.test(first) ? first : "0 to 9";
    const g = groups.get(title);
    if (g) g.rows.push(row);
    else groups.set(title, { title, rows: [row] });
  }
  const list = [...groups.values()];
  return [...list.filter((g) => g.title.length === 1), ...list.filter((g) => g.title.length > 1)];
}
