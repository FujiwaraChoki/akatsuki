// The Focus run: the inbox sorted into decisions (one on screen at a time), mail worth reading, and mail set
// aside by kind. Every unread inbox conversation lands in exactly one of `decisions`, `fyi`, `setAside` and
// `handled`; nothing is dropped. Which conversations need the user, and why, is `mail.home`'s decision (D-140);
// this module only orders them and lets a thread brief say that nothing is asked.
import type { ThreadBrief } from "@akatsuki/ai";
import { formatDay, type HomeReason, isVip, SYS } from "@akatsuki/mail-model";
import type { Addr, PilotHomeItem, PilotRow } from "./types.ts";
import { CATEGORY_NOUNS, capitalize, countOf, listSome, nameOf, personOf, shortNameOf } from "./words.ts";

export interface RunMail<T extends PilotRow> {
  /** `mail.home`'s items (`HomeResult["items"]`). */
  items: readonly PilotHomeItem<T>[];
  /** The unread inbox (`sys:inbox`, `unreadOnly`), all pages loaded so far. */
  inbox: readonly T[];
}

export interface RunContext {
  now: number;
  timeZone: string;
  /** The user's own addresses, lowercased. */
  myEmails: ReadonlySet<string>;
  /** VIP senders: lowercased addresses and `@domain` entries. */
  vips?: ReadonlySet<string>;
}

export type RunPlace = "run" | "fyi" | "aside";

/** What happened on this device since the run was opened. Plain data: keep it in a `createStore`. */
export interface RunSession {
  /** The conversation on screen; null starts at the first. */
  current: string | null;
  /** Handled here. A newer message than `lastMessageAt` brings the conversation back. */
  handled: readonly { threadId: string; lastMessageAt: number; place: RunPlace }[];
  /** Taken back here (`unhandle`), with the place each belongs to: undoing "Later" makes no decision of it. */
  undone?: RunSession["handled"];
  /** The order already shown, so a brief that arrives late does not move people around. */
  order: readonly string[];
}

export const NEW_SESSION: RunSession = { current: null, handled: [], order: [] };

export interface Person {
  name: string;
  /** What a sentence calls them: "Ravi", and the whole name of a company or a list. */
  firstName: string;
  email: string | null;
}

export interface Decision<T extends PilotRow = PilotRow> {
  threadId: string;
  thread: T;
  reason: HomeReason;
  person: Person;
  vip: boolean;
  /** Someone is waiting for an answer. False for mail that only came back or stands out. */
  needsAnswer: boolean;
  /** The first thing the brief says is asked; null until a brief is there, or when it asks nothing. */
  ask: string | null;
  /** The next date the brief found: its words and the day as YYYY-MM-DD. */
  deadline: { text: string; due: string } | null;
}

export interface FyiItem<T extends PilotRow = PilotRow> {
  threadId: string;
  thread: T;
  person: Person;
  vip: boolean;
}

export type AsideKind = "newsletters" | "receipts" | "notifications" | "promotions" | "updates" | "other";
export const ASIDE_KINDS: readonly AsideKind[] = [
  "newsletters",
  "receipts",
  "notifications",
  "promotions",
  "updates",
  "other",
];

export interface AsideGroup<T extends PilotRow = PilotRow> {
  kind: AsideKind;
  /** "Newsletters", "Lists and services" (kind `other`: all of them while nothing is sorted). */
  title: string;
  count: number;
  /** "six newsletters", "one receipt". */
  phrase: string;
  /** Senders, newest first, each once. */
  names: string[];
  /** "Stratechery, The Browser and four more". */
  line: string;
  threads: T[];
  threadIds: string[];
  /** "Archive 6". */
  button: string;
}

export interface Run<T extends PilotRow = PilotRow> {
  decisions: Decision<T>[];
  /** The one on screen; null when nothing is left to decide. */
  current: Decision<T> | null;
  /** 1-based, handled ones included: "2 of 5" while the second person is on screen. */
  position: { index: number; total: number; text: string } | null;
  fyi: FyiItem<T>[];
  setAside: AsideGroup<T>[];
  /** Conversations of this input that were handled here and have nothing newer. */
  handled: string[];
}

export function personFor(row: PilotRow, myEmails: ReadonlySet<string>): Person {
  const a: Addr | null = personOf(row, myEmails);
  return { name: nameOf(a), firstName: shortNameOf(row, a), email: a?.email.toLowerCase() ?? null };
}

const isUnread = (t: PilotRow) => t.unreadCount > 0 || t.labelKeys.includes(SYS.unread);
const GROUPED: ReadonlySet<string> = new Set(ASIDE_KINDS.filter((k) => k !== "other"));

/** The set-aside group of a conversation nobody has to act on, or null when a person should see it. */
export function asideKind(t: Pick<PilotRow, "triage" | "isBulk">): AsideKind | null {
  const category = t.triage?.category;
  if (category !== undefined && GROUPED.has(category)) return category as AsideKind;
  // Personal, important and calendar mail is worth reading even when it came through a list.
  return t.isBulk && (category === undefined || category === "other") ? "other" : null;
}

/** Whether a Home item is a decision. A finished brief knows better than the headers. */
function decides(item: PilotHomeItem, brief: ThreadBrief | undefined): { run: boolean; answer: boolean } {
  const asked = !!brief && brief.asks.length > 0;
  switch (item.reason) {
    case "asked":
      return { run: true, answer: true };
    // The person asked to see it again: that is a decision even when nobody waits.
    case "returned":
      return { run: true, answer: asked || !!item.thread.triage?.needsReply };
    case "unanswered":
      return brief ? { run: asked, answer: asked } : { run: true, answer: true };
    // Triage ran and said no reply is needed, so only a brief can put these in the run.
    case "important":
      return { run: asked, answer: asked };
    case "vip":
    case "provider_important":
      return brief || item.thread.triage || item.thread.isBulk
        ? { run: asked, answer: asked }
        : { run: true, answer: false };
  }
}

/** The earliest date that is not older than the conversation's newest message. */
function deadlineOf(brief: ThreadBrief | undefined, lastMessageAt: number, tz: string): Decision["deadline"] {
  if (!brief) return null;
  const since = formatDay(lastMessageAt, tz);
  const dates = brief.deadlines.flatMap((d) =>
    d.due && /^\d{4}-\d{2}-\d{2}$/.test(d.due) && d.due >= since ? [{ text: d.text, due: d.due }] : [],
  );
  return dates.sort((a, b) => a.due.localeCompare(b.due))[0] ?? null;
}

const orderKey = (d: Decision) => [d.needsAnswer ? 0 : 1, d.deadline?.due ?? "9999", d.vip ? 0 : 1] as const;

/**
 * Sorts the mail. `briefs` holds the finished thread briefs by thread id (only finished ones: half a brief would
 * say that nothing is asked). Order: people who need an answer, by deadline, then VIPs, then who has waited
 * longest; after them what came back or stands out. An order already shown in this session stays.
 */
export function buildRun<T extends PilotRow>(
  mail: RunMail<T>,
  briefs: ReadonlyMap<string, ThreadBrief>,
  session: RunSession,
  ctx: RunContext,
): Run<T> {
  const vips = ctx.vips ?? new Set<string>();
  const handledAt = new Map(session.handled.map((h) => [h.threadId, h]));
  const seen = new Set<string>();
  const handled: string[] = [];
  /** True once per conversation, and only when it was not handled here. */
  const take = (t: T): boolean => {
    if (seen.has(t._id)) return false;
    seen.add(t._id);
    const h = handledAt.get(t._id);
    // The person's own reply is not news.
    const mine = ctx.myEmails.has(t.lastFrom?.email.toLowerCase() ?? "");
    if (!h || (t.lastMessageAt > h.lastMessageAt && !mine)) return true;
    handled.push(t._id);
    return false;
  };

  const decisions: Decision<T>[] = [];
  const rest: T[] = [];
  /** Worth reading whatever its kind. */
  const read = new Set<string>();
  const undone = new Map((session.undone ?? []).map((h) => [h.threadId, h.place]));
  for (const item of mail.items) {
    const t = item.thread;
    if (!take(t)) continue;
    const brief = briefs.get(t._id);
    const was = item.reason === "returned" ? undone.get(t._id) : undefined;
    if (was && was !== "run") {
      rest.push(t);
      if (was === "fyi") read.add(t._id);
      continue;
    }
    const { run, answer } = decides(item, brief);
    // What is on screen stays on screen, also when its brief arrives and asks nothing.
    if (!run && session.current !== t._id) {
      rest.push(t);
      read.add(t._id);
      continue;
    }
    const person = personFor(t, ctx.myEmails);
    decisions.push({
      threadId: t._id,
      thread: t,
      reason: item.reason,
      person,
      vip: item.reason === "vip" || isVip(person.email ?? undefined, vips),
      needsAnswer: answer,
      ask: brief?.asks[0] ?? null,
      deadline: deadlineOf(brief, t.lastMessageAt, ctx.timeZone),
    });
  }
  for (const t of mail.inbox) if (t.labelKeys.includes(SYS.inbox) && isUnread(t) && take(t)) rest.push(t);

  const shown = new Map(session.order.map((id, i) => [id, i]));
  decisions.sort((a, b) => {
    const x = shown.get(a.threadId) ?? Number.POSITIVE_INFINITY;
    const y = shown.get(b.threadId) ?? Number.POSITIVE_INFINITY;
    if (x !== y) return x - y;
    const [a0, a1, a2] = orderKey(a);
    const [b0, b1, b2] = orderKey(b);
    return a0 - b0 || a1.localeCompare(b1) || a2 - b2 || a.thread.lastMessageAt - b.thread.lastMessageAt;
  });

  rest.sort((a, b) => b.lastMessageAt - a.lastMessageAt);
  const fyi: FyiItem<T>[] = [];
  const groups = new Map<AsideKind, T[]>();
  for (const t of rest) {
    const kind = read.has(t._id) ? null : asideKind(t);
    if (kind) groups.set(kind, [...(groups.get(kind) ?? []), t]);
    else {
      const person = personFor(t, ctx.myEmails);
      fyi.push({ threadId: t._id, thread: t, person, vip: isVip(person.email ?? undefined, vips) });
    }
  }

  const current = decisions.find((d) => d.threadId === session.current) ?? decisions[0] ?? null;
  // A handled conversation that came back is counted where it is now, not twice.
  const open = new Set(decisions.map((d) => d.threadId));
  const before = session.handled.filter((h) => h.place === "run" && !open.has(h.threadId)).length;
  const index = current ? before + decisions.indexOf(current) + 1 : 0;
  const total = before + decisions.length;
  return {
    decisions,
    current,
    position: current ? { index, total, text: `${index} of ${total}` } : null,
    fyi,
    setAside: ASIDE_KINDS.flatMap((kind) => {
      const rows = groups.get(kind);
      return rows ? [asideGroup(kind, rows, ctx.myEmails)] : [];
    }),
    handled,
  };
}

/** One set-aside group from its conversations, newest first (also after one was taken out). */
export function asideGroup<T extends PilotRow>(
  kind: AsideKind,
  rows: readonly T[],
  myEmails: ReadonlySet<string>,
): AsideGroup<T> {
  const names = [...new Set(rows.map((t) => personFor(t, myEmails).name))];
  const [one, many] = CATEGORY_NOUNS[kind]!;
  return {
    kind,
    title: kind === "other" ? "Lists and services" : capitalize(kind),
    count: rows.length,
    phrase: countOf(rows.length, one, many),
    names,
    line: listSome(names, 2),
    threads: [...rows],
    threadIds: rows.map((t) => t._id),
    button: `Archive ${rows.length}`,
  };
}

// ───────────── moving through the run ─────────────

/** Remembers the order on screen. Call it with the first run shown, and again when new people joined. */
export function keepOrder(session: RunSession, run: Run): RunSession {
  const ids = run.decisions.map((d) => d.threadId);
  const known = new Set([...ids, ...session.handled.map((h) => h.threadId)]);
  // Handled people keep their place, so undo puts them back where they were.
  const kept = session.order.filter((id) => known.has(id));
  const order = [...kept, ...ids.filter((id) => !kept.includes(id))];
  return order.length === session.order.length && order.every((id, i) => id === session.order[i])
    ? session
    : { ...session, order };
}

/** Skip: the next person without deciding. After the last one it starts over with who is left. */
export function skip(session: RunSession, run: Run, by: 1 | -1 = 1): RunSession {
  const ids = run.decisions.map((d) => d.threadId);
  const i = ids.indexOf(run.current?.threadId ?? "");
  return { ...keepOrder(session, run), current: ids[(i + by + ids.length) % ids.length] ?? null };
}

export const jumpTo = (session: RunSession, run: Run, threadId: string): RunSession => ({
  ...keepOrder(session, run),
  current: threadId,
});

/** Marks conversations handled (sent, archived, snoozed…) and moves on when the one on screen was among them. */
export function handle(session: RunSession, run: Run, threadIds: readonly string[]): RunSession {
  const ids = new Set(threadIds);
  const places: [RunPlace, readonly PilotRow[]][] = [
    ["run", run.decisions.map((d) => d.thread)],
    ["fyi", run.fyi.map((f) => f.thread)],
    ["aside", run.setAside.flatMap((g) => g.threads)],
  ];
  const added = places.flatMap(([place, rows]) =>
    rows
      .filter((t) => ids.has(t._id))
      .map((t) => ({ threadId: t._id, lastMessageAt: t.lastMessageAt, place })),
  );
  const order = run.decisions.map((d) => d.threadId);
  let current = run.current?.threadId ?? null;
  if (current && ids.has(current)) {
    const i = order.indexOf(current);
    const next = [...order.slice(i + 1), ...order.slice(0, i)].find((id) => !ids.has(id));
    current = next ?? null;
  }
  const again = new Set(added.map((a) => a.threadId));
  return {
    ...keepOrder(session, run),
    current,
    handled: [...session.handled.filter((h) => !again.has(h.threadId)), ...added],
  };
}

/** Undo of `handle`: the conversations return, and the first of them is on screen if it belongs to the run. */
export function unhandle(session: RunSession, threadIds: readonly string[]): RunSession {
  const ids = new Set(threadIds);
  const back = session.handled.filter((h) => ids.has(h.threadId));
  return {
    ...session,
    handled: session.handled.filter((h) => !ids.has(h.threadId)),
    undone: [...(session.undone ?? []).filter((h) => !ids.has(h.threadId)), ...back],
    current: back.find((h) => h.place === "run")?.threadId ?? session.current,
  };
}
