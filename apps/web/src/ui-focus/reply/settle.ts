// How written text changes on screen. While Akatsuki rewrites, the sheet shows the new words followed by what is left
// of the old text, dimmed, so nothing collapses and unchanged paragraphs stand still.

export interface Merged {
  text: string;
  /** Characters at the end of `text` that belong to the old version. */
  old: number;
}

/** `next` as far as it has streamed, over `previous`. */
export function mergeStream(previous: string, next: string): Merged {
  if (!previous.trim() || previous === next)
    return { text: next || previous, old: next ? 0 : previous.length };
  if (!next) return { text: previous, old: previous.length };
  const before = previous.split("\n\n");
  const now = next.split("\n\n");
  const i = now.length - 1;
  const last = now[i]!;
  const under = before[i];
  // The paragraph being written repeats the old one so far: keep its end.
  const tail = under?.startsWith(last) ? under.slice(last.length) : "";
  const rest = before.slice(i + 1);
  const old = tail + rest.map((p) => `\n\n${p}`).join("");
  return { text: next + old, old: old.length };
}
