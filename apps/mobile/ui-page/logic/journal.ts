// What was done today, and how it stands on the page. An entry is written when a gesture runs and taken out when it is
// undone; `writePage` puts each one where its sentence stood, so the page rewrites itself in the past tense. Pure.
import {
  type Brief as _Brief,
  buildPage,
  cleanSubject,
  type PageParagraph,
  type PageSentence,
  type PastEvent,
  type PilotRow,
  pastObject,
  type Run,
  type RunSession,
} from "./pilot.ts";

export type Place = "needs" | "knowing" | "aside";

export interface JournalEntry {
  id: string;
  event: PastEvent;
  place: Place;
  /** `lastMessageAt` of each conversation when it was handled: something newer brings it back. */
  seen: Record<string, number>;
  /** `leaving`: a message inside its undo time. It has not been sent, so nothing says that it was. */
  state: "leaving" | "done";
  at: number;
}

export const without = (list: readonly JournalEntry[], id: string): JournalEntry[] =>
  list.filter((e) => e.id !== id);
export const settled = (list: readonly JournalEntry[], id: string): JournalEntry[] =>
  list.map((e) => (e.id === id ? { ...e, state: "done" as const } : e));

/** The run's session: what was handled here does not need the person any more. */
export function sessionOf(entries: readonly JournalEntry[], order: readonly string[]): RunSession {
  return {
    current: null,
    order,
    handled: entries.flatMap((e) =>
      Object.entries(e.seen).map(([threadId, lastMessageAt]) => ({
        threadId,
        lastMessageAt,
        place: e.place === "needs" ? ("run" as const) : e.place === "knowing" ? "fyi" : "aside",
      })),
    ),
  };
}

export function placeOf(run: Run<PilotRow>, threadIds: readonly string[]): Place {
  const ids = new Set(threadIds);
  if (run.decisions.some((d) => ids.has(d.threadId))) return "needs";
  if (run.fyi.some((f) => ids.has(f.threadId))) return "knowing";
  return run.setAside.some((g) => g.threadIds.some((id) => ids.has(id))) ? "aside" : "needs";
}

/** A message that waits out its undo time, said as what it is. */
export function leavingText(event: PastEvent): string {
  const to = event.names.length > 0 ? event.names.join(" and ") : "them";
  return event.kind === "wrote" ? `Sending your letter to ${to}.` : `Sending your answer to ${to}.`;
}

/** Answers given today from somewhere else (another device, or before the app was started again). */
export function answeredElsewhere(
  rows: readonly (PilotRow & { messageCount: number })[],
  entries: readonly JournalEntry[],
  ctx: { dayStart: number; myEmails: ReadonlySet<string> },
): JournalEntry[] {
  const known = new Set(entries.flatMap((e) => e.event.threadIds));
  return rows
    .filter(
      (r) =>
        r.lastMessageAt >= ctx.dayStart &&
        !known.has(r._id) &&
        !!r.lastFrom &&
        ctx.myEmails.has(r.lastFrom.email.toLowerCase()),
    )
    .sort((a, b) => a.lastMessageAt - b.lastMessageAt)
    .map((r) => ({
      id: `sent:${r._id}`,
      event:
        r.messageCount > 1
          ? { kind: "replied" as const, ...pastObject([r], ctx.myEmails), category: null }
          : {
              kind: "wrote" as const,
              ...pastObject([r], ctx.myEmails),
              category: null,
              subject: cleanSubject(r.subject),
            },
      place: "needs" as const,
      seen: {},
      state: "done" as const,
      at: r.lastMessageAt,
    }));
}

export interface WrittenSentence extends PageSentence {
  /** The gesture this sentence reports. */
  entry?: JournalEntry;
}
export interface WrittenParagraph extends Omit<PageParagraph, "sentences"> {
  sentences: WrittenSentence[];
}

export interface WriteInput<T extends PilotRow> {
  run: Run<T>;
  brief: _Brief | null;
  threadBriefs: Parameters<typeof buildPage<T>>[0]["threadBriefs"];
  entries: readonly JournalEntry[];
  order: readonly string[];
  now: number;
  timeZone: string;
}

const LEADS: Record<Exclude<Place, "needs">, string> = { knowing: "Worth knowing.", aside: "Set aside." };

/** Today, with every gesture in the paragraph its sentence stood in. */
export function writePage<T extends PilotRow>(input: WriteInput<T>): WrittenParagraph[] {
  const { entries } = input;
  const page = buildPage({ ...input, events: entries.map((e) => e.event) });
  const byId = new Map(entries.map((e) => [e.event.threadIds[0] ?? `done:${e.event.kind}`, e]));
  const at = new Map(input.order.map((id, i) => [id, i]));
  const moved: Record<Exclude<Place, "needs">, WrittenSentence[]> = { knowing: [], aside: [] };
  const out: WrittenParagraph[] = page.map((p) => ({
    ...p,
    sentences: p.sentences.flatMap((s): WrittenSentence[] => {
      const entry = s.role === "done" ? byId.get(s.id) : undefined;
      if (!entry) return [s];
      const written: WrittenSentence =
        entry.state === "leaving"
          ? { ...s, entry, segments: [{ text: leavingText(entry.event), threadIds: s.threadIds }] }
          : { ...s, entry };
      if (entry.place === "needs") return [written];
      moved[entry.place].push(written);
      return [];
    }),
  }));
  for (const kind of ["knowing", "aside"] as const) {
    const done = moved[kind];
    if (done.length === 0) continue;
    const paragraph = out.find((p) => p.kind === kind);
    if (!paragraph) {
      const lead: WrittenSentence = {
        id: `lead:${kind}`,
        role: "lead",
        ink: "faint",
        threadIds: [],
        segments: [{ text: LEADS[kind], threadIds: [] }],
      };
      const index = kind === "knowing" ? 1 : out.length;
      out.splice(index, 0, { kind, sentences: [lead, ...done] });
      continue;
    }
    const place = (s: WrittenSentence) => (s.role === "lead" ? -1 : (at.get(s.id) ?? at.size));
    paragraph.sentences = [...paragraph.sentences, ...done]
      .map((s, i) => ({ s, i }))
      .sort((a, b) => place(a.s) - place(b.s) || a.i - b.i)
      .map((x) => x.s);
  }
  return out;
}

/**
 * "You answered Mara. You answered Aiko." is a list, not a page: answers that were given somewhere else, and have
 * nothing to take back, are told in one sentence. It stands where the first of them stood.
 */
export function gathered(sentences: readonly WrittenSentence[]): WrittenSentence[] {
  const plain = (s: WrittenSentence) =>
    s.entry?.id.startsWith("sent:") === true &&
    s.entry.event.kind === "replied" &&
    s.entry.event.names.length === 1;
  const them = sentences.filter(plain);
  const [first] = them;
  if (!first || them.length < 2) return [...sentences];
  const segments = them.flatMap((s, i) => [
    { text: i === 0 ? "You answered " : i === them.length - 1 ? " and " : ", ", threadIds: [] as string[] },
    { text: s.entry?.event.names[0] ?? "", threadIds: s.threadIds },
  ]);
  const one: WrittenSentence = {
    id: "gathered",
    role: "done",
    ink: "faint",
    threadIds: them.flatMap((s) => s.threadIds),
    segments: [...segments, { text: ".", threadIds: [] }],
  };
  return sentences.flatMap((s) => (s === first ? [one] : plain(s) ? [] : [s]));
}

/** Straight quotes as a typesetter writes them. For what is shown, never for what is sent. */
export const curly = (text: string): string =>
  text
    .replace(/(^|[\s([{\u2014])"/g, "$1\u201c")
    .replace(/"/g, "\u201d")
    .replace(/(^|[\s([{\u201c])'(?=\p{L})/gu, "$1\u2018")
    .replace(/'/g, "\u2019");
