// What the person did today, and how the page tells it. Pure: no React, no backend.
//
// An event is written once, when it happens, and taken out again by Undo or by a failure. The page is composed from
// the mail as it is plus these events, so a sentence is rewritten where it stood, in its own paragraph.
import {
  createStore,
  type PageParagraph,
  type PageSentence,
  type PastEvent,
  pastTense,
  type Run,
} from "@akatsuki/pilot";

export type PlaceOnPage = "needs" | "knowing" | "aside" | "also";

export type Undo =
  | { kind: "ops"; clientOpIds: string[] }
  | { kind: "snooze"; threadIds: string[] }
  | { kind: "send"; clientSendId: string }
  | { kind: "reminder"; threadIds: string[] }
  | { kind: "block"; senders: string[]; clientOpIds: string[] };

export interface DayEvent {
  id: string;
  at: number;
  event: PastEvent;
  /** The paragraph the conversation stood in. */
  place: PlaceOnPage;
  /** `lastMessageAt` when it was handled: something newer brings a conversation back. */
  seen: Record<string, number>;
  undo: Undo | null;
  /** A message inside its undo window is on its way, not sent. */
  state: "done" | "sending" | "scheduled";
}

const EMPTY: readonly DayEvent[] = [];
export const day = createStore<readonly DayEvent[]>(EMPTY);

export const addEvent = (e: DayEvent): void => day.set((list) => [...list, e]);
export const removeEvent = (id: string): void =>
  day.set((list) => (list.some((e) => e.id === id) ? list.filter((e) => e.id !== id) : list));
export const patchEvent = (id: string, patch: Partial<DayEvent>): void =>
  day.set((list) => list.map((e) => (e.id === id ? { ...e, ...patch } : e)));

/** A change the server refused did not happen: its conversation leaves the sentence that said so. */
export function takeOut(
  list: readonly DayEvent[],
  threadId: string,
  clientOpIds?: ReadonlySet<string>,
): readonly DayEvent[] {
  let changed = false;
  const next = list.flatMap((e) => {
    const mine =
      (e.undo?.kind === "ops" || e.undo?.kind === "block") &&
      e.event.threadIds.includes(threadId) &&
      (!clientOpIds || e.undo.clientOpIds.some((id) => clientOpIds.has(id)));
    if (!mine) return [e];
    changed = true;
    const threadIds = e.event.threadIds.filter((id) => id !== threadId);
    return threadIds.length === 0 ? [] : [{ ...e, event: { ...e.event, threadIds } }];
  });
  return changed ? next : list;
}

// ───────────── kept for the day, on this device ─────────────

const KEY = "ak:page-day";

/** The day is the person's: another user or another day starts empty. */
export function loadDay(userId: string, dayStart: number): void {
  let kept: DayEvent[] = [];
  try {
    const raw = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as {
      userId?: string;
      dayStart?: number;
      events?: DayEvent[];
    } | null;
    if (raw?.userId === userId && raw.dayStart === dayStart && Array.isArray(raw.events))
      // An undo window does not survive a reload; the message has gone.
      kept = raw.events.map((e) =>
        e.state === "sending"
          ? { ...e, state: "done", undo: null }
          : e.undo?.kind === "send"
            ? { ...e, undo: null }
            : e,
      );
  } catch {
    // Nothing kept.
  }
  day.set(kept.length > 0 ? kept : EMPTY);
}

export function saveDay(userId: string, dayStart: number, events: readonly DayEvent[]): void {
  try {
    if (events.length === 0) sessionStorage.removeItem(KEY);
    else sessionStorage.setItem(KEY, JSON.stringify({ userId, dayStart, events }));
  } catch {
    // Private mode: the day lasts until the page is closed.
  }
}

export function clearDay(): void {
  day.set(EMPTY);
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing kept.
  }
}

// ───────────── today, composed ─────────────

export interface TodaySentence extends PageSentence {
  /** Set on a sentence that says what was done. */
  did?: DayEvent;
}
export interface TodayParagraph extends Omit<PageParagraph, "kind" | "sentences"> {
  kind: PlaceOnPage;
  sentences: TodaySentence[];
}

export const didId = (e: DayEvent): string =>
  e.event.threadIds.length === 1 && e.event.kind !== "wrote" ? e.event.threadIds[0]! : `did:${e.id}`;

/** The latest event of every sentence, oldest first: an archived reply says that it was archived. */
export function latestOf(events: readonly DayEvent[]): DayEvent[] {
  const last = new Map<string, DayEvent>();
  for (const e of events) last.set(didId(e), e);
  // A conversation that was then handled together with others is told once, by the newer sentence.
  const list = [...last.values()];
  return list.filter(
    (e, i) =>
      e.event.threadIds.length === 0 ||
      !list.slice(i + 1).some((x) => e.event.threadIds.every((id) => x.event.threadIds.includes(id))),
  );
}

const LEADS: Partial<Record<PlaceOnPage, string>> = { also: "Also today." };
const PLACES: readonly PlaceOnPage[] = ["needs", "knowing", "aside", "also"];

/**
 * Puts what was done back where it stood. `paragraphs` is `buildPage` without events; `open` are the conversations
 * the run still has open, which are told by their own sentence again.
 */
export function weave(
  paragraphs: readonly PageParagraph[],
  events: readonly DayEvent[],
  order: readonly string[],
  ctx: { now: number; timeZone: string },
): TodayParagraph[] {
  const open = new Set(paragraphs.flatMap((p) => p.sentences.flatMap((s) => s.threadIds)));
  const rank = new Map(order.map((id, i) => [id, i]));
  const byPlace = new Map<PlaceOnPage, TodaySentence[]>();
  for (const e of latestOf(events)) {
    const ids = e.event.threadIds;
    if (ids.length > 0 && ids.every((id) => open.has(id))) continue;
    const place = byPlace.get(e.place) ?? [];
    place.push({
      id: didId(e),
      role: "done",
      ink: "faint",
      threadIds: [...ids],
      segments: [{ text: pastTense(e.event, ctx), threadIds: [...ids] }],
      did: e,
    });
    byPlace.set(e.place, place);
  }
  return PLACES.flatMap((kind): TodayParagraph[] => {
    const now = paragraphs.find((p) => p.kind === kind);
    const did = byPlace.get(kind) ?? [];
    if (!now && did.length === 0) return [];
    const lead = now?.sentences.filter((s) => s.role === "lead") ?? [];
    const text = LEADS[kind];
    if (lead.length === 0 && text)
      lead.push({
        id: `lead:${kind}`,
        role: "lead",
        ink: "faint",
        threadIds: [],
        segments: [{ text, threadIds: [] }],
      });
    const rest: TodaySentence[] = [...(now?.sentences.filter((s) => s.role !== "lead") ?? []), ...did];
    const placed = rest
      .map((s, i) => ({ s, at: rank.get(s.id) ?? order.length + i }))
      .sort((a, b) => a.at - b.at)
      .map((x) => x.s);
    return [{ kind, sentences: [...lead, ...placed] }];
  });
}

/** Reading order, kept across rewrites: what is new comes after what was there. */
export function keepOrderOf(
  paragraphs: readonly TodayParagraph[],
  before: readonly string[],
): readonly string[] {
  const ids = paragraphs.flatMap((p) => p.sentences.filter((s) => s.role !== "lead").map((s) => s.id));
  const have = new Set(before);
  const added = ids.filter((id) => !have.has(id));
  return added.length === 0 ? before : [...before, ...added];
}

export const placeOf = (run: Run, threadIds: readonly string[]): PlaceOnPage => {
  const has = (ids: readonly string[]) => threadIds.some((id) => ids.includes(id));
  if (has(run.decisions.map((d) => d.threadId))) return "needs";
  if (has(run.fyi.map((f) => f.threadId))) return "knowing";
  if (has(run.setAside.flatMap((g) => g.threadIds))) return "aside";
  return "also";
};
