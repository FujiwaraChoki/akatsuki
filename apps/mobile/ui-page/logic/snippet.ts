// A snippet in a letter: ";thanks" and a space, and the words are there. Pure.
import {
  type AppliedSnippet,
  applySnippet,
  type SnippetAddr,
  type SnippetLike,
  snippetForTrigger,
  snippetHtmlToText,
  snippetTrigger,
} from "@akatsuki/mail-model/snippets";

interface Draft {
  subject: string;
  to: readonly SnippetAddr[];
}
interface When {
  now: number;
  timeZone: string;
}

/** What the letter becomes when `after` was typed over `before`; null when that finished no short name. */
export function snippetTyped(
  before: string,
  after: string,
  snippets: readonly SnippetLike[],
  draft: Draft,
  when: When,
): AppliedSnippet | null {
  if (snippets.length === 0 || after.length !== before.length + 1) return null;
  let i = 0;
  while (i < before.length && before[i] === after[i]) i++;
  // "a a": the same letter twice says nothing about where it was typed, but a short name ends in none of them.
  if (!/\s/.test(after[i] ?? "") || after.slice(i + 1) !== before.slice(i)) return null;
  const trigger = snippetTrigger(after, i);
  const snippet = snippetForTrigger(snippets, trigger);
  if (!trigger || !snippet) return null;
  return applySnippet(snippet, { text: after, ...draft }, { start: trigger.start, end: i + 1 }, when);
}

/** Put in from the list: as its own paragraph at the end. */
export function snippetAdded(text: string, snippet: SnippetLike, draft: Draft, when: When): AppliedSnippet {
  const base = text.trimEnd();
  const lead = base ? `${base}\n\n` : "";
  return applySnippet(snippet, { text: lead, ...draft }, { start: lead.length, end: lead.length }, when);
}

/** The first words, on one line, with the places that are filled in later left open. */
export function snippetPreview(html: string): string {
  const text = snippetHtmlToText(html)
    .replace(/\{\{[^}]*\}\}/g, "…")
    .replace(/([^\s,.:;!?…])[^\S\n]*\n[^\S\n]*\n\s*/g, "$1. ")
    .replace(/([^\s,.:;!?])\s*\n\s*/g, "$1, ")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > 90 ? `${text.slice(0, 90).replace(/[\s,.]+\S*$/, "")}…` : text;
}
