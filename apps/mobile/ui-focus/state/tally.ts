// What the person did in this run, for the one sentence at the end. Counted when it is done, taken back by undo.
import { countOf, createStore, listOf } from "@akatsuki/pilot";

export type Deed = "answered" | "later" | "done";
export const tally = createStore<ReadonlyMap<string, Deed>>(new Map());

export const count = (threadIds: readonly string[], deed: Deed) =>
  tally.set((m) => {
    const next = new Map(m);
    for (const id of threadIds) next.set(id, deed);
    return next;
  });

export const uncount = (threadIds: readonly string[]) =>
  tally.set((m) => {
    const next = new Map(m);
    for (const id of threadIds) next.delete(id);
    return next;
  });

/** "You answered three people and put one off until later.", or null when nothing happened yet. */
export function tallySentence(m: ReadonlyMap<string, Deed>): string | null {
  const n = (deed: Deed) => [...m.values()].filter((d) => d === deed).length;
  const [answered, later, done] = [n("answered"), n("later"), n("done")];
  const parts = [
    ...(answered ? [`answered ${countOf(answered, "person", "people")}`] : []),
    ...(later ? [`put off ${countOf(later, "conversation", "conversations")}`] : []),
    ...(done ? [`closed ${countOf(done, "conversation", "conversations")}`] : []),
  ];
  return parts.length ? `You ${listOf(parts)}.` : null;
}
