// The reading order of the page. Pure.

/** The new reading order, with ids that left it where they were. */
export function mergeOrder(
  old: readonly string[],
  next: readonly string[],
  kept: readonly string[],
): string[] {
  const out = [...next];
  for (const id of kept) {
    const before = old.slice(0, old.indexOf(id)).findLast((x) => out.includes(x));
    out.splice(before === undefined ? 0 : out.indexOf(before) + 1, 0, id);
  }
  return out;
}
