// All mail: the places, how a list is cut into days, and what one row says. Pure, tested in test/focus.
import { type Addr, SYS } from "@akatsuki/mail-model";
import {
  cleanSubject,
  DAY_NAMES,
  dayAndMonth,
  daysBetween,
  firstNameOf,
  MONTH_NAMES,
  nameOf,
  type PilotRow,
  personOf,
  zonedParts,
} from "@akatsuki/pilot";

export type PlaceId =
  | "inbox"
  | "starred"
  | "snoozed"
  | "scheduled"
  | "drafts"
  | "sent"
  | "all"
  | "archive"
  | "spam"
  | "trash";

export interface Place {
  id: PlaceId | "label";
  title: string;
  /** What `mail.listThreads` is asked for. */
  labelKey: string;
  /** What an empty place says. */
  empty: string;
}

export const PLACES: readonly Place[] = [
  {
    id: "inbox",
    title: "Inbox",
    labelKey: SYS.inbox,
    empty: "Nothing here. New mail arrives in this place.",
  },
  { id: "starred", title: "Starred", labelKey: SYS.starred, empty: "Nothing is starred." },
  {
    id: "snoozed",
    title: "Later",
    labelKey: SYS.snoozed,
    empty: "Nothing is put off. Later on a conversation brings it back when you want it.",
  },
  {
    id: "scheduled",
    title: "Scheduled",
    labelKey: "",
    empty: "Nothing is waiting to go out. Hold Send to choose a time.",
  },
  { id: "drafts", title: "Drafts", labelKey: SYS.drafts, empty: "Nothing is half written." },
  { id: "sent", title: "Sent", labelKey: SYS.sent, empty: "You have not sent anything yet." },
  { id: "archive", title: "Archive", labelKey: "all", empty: "Nothing is archived yet." },
  { id: "all", title: "All mail", labelKey: "all", empty: "No mail yet." },
  { id: "spam", title: "Spam", labelKey: SYS.spam, empty: "No spam." },
  { id: "trash", title: "Trash", labelKey: SYS.trash, empty: "The trash is empty." },
];

/** The place a link names: one of ours, or a label by its key. A label that is gone leads to the inbox. */
export function placeOf(
  id: string | undefined,
  labels: readonly { labelKey: string; name: string }[] | undefined,
): Place {
  if (id?.startsWith("l:")) {
    const label = labels?.find((l) => l.labelKey === id);
    if (label || !labels)
      return { id: "label", title: label?.name ?? "", labelKey: id, empty: "Nothing has this label." };
  }
  return PLACES.find((p) => p.id === id) ?? PLACES[0]!;
}

/** Archive is what is kept but in no other place: there is no label for that, so it is told from the row. */
const ELSEWHERE = [SYS.inbox, SYS.trash, SYS.spam, SYS.drafts, SYS.snoozed];
export const isArchived = (row: { labelKeys: readonly string[] }): boolean =>
  !row.labelKeys.some((k) => (ELSEWHERE as readonly string[]).includes(k)) &&
  // A message of your own that nobody answered was never in the inbox.
  !(row.labelKeys.includes(SYS.sent) && row.labelKeys.length === 1);

const pad = (n: number) => String(n).padStart(2, "0");
export const clockOf = (at: number, tz: string): string => {
  const p = zonedParts(at, tz);
  return `${pad(p.h)}:${pad(p.min)}`;
};

export interface MailLike extends PilotRow {
  accountId: string;
  sortAt: number;
  messageCount: number;
  draftCount: number;
  reminderAt?: number;
}

/** The heading a moment belongs under, past or to come, and how a row under it says the rest. */
export function dayOf(at: number, now: number, tz: string): { title: string; time: string } {
  const days = daysBetween(now, at, tz);
  const p = zonedParts(at, tz);
  const clock = clockOf(at, tz);
  if (days === 0) return { title: "Today", time: clock };
  if (days === -1) return { title: "Yesterday", time: clock };
  if (days === 1) return { title: "Tomorrow", time: clock };
  if (days > 1) {
    const day = DAY_NAMES[p.weekday]!;
    // The year is only said when it is not the next time this date comes round.
    const date = dayAndMonth(at, now, tz).replace(days < 300 ? / \d{4}$/ : /$^/, "");
    return { title: days < 7 ? day : `${day} ${date}`, time: clock };
  }
  if (days > -7) return { title: DAY_NAMES[p.weekday]!, time: clock };
  const month = MONTH_NAMES[p.m - 1]!;
  const same = p.y === zonedParts(now, tz).y;
  return {
    title: same ? month : `${month} ${p.y}`,
    time: `${p.d} ${month.slice(0, 3)}`,
  };
}

export type ListItem<T> = { kind: "day"; key: string; title: string } | { kind: "row"; key: string; row: T };

/** Rows with a heading before each new day (or month). The order of the rows is kept. */
export function inDays<T extends { _id: string }>(
  rows: readonly T[],
  at: (row: T) => number,
  now: number,
  tz: string,
): ListItem<T>[] {
  const out: ListItem<T>[] = [];
  let last = "";
  const used = new Set<string>();
  for (const row of rows) {
    const { title } = dayOf(at(row), now, tz);
    if (title !== last) {
      // The same heading again (rows out of order) needs a key of its own.
      let key = `day:${title}`;
      while (used.has(key)) key += "+";
      used.add(key);
      out.push({ kind: "day", key, title });
      last = title;
    }
    out.push({ kind: "row", key: row._id, row });
  }
  return out;
}

/** When a row belongs to: when it comes back in Later, when it arrived elsewhere. */
export const momentOf = (row: MailLike, place: Place["id"]): number =>
  place === "snoozed" ? (row.snoozedUntil ?? row.reminderAt ?? row.sortAt) : row.sortAt;

/** Who a row is with: one person by the whole name, several by their first names. */
export function whoOf(row: MailLike, mine: ReadonlySet<string>, place: Place["id"]): string {
  const others = row.participants.filter((p) => !mine.has(p.email.toLowerCase()));
  if (place === "sent" || place === "drafts") {
    if (others.length === 0) return "To nobody yet";
    return `To ${namesOf(others)}`;
  }
  if (others.length <= 1 || row.isBulk) return nameOf(personOf(row, mine));
  return namesOf(others);
}

export function namesOf(people: readonly Addr[]): string {
  if (people.length === 1) return nameOf(people[0]);
  const names = people.map(firstNameOf);
  return names.length > 3
    ? `${names.slice(0, 2).join(", ")} and ${names.length - 2} others`
    : names.join(", ").replace(/, ([^,]*)$/, " and $1");
}

export interface RowWords {
  who: string;
  /** What this person waits for, as on the stage. Only where somebody waits. */
  ask?: string;
  subject: string;
  /** The beginning of the text, when it says more than the subject does. */
  text: string;
  time: string;
  unread: boolean;
  starred: boolean;
  file: boolean;
  spoken: string;
}

const GREETING =
  /^(?:hi|hello|hey|dear|(?:good )?(?:morning|afternoon|evening)|hallo|ciao|salut|bonjour|hoi|liebe[rs]?|guten (?:tag|morgen|abend))\b[^,.!:?\n]{0,40}[,.!:]\s*/i;
/** Beside a longer subject there is only room for a scrap, and a scrap says nothing. */
const ROOM = 30;

/** The first words that say something: without the greeting, and nothing at all where they could not be read. */
export function preview(text: string, subject: string): string {
  if (subject.length > ROOM) return "";
  const plain = text.replace(/\s+/g, " ").trim().replace(GREETING, "");
  return plain === subject ? "" : plain.charAt(0).toUpperCase() + plain.slice(1);
}

export function rowWords(
  row: MailLike,
  ctx: {
    now: number;
    tz: string;
    mine: ReadonlySet<string>;
    place: Place["id"];
    asks?: ReadonlyMap<string, string>;
  },
): RowWords {
  const { time, title } = dayOf(momentOf(row, ctx.place), ctx.now, ctx.tz);
  const who = whoOf(row, ctx.mine, ctx.place);
  const subject = cleanSubject(row.subject) || "No subject";
  const unread = row.unreadCount > 0 || row.labelKeys.includes(SYS.unread);
  const starred = row.labelKeys.includes(SYS.starred);
  const file = !!row.hasAttachments;
  const ask = ctx.asks?.get(row._id);
  const when = ctx.place === "snoozed" ? `Comes back ${title}, ${time}` : `${title}, ${time}`;
  return {
    who,
    ...(ask && { ask }),
    subject,
    text: ask ? "" : preview(row.snippet, subject),
    time,
    unread,
    starred,
    file,
    spoken: [
      unread && "Unread",
      who,
      ask?.replace(/\.$/, ""),
      subject,
      when,
      starred && "Starred",
      file && "Has a file",
    ]
      .filter(Boolean)
      .join(". "),
  };
}

// ───────────── drafts ─────────────

export interface DraftMetaLike {
  accountId: string;
  clientDraftId: string;
  threadId?: string;
  replyToMessageId?: string;
  subject: string;
  to: readonly Addr[];
  cc: readonly Addr[];
  updatedAt: number;
}

/** What is typed on this device and may not be anywhere else yet. */
export interface LocalDraft {
  /** The key of the letter: the conversation it answers, or `letter:<clientDraftId>`. */
  key: string;
  clientDraftId: string;
  threadId?: string;
  accountId: string | null;
  subject: string;
  to: readonly Addr[];
  text: string;
  at: number;
}

export interface DraftRow {
  _id: string;
  who: string;
  subject: string;
  text: string;
  at: number;
  accountId: string | null;
  /** How to open it: from this device, by its id, or by adopting the provider's copy. */
  local?: LocalDraft;
  meta?: DraftMetaLike;
  thread?: MailLike;
}

const same = (a: string, b: string) => cleanSubject(a).toLowerCase() === cleanSubject(b).toLowerCase();

/**
 * One row per draft, newest first. The same letter can be known three times: on this device, in Akatsuki's list, and
 * as a conversation in the provider's Drafts.
 */
export function draftRows(
  local: readonly LocalDraft[],
  metas: readonly DraftMetaLike[],
  threads: readonly MailLike[],
  mine: ReadonlySet<string>,
): DraftRow[] {
  const left = new Set(threads);
  const rows: DraftRow[] = [];
  const threadFor = (d: { threadId?: string; accountId: string | null; subject: string }) => {
    for (const t of left)
      if (
        d.threadId
          ? t._id === d.threadId
          : // A letter of its own, which came back from the provider as a conversation of nothing but drafts.
            t.accountId === d.accountId && t.draftCount >= t.messageCount && same(t.subject, d.subject)
      ) {
        left.delete(t);
        return t;
      }
    return undefined;
  };
  const to = (list: readonly Addr[]) => (list.length ? `To ${namesOf(list)}` : "To nobody yet");
  const known = new Set<string>();
  for (const l of local) {
    known.add(l.clientDraftId);
    const meta = metas.find((m) => m.clientDraftId === l.clientDraftId);
    rows.push({
      _id: l.clientDraftId,
      who: to(l.to),
      subject: cleanSubject(l.subject) || "No subject",
      text: preview(l.text, cleanSubject(l.subject)),
      at: Math.max(l.at, meta?.updatedAt ?? 0),
      accountId: l.accountId,
      local: l,
      ...(meta && { meta }),
      thread: threadFor({ ...l, threadId: l.threadId ?? meta?.threadId }),
    });
  }
  for (const m of metas) {
    if (known.has(m.clientDraftId)) continue;
    const thread = threadFor(m);
    rows.push({
      _id: m.clientDraftId,
      who: to([...m.to, ...m.cc]),
      subject: cleanSubject(m.subject) || "No subject",
      text: thread && !m.replyToMessageId ? preview(thread.snippet, cleanSubject(m.subject)) : "",
      at: m.updatedAt,
      accountId: m.accountId,
      meta: m,
      thread,
    });
  }
  for (const t of left)
    rows.push({
      _id: t._id,
      who: whoOf(t, mine, "drafts"),
      subject: cleanSubject(t.subject) || "No subject",
      text: preview(t.snippet, cleanSubject(t.subject)),
      at: t.sortAt,
      accountId: t.accountId,
      thread: t,
    });
  return rows.sort((a, b) => b.at - a.at);
}

// ───────────── several at once ─────────────

/** "3 conversations", "One conversation". */
export const howMany = (n: number): string => (n === 1 ? "One conversation" : `${n} conversations`);

/** What the line says when only some mailboxes could do it. */
export const partly = (done: number, all: number): string =>
  `${done} of ${all} done. The mailbox of the others cannot do this.`;
