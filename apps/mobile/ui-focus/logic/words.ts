// The sentences of the stage: what this person wants and by when, when they wrote, who gets the reply.

import type { Addr } from "@akatsuki/mail-model";
import { DAY_NAMES, dayAndMonth, daysBetween, listSome, wallToUtc, zonedParts } from "@akatsuki/pilot";

const pad = (n: number) => String(n).padStart(2, "0");

/** "5 January": the year only when it is needed to know which one. */
const dayName = (at: number, now: number, timeZone: string): string => {
  const text = dayAndMonth(at, now, timeZone);
  return Math.abs(daysBetween(now, at, timeZone)) < 180 ? text.replace(/ \d{4}$/, "") : text;
};

/** "by today", "by tomorrow", "by Thursday", "by 5 January" for a YYYY-MM-DD day; null when it has passed. */
export function byDay(due: string, now: number, timeZone: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(due);
  if (!m) return null;
  const at = wallToUtc(Number(m[1]), Number(m[2]), Number(m[3]), 12, 0, timeZone);
  const days = daysBetween(now, at, timeZone);
  if (days < 0) return null;
  if (days === 0) return "today";
  if (days === 1) return "by tomorrow";
  if (days < 7) return `by ${DAY_NAMES[zonedParts(at, timeZone).weekday]}`;
  return `by ${dayName(at, now, timeZone)}`;
}

/** The ask as one sentence with its deadline: "Choose 11 or 18 January, today." */
export function askSentence(
  ask: string,
  due: string | null | undefined,
  now: number,
  timeZone: string,
): string {
  const by = due ? byDay(due, now, timeZone) : null;
  const text = ask.trim();
  // The ask already names its day, or is a question: adding to it would read twice or break it.
  if (
    !by ||
    /[?]$/.test(text) ||
    text.toLowerCase().includes(by.replace(/^by /, "").toLowerCase()) ||
    /\b(?:today|tomorrow|tonight|by (?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/i.test(text)
  )
    return text;
  return `${text.replace(/[.!]$/, "")}, ${by}.`;
}

/** "07:05" today, "Yesterday, 17:58", "Monday, 10:12", "18 December". */
export function whenWritten(at: number, now: number, timeZone: string): string {
  const p = zonedParts(at, timeZone);
  const clock = `${pad(p.h)}:${pad(p.min)}`;
  const days = daysBetween(at, now, timeZone);
  if (days <= 0) return clock;
  if (days === 1) return `Yesterday, ${clock}`;
  if (days < 7) return `${DAY_NAMES[p.weekday]}, ${clock}`;
  return dayName(at, now, timeZone);
}

/** The name in running text: "Ravi", or the whole address. */
export function callName(a: Addr): string {
  const name = a.name?.trim();
  return name ? (name.split(/\s+/)[0] ?? name) : a.email;
}

/** "Ravi Menon", "Tomas and Aiko", "Tomas, Aiko and 2 others". Null when nobody. */
export function recipients(list: readonly Addr[]): string | null {
  if (list.length === 0) return null;
  if (list.length === 1) return list[0]!.name?.trim() || list[0]!.email;
  const names = list.map(callName);
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  if (names.length === 3) return `${names[0]}, ${names[1]} and ${names[2]}`;
  return `${names[0]}, ${names[1]} and ${names.length - 2} others`;
}

/** The time a snoozed or scheduled thing happens, for a row: "Thu 24 December, 08:00". */
export function exactTime(at: number, now: number, timeZone: string): string {
  const p = zonedParts(at, timeZone);
  const clock = `${pad(p.h)}:${pad(p.min)}`;
  const days = daysBetween(now, at, timeZone);
  if (days === 0) return `Today, ${clock}`;
  if (days === 1) return `Tomorrow, ${clock}`;
  return `${DAY_NAMES[p.weekday]!.slice(0, 3)} ${dayName(at, now, timeZone)}, ${clock}`;
}

/** Which words of `next` were not in `previous`, as pieces of `next` in order: joined they are `next` again. */
export function changedPieces(previous: string, next: string): { text: string; changed: boolean }[] {
  const cut = (s: string) => s.match(/\s+|[^\s]+/g) ?? [];
  const a = cut(previous).filter((w) => w.trim());
  const b = cut(next);
  const words = b.filter((w) => w.trim());
  // Longest common subsequence; letters are short, but a very long one is simply shown without marks.
  if (a.length * words.length > 400_000) return [{ text: next, changed: false }];
  const w = words.length + 1;
  const table = new Uint16Array((a.length + 1) * w);
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = words.length - 1; j >= 0; j--)
      table[i * w + j] =
        a[i] === words[j]
          ? table[(i + 1) * w + j + 1]! + 1
          : Math.max(table[(i + 1) * w + j]!, table[i * w + j + 1]!);
  const kept = new Set<number>();
  for (let i = 0, j = 0; i < a.length && j < words.length; ) {
    if (a[i] === words[j]) {
      kept.add(j);
      i++;
      j++;
    } else if (table[(i + 1) * w + j]! >= table[i * w + j + 1]!) i++;
    else j++;
  }
  const out: { text: string; changed: boolean }[] = [];
  let j = 0;
  for (const piece of b) {
    // Space belongs to whatever came before it, so a run of new words is one piece.
    const changed = piece.trim() ? !kept.has(j++) : (out.at(-1)?.changed ?? false);
    const last = out.at(-1);
    if (last && last.changed === changed) last.text += piece;
    else out.push({ text: piece, changed });
  }
  return out;
}

/** "Noah, Aiko and two more also wrote." */
export function fyiSentence(names: readonly string[]): string {
  return `${listSome(names, 2)} also wrote.`;
}

/** What a mailbox is called: the name the person gave it, else the address without its domain noise. */
export function accountName(a: { email: string; displayName?: string } | undefined): string {
  return a?.displayName?.trim() || a?.email || "";
}
