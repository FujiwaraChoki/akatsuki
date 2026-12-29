// Putting a template into a text: from the list, at the caret, or by typing its short name after a semicolon.
import {
  applySnippet,
  type SnippetAddr,
  type SnippetLike,
  snippetForTrigger,
  snippetTrigger,
} from "@akatsuki/mail-model/snippets";

export interface Placed {
  text: string;
  /** Set when the letter had no subject and the template has one. */
  subject: string | null;
  /** What the app does not know and the person still has to write, like "company". */
  missing: string[];
}

interface Around {
  subject: string;
  to: readonly SnippetAddr[];
  now: number;
  timeZone: string;
}

export function place(
  s: SnippetLike,
  text: string,
  at: { start: number; end: number },
  around: Around,
): Placed {
  const { subject, to, now, timeZone } = around;
  return applySnippet(s, { text, subject, to }, at, { now, timeZone });
}

/**
 * What typing one space or line end did: when `;name` stands right before it and is a template's short name, that
 * template takes its place. Null when there is nothing to put in, also when the text was pasted or came from
 * somewhere else.
 */
export function placeTyped<T extends SnippetLike>(
  before: string,
  after: string,
  all: readonly T[],
  around: Around,
): (Placed & { used: T }) | null {
  if (after.length !== before.length + 1) return null;
  let at = 0;
  while (at < before.length && before[at] === after[at]) at++;
  if (!/\s/.test(after[at]!) || before.slice(at) !== after.slice(at + 1)) return null;
  const trigger = snippetTrigger(before, at);
  const used = snippetForTrigger(all, trigger);
  if (!trigger || !used) return null;
  return { ...place(used, before, trigger, around), used };
}
