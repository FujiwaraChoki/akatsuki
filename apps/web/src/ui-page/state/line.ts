// The command line's side of the conversation with the page: what is open, what is on screen, and who holds the
// keyboard. Set by whichever screen is showing; read by the line when something is said.
import { type Addr, createStore } from "@akatsuki/pilot";
import type { ThreadDetail, ThreadRow } from "../../backend/types.ts";

/** What the line may be asked for by a word on the page. */
export type Wanted = { why: "talk" | "revise"; text?: string; seq: number };

export interface OpenThing {
  /** The reply key: a thread id, or a letter's key. */
  key: string;
  detail: ThreadDetail | null;
  letter: boolean;
}

export const open = createStore<OpenThing | null>(null);
/** The conversations in the list on screen, or the chosen ones among them, for "archive those". */
export const onScreen = createStore<readonly ThreadRow[]>([]);
export const wanted = createStore<Wanted | null>(null);

let seq = 0;
export const line = {
  /** Moves the keyboard to the command line, with `text` on it. */
  want: (why: Wanted["why"], text?: string): void =>
    wanted.set({ why, seq: ++seq, ...(text !== undefined && { text }) }),
};

/** "Forward this to Lena": the conversation takes it up as soon as it is open. */
export interface PassOn {
  threadId: string;
  to: readonly Addr[];
  unresolved: readonly string[];
  /** What to say with it; empty when nothing was said. */
  note: string;
}
export const passOn = createStore<PassOn | null>(null);
