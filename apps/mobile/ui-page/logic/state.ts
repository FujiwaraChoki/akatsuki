// The stores of one signed-in session. They outlive every screen: a reply goes on being written while its conversation
// is folded, and the page keeps its order. `forget()` empties them on sign-out.

import { api } from "@akatsuki/convex";
import { WireError } from "@akatsuki/wire";
import { convex, requireWorker } from "../../src/lib/clients";
import { kvDelete, kvGet, kvSet } from "../../src/lib/db";
import { getDeviceId } from "../../src/lib/device";
import { newClientId } from "../../src/lib/ids";
import { toDraftContent } from "../../src/state/sendQueue";
import { type Kept, keptOf, withKept } from "./drafts";
import type { JournalEntry } from "./journal";
import { createLetters, type SavedLetter } from "./letters";
import { createReplyStore, createStore, type ThreadBrief } from "./pilot";

export const replies = createReplyStore();

/** Letters that are on this phone and not sent, newest first: the first lines of Drafts. */
export const kept = createStore<readonly Kept[]>([]);
/** Drafts of the provider that were opened here: conversation id to the letter it became. */
export const adopted = createStore<Readonly<Record<string, string>>>({});
const KEPT = "page:kept";
const ADOPTED = "page:adopted";
function keep(change: (list: readonly Kept[]) => readonly Kept[]): void {
  kept.set(change);
  void kvSet(KEPT, kept.get()).catch(() => {});
}
export function adopt(threadId: string, key: string): void {
  adopted.set((a) => ({ ...a, [threadId]: key }));
  void kvSet(ADOPTED, adopted.get()).catch(() => {});
}
/** "Start with a blank message": letters open by hand on this phone. */
export const blankStart = createStore(false);
const BLANK = "page:blank";
export function setBlankStart(on: boolean): void {
  blankStart.set(on);
  void kvSet(BLANK, on).catch(() => {});
}

export async function loadKept(): Promise<void> {
  void kvGet<boolean>(BLANK)
    .then((on) => on && blankStart.set(true))
    .catch(() => {});
  const [list, map] = await Promise.all([
    kvGet<Kept[]>(KEPT).catch(() => null),
    kvGet<Record<string, string>>(ADOPTED).catch(() => null),
  ]);
  if (list && kept.get().length === 0) kept.set(list);
  if (map) adopted.set((a) => ({ ...map, ...a }));
}

const localKey = (key: string) => `page:letter:${key}`;

export const letters = createLetters({
  replies,
  async saveRemote(state) {
    try {
      const saved = await requireWorker().putDraft(state.clientDraftId, {
        baseVersion: state.baseVersion,
        draft: toDraftContent(state),
        deviceId: await getDeviceId(),
      });
      return saved.version;
    } catch (err) {
      if (err instanceof WireError && err.code !== "draft_version_conflict") throw new Error(err.message);
      throw err;
    }
  },
  async saveLocal(key, letter: SavedLetter) {
    await kvSet(localKey(key), letter);
    keep((l) => withKept(l, keptOf(key, letter, Date.now())));
  },
  loadLocal: (key) => kvGet<SavedLetter>(localKey(key)),
  async dropLocal(key) {
    keep((l) => l.filter((k) => k.key !== key));
    await kvDelete(localKey(key));
  },
  dropRemote(state) {
    convex
      ?.mutation(api.drafts.discard, { clientOpId: newClientId(), clientDraftId: state.clientDraftId })
      .catch(() => {});
  },
});

/** Finished briefs of conversations opened here: today's page and the run know more with them. */
export const threadBriefs = createStore<ReadonlyMap<string, ThreadBrief>>(new Map());

/** What was done today, oldest first. */
export const journal = createStore<readonly JournalEntry[]>([]);
/** How to take an entry back; gone when it is too late. */
export const undoOf = new Map<string, () => void>();

/** The ids on the page in reading order, so a sentence is rewritten where it stood. */
export const pageOrderStore = createStore<readonly string[]>([]);

/** Lines typed on this phone, newest first: the up arrow. */
export const spoken = createStore<readonly string[]>([]);

export function forget(): void {
  blankStart.set(false);
  kept.set([]);
  adopted.set({});
  letters.clear();
  replies.clear();
  threadBriefs.set(new Map());
  journal.set([]);
  undoOf.clear();
  pageOrderStore.set([]);
  spoken.set([]);
}
