// Letters that were begun and not sent. They are in three places at once: on this phone (what was typed last), at
// Akatsuki (who and about what) and in the provider's Drafts folder (the words, also of drafts written elsewhere). The
// index shows each of them once. Pure.
import type { SavedLetter } from "./letters.ts";
import { type Addr, cleanSubject } from "./pilot.ts";

export interface Kept {
  /** Of `letters`: a new letter, or the conversation it answers. */
  key: string;
  subject: string;
  to: Addr[];
  /** Its first words. */
  text: string;
  at: number;
  /** It answers this conversation. */
  threadId: string | null;
}

export function keptOf(key: string, { state }: SavedLetter, at: number): Kept {
  return {
    key,
    subject: cleanSubject(state.subject),
    to: [...state.to, ...state.cc, ...state.bcc],
    text: state.text.replace(/\s+/g, " ").trim().slice(0, 140),
    at,
    threadId: state.kind === "new" || state.kind === "forward" ? null : (state.threadId ?? null),
  };
}

export const withKept = (list: readonly Kept[], one: Kept): Kept[] => [
  one,
  ...list.filter((k) => k.key !== one.key),
];

export interface DraftRow {
  _id: string;
  subject: string;
  snippet: string;
  participants: Addr[];
  lastMessageAt: number;
}
export type DraftEntry<R extends DraftRow> =
  | { kind: "kept"; id: string; at: number; kept: Kept }
  | { kind: "thread"; id: string; at: number; row: R };

/** Every draft once: what is on this phone is newer than its copy at the provider. */
export function draftEntries<R extends DraftRow>(
  kept: readonly Kept[],
  rows: readonly R[],
  adopted: Readonly<Record<string, string>>,
): DraftEntry<R>[] {
  const here = new Set(kept.map((k) => k.key));
  const copyOf = (r: R): boolean =>
    here.has(adopted[r._id] ?? "") ||
    kept.some((k) => {
      if (k.threadId) return k.threadId === r._id;
      const subject = cleanSubject(r.subject);
      if (!subject || subject !== k.subject) return false;
      const to = new Set(r.participants.map((a) => a.email.toLowerCase()));
      return k.to.length === 0 || k.to.some((a) => to.has(a.email.toLowerCase()));
    });
  return [
    ...kept.map((k) => ({ kind: "kept" as const, id: k.key, at: k.at, kept: k })),
    ...rows
      .filter((r) => !copyOf(r))
      .map((row) => ({ kind: "thread" as const, id: row._id, at: row.lastMessageAt, row })),
  ].sort((a, b) => b.at - a.at);
}
