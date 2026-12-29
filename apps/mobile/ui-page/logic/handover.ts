// What the command line gives to the screen it opens. It travels in memory and not in the address: a link from outside
// must never be able to have something written.
export interface Handover {
  /** What to do there, in the person's words. */
  say: string;
  /** Other conversations the line could have meant. */
  or: readonly string[];
}
const waiting = new Map<string, Handover>();

/** `to` is a thread id, or "compose". */
export const handOver = (to: string, say: string, or: readonly string[] = []): void => {
  waiting.set(to, { say, or });
};
/** Once: the second reader gets nothing. */
export function takeOver(to: string): Handover | null {
  const h = waiting.get(to) ?? null;
  waiting.delete(to);
  return h;
}
