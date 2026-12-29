// What lives for as long as the tab does: the replies, what the briefs said, the run's session and its log, and the
// letters being written. One of each, outside React, so a conversation that leaves the screen loses nothing.
import type { BriefState, ThreadBrief } from "@akatsuki/ai";
import { createReplyStore, createStore, NEW_SESSION, type RunSession } from "@akatsuki/pilot";
import { onLocalWipe } from "../../lib/kv.ts";

export const replies = createReplyStore();
export const session = createStore<RunSession>(NEW_SESSION);

/** The brief of a conversation as it streams in. */
export const briefs = createStore<ReadonlyMap<string, { stamp: string; state: BriefState }>>(new Map());

/** Conversations that need no answer, but the person wants to give one: prepare a reply there too. */
export const wanted = createStore<ReadonlySet<string>>(new Set());

export const want = (threadId: string) =>
  wanted.set((s) => (s.has(threadId) ? s : new Set([...s, threadId])));

/** Runs a failed brief again; the preparer of the conversation puts it here. */
export const retries = new Map<string, () => void>();

export type Deed = "answered" | "scheduled" | "archived" | "later" | "read" | "removed";
export interface LogEntry {
  threadIds: readonly string[];
  deed: Deed;
}
/** What the person did this session, for the sentence at the end. Undone deeds leave it. */
export const log = createStore<readonly LogEntry[]>([]);

export function finishedBriefs(
  all: ReadonlyMap<string, { state: BriefState }>,
): ReadonlyMap<string, ThreadBrief> {
  const out = new Map<string, ThreadBrief>();
  for (const [id, { state }] of all) if (state.status === "done") out.set(id, state.brief);
  return out;
}

export function resetStores(): void {
  replies.clear();
  retries.clear();
  session.set(NEW_SESSION);
  briefs.set(new Map());
  wanted.set(new Set());
  log.set([]);
}

onLocalWipe(resetStores);
