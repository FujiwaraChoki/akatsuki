// The index: which mail stands in it (a place or a label), in which order (by date, by person), and under which heading
// each entry comes. Pure.
import { SYS } from "@akatsuki/mail-model";
import {
  type Addr,
  cleanSubject,
  daysBetween,
  MONTH_NAMES,
  nameOf,
  type PilotRow,
  personOf,
  zonedParts,
} from "./pilot.ts";

export type PlaceId =
  | "inbox"
  | "starred"
  | "snoozed"
  | "scheduled"
  | "drafts"
  | "sent"
  | "archive"
  | "all"
  | "spam"
  | "trash";

export interface PlaceInfo {
  id: PlaceId | "label";
  title: string;
  /** The view of `mail.listThreads`; null: it holds no conversations (scheduled letters). */
  labelKey: string | null;
  /** What a swipe all the way, and the crimson button of a selection, does here. */
  main: "archive" | "trash" | "moveToInbox" | "unsnooze" | "notSpam" | "untrash";
  empty: string;
  /** Under it, quieter. */
  hint: string;
}

export const PLACES: readonly PlaceInfo[] = [
  {
    id: "inbox",
    title: "Inbox",
    labelKey: SYS.inbox,
    main: "archive",
    empty: "The inbox is empty.",
    hint: "What you archived is in Archive.",
  },
  {
    id: "starred",
    title: "Starred",
    labelKey: SYS.starred,
    main: "archive",
    empty: "Nothing has a star.",
    hint: "Hold an entry to give it one.",
  },
  {
    id: "snoozed",
    title: "Later",
    labelKey: SYS.snoozed,
    main: "unsnooze",
    empty: "Nothing was put off.",
    hint: "Swipe an entry to the left to put it off.",
  },
  {
    id: "scheduled",
    title: "Scheduled",
    labelKey: null,
    main: "archive",
    empty: "No letter is waiting for its time.",
    hint: "Hold Send to choose when a letter goes.",
  },
  {
    id: "drafts",
    title: "Drafts",
    labelKey: SYS.drafts,
    main: "trash",
    empty: "No letter was left unfinished.",
    hint: "A letter you close before sending is kept here.",
  },
  {
    id: "sent",
    title: "Sent",
    labelKey: SYS.sent,
    main: "trash",
    empty: "You have not sent anything yet.",
    hint: "What you send appears here.",
  },
  {
    id: "archive",
    title: "Archive",
    labelKey: "all",
    main: "moveToInbox",
    empty: "The archive is empty.",
    hint: "What you archive is kept here.",
  },
  {
    id: "all",
    title: "All mail",
    labelKey: "all",
    main: "archive",
    empty: "There is no mail here yet.",
    hint: "It appears as it is fetched.",
  },
  {
    id: "spam",
    title: "Spam",
    labelKey: SYS.spam,
    main: "notSpam",
    empty: "No spam.",
    hint: "What you report ends up here.",
  },
  {
    id: "trash",
    title: "Trash",
    labelKey: SYS.trash,
    main: "untrash",
    empty: "The trash is empty.",
    hint: "Your provider empties it by itself after a while.",
  },
];

export function placeOfRoute(
  params: { place?: string; label?: string },
  labels: readonly { _id: string; labelKey: string; name: string }[],
): PlaceInfo {
  const label = params.label ? labels.find((l) => l._id === params.label) : undefined;
  if (params.place === "label" || params.label)
    return {
      id: "label",
      title: label?.name ?? "Label",
      labelKey: label?.labelKey ?? "l:none",
      main: "archive",
      empty: label ? `Nothing is labelled ${label.name}.` : "This label is not here any more.",
      hint: "Hold an entry to label it.",
    };
  return PLACES.find((p) => p.id === params.place) ?? (PLACES[0] as PlaceInfo);
}

type Keyed = Pick<PilotRow, "labelKeys">;
/** "All" is asked for the archive: what is neither waiting, nor sent only, nor thrown away. */
export function belongs(place: PlaceInfo["id"], row: Keyed): boolean {
  const has = (k: string) => row.labelKeys.includes(k);
  if (place === "all") return !has(SYS.spam) && !has(SYS.trash);
  if (place !== "archive") return true;
  if ([SYS.inbox, SYS.snoozed, SYS.spam, SYS.trash, SYS.drafts].some(has)) return false;
  return !has(SYS.sent) || row.labelKeys.some((k) => k.startsWith("l:"));
}

export type Item<R> =
  | { kind: "head"; key: string; title: string }
  /** A person of the index, with their conversations below. */
  | { kind: "person"; key: string; who: Addr; count: number }
  | { kind: "entry"; key: string; row: R; at: number; under: boolean }
  /** The rest of a person's conversations. */
  | { kind: "more"; key: string; person: string; count: number };

/** The heading a time stands under: days for a week, then months, then years. */
export function headOf(at: number, now: number, timeZone: string): string {
  const days = -daysBetween(now, at, timeZone);
  const then = zonedParts(at, timeZone);
  const today = zonedParts(now, timeZone);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days === -1) return "Tomorrow";
  if (Math.abs(days) < 7) return new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "long" }).format(at);
  const month = MONTH_NAMES[then.m - 1] as string;
  if (then.y === today.y && then.m === today.m) return days > 0 ? `Earlier in ${month}` : `Later in ${month}`;
  return then.y === today.y || days < 0 ? month : `${month} ${then.y}`;
}

export function byDate<R extends PilotRow>(
  rows: readonly R[],
  now: number,
  timeZone: string,
  at: (row: R) => number = (r) => r.lastMessageAt,
): Item<R>[] {
  const out: Item<R>[] = [];
  let head = "";
  for (const row of rows) {
    const time = at(row);
    const title = headOf(time, now, timeZone);
    if (title !== head) out.push({ kind: "head", key: `h:${title}:${out.length}`, title });
    head = title;
    out.push({ kind: "entry", key: row._id, row, at: time, under: false });
  }
  return out;
}

/** How many conversations a person shows before "more". */
export const SHOWN = 3;

/** "Lopez, Ana" and "Ana Lopez" stand under A: people are looked for by the name they are called by. */
const sortName = (who: Addr): string => {
  const name = nameOf(who);
  const comma = /^([^,]+), ?([^,]+)$/.exec(name);
  return (comma ? `${comma[2]} ${comma[1]}` : name).replace(/^["'(]+/, "");
};
const letterOf = (name: string): string => {
  const c = name.normalize("NFD").replace(/\p{M}/gu, "").charAt(0).toUpperCase();
  return /[A-Z]/.test(c) ? c : "#";
};

export function byPerson<R extends PilotRow>(
  rows: readonly R[],
  myEmails: ReadonlySet<string>,
  open: ReadonlySet<string> = new Set(),
): Item<R>[] {
  const people = new Map<string, { who: Addr; rows: R[] }>();
  for (const row of rows) {
    const who = personOf(row, myEmails) ?? { email: "" };
    const key = who.email.toLowerCase();
    const p = people.get(key);
    if (p) {
      p.rows.push(row);
      if (!p.who.name && who.name) p.who = who;
    } else people.set(key, { who, rows: [row] });
  }
  const sorted = [...people].sort(([, a], [, b]) => {
    const x = sortName(a.who);
    const y = sortName(b.who);
    const other = Number(letterOf(x) === "#") - Number(letterOf(y) === "#");
    return other || x.localeCompare(y, "en", { sensitivity: "base" });
  });
  const out: Item<R>[] = [];
  let head = "";
  for (const [key, p] of sorted) {
    const letter = letterOf(sortName(p.who));
    if (letter !== head) out.push({ kind: "head", key: `h:${letter}`, title: letter });
    head = letter;
    out.push({ kind: "person", key: `p:${key}`, who: p.who, count: p.rows.length });
    const all = open.has(key) || p.rows.length <= SHOWN + 1;
    for (const row of all ? p.rows : p.rows.slice(0, SHOWN))
      out.push({ kind: "entry", key: row._id, row, at: row.lastMessageAt, under: true });
    if (!all) out.push({ kind: "more", key: `m:${key}`, person: key, count: p.rows.length - SHOWN });
  }
  return out;
}

/** What an entry says after the name. */
export const lineOf = (row: Pick<PilotRow, "subject" | "snippet">): string =>
  cleanSubject(row.subject) || row.snippet.replace(/\s+/g, " ").trim() || "No subject";
