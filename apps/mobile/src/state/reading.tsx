// Which conversation is open in the reading pane of each list (inbox, search), and how a list opens a
// conversation: into the pane when the window is split, as a pushed screen when it is not. Module state so the
// open conversation survives the fold: folding pushes it full screen, opening the Duo again brings it back into
// the pane (the thread route hands it over).
import { router } from "expo-router";
import { createContext, useContext, useSyncExternalStore } from "react";

export type ReadingOwner = "inbox" | "search";

const open = new Map<ReadingOwner, string | null>();
const listeners = new Set<() => void>();

export const reading = {
  get(owner: ReadingOwner): string | null {
    return open.get(owner) ?? null;
  },
  set(owner: ReadingOwner, id: string | null) {
    if ((open.get(owner) ?? null) === id) return;
    open.set(owner, id);
    for (const l of listeners) l();
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },
};

export function useReadingId(owner: ReadingOwner): string | null {
  return useSyncExternalStore(
    reading.subscribe,
    () => reading.get(owner),
    () => null,
  );
}

/** Pushes a conversation full screen; `from` lets it return to its list's pane when the window widens. */
export function pushThread(id: string, from?: ReadingOwner) {
  router.push({ pathname: "/thread/[threadId]", params: from ? { threadId: id, from } : { threadId: id } });
}

export interface ReadingApi {
  /** The pane is showing (split layout). */
  split: boolean;
  /** The conversation open in the pane, highlighted in the list. */
  activeId: string | null;
  open(id: string): void;
}

export const ReadingContext = createContext<ReadingApi | null>(null);

/** How a list under a `ReadingSplit` opens a conversation; null outside one (plain push). */
export function useReading(): ReadingApi | null {
  return useContext(ReadingContext);
}
