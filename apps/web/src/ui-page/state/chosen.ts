// Several conversations at once. Null while nobody is choosing; an empty set is someone about to.
import { createStore } from "@akatsuki/pilot";
import type { ThreadRow } from "../../backend/types.ts";

export const chosen = createStore<ReadonlySet<string> | null>(null);
/** The list the choice is made from, in its order, and whether that is all there is. */
export const listed = createStore<{ rows: readonly ThreadRow[]; complete: boolean }>({
  rows: [],
  complete: true,
});

export const chosenRows = (): ThreadRow[] => {
  const ids = chosen.get();
  return ids ? listed.get().rows.filter((r) => ids.has(r._id)) : [];
};
export const chooseSome = (): void => chosen.set((c) => c ?? new Set());
export const chooseAll = (): void => chosen.set(new Set(listed.get().rows.map((r) => r._id)));
export const chooseNone = (): void => chosen.set(null);

let last: string | null = null;
/** Takes one in or out. With `range` everything from the last one pressed to this one comes along. */
export function toggleChosen(id: string, range = false): void {
  const ids = listed.get().rows.map((r) => r._id as string);
  const from = last ? ids.indexOf(last) : -1;
  const to = ids.indexOf(id);
  chosen.set((c) => {
    const next = new Set(c ?? []);
    if (range && from >= 0 && to >= 0)
      for (const x of ids.slice(Math.min(from, to), Math.max(from, to) + 1)) next.add(x);
    else if (!next.delete(id)) next.add(id);
    return next;
  });
  last = id;
}

/** What has left the list is not chosen any more. */
export function keepChosen(rows: readonly ThreadRow[]): void {
  chosen.set((c) => {
    if (!c || c.size === 0) return c;
    const next = new Set(rows.map((r) => r._id as string).filter((id) => c.has(id)));
    return next.size === c.size ? c : next;
  });
}
