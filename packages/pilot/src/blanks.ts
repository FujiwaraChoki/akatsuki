// Fill-ins in a draft. The prompt pack asks for `[time]` or `[your address]` where only the person knows the
// answer. Everything else in square brackets is left alone: Markdown links, citations and footnotes, task boxes,
// "[…]", "[sic]", ticket numbers, code and quoted lines.

import { listSome } from "./words.ts";

export interface Blank {
  /** The words between the brackets. */
  label: string;
  /** `[start, end)` of the whole fill-in, brackets included, in UTF-16 units (what editors use). */
  start: number;
  end: number;
}

export interface BlankOptions {
  /** Labels the person chose to keep as written. */
  ignore?: ReadonlySet<string>;
}

const BLANK = /\[([^[\]\n]{1,80})\]/g;
const NOT_A_BLANK = /^(?:sic|[A-Z][A-Z0-9]*-\d+)$/;

/** Ranges whose brackets are not ours: code and quoted lines. */
function protectedRanges(text: string): [number, number][] {
  const out: [number, number][] = [];
  for (const m of text.matchAll(/```[\s\S]*?(?:```|$(?![\s\S]))|`[^`\n]+`|^[ \t]*>.*$/gm))
    out.push([m.index, m.index + m[0].length]);
  return out;
}

/** Every fill-in of `text`, in order. */
export function findBlanks(text: string, options: BlankOptions = {}): Blank[] {
  if (!text.includes("[")) return [];
  const skip = protectedRanges(text);
  const out: Blank[] = [];
  for (const m of text.matchAll(BLANK)) {
    const start = m.index;
    const end = start + m[0].length;
    const label = m[1]!.replace(/\s+/g, " ").trim();
    if (!/\p{L}/u.test(label) || NOT_A_BLANK.test(label) || options.ignore?.has(label)) continue;
    // `a[i]`, `\[x\]`, `![alt]`, `[text][ref]`, and what follows a link: `(url)`, `[ref]`, `: url`.
    if (start > 0 && /[\w\\!\]/]/.test(text[start - 1]!)) continue;
    if (/^(?:\(|\[|:\s*(?:https?:|<))/.test(text.slice(end, end + 12))) continue;
    if (/^x$/i.test(label) && /(?:^|\n)[ \t]*(?:[-*+]|\d+[.)])[ \t]+$/.test(text.slice(0, start))) continue;
    if (skip.some(([a, b]) => start >= a && start < b)) continue;
    out.push({ label, start, end });
  }
  return out;
}

/** The first fill-in at or after `from`, wrapping around; null when there is none. */
export function nextBlank(text: string, from = 0, options: BlankOptions = {}): Blank | null {
  const all = findBlanks(text, options);
  return all.find((b) => b.start >= from) ?? all[0] ?? null;
}

/**
 * Replaces one fill-in with `value`. `caret` is where the cursor belongs afterwards. An empty value changes
 * nothing, so a fill-in cannot disappear by accident.
 */
export function fillBlank(text: string, blank: Blank, value: string): { text: string; caret: number } {
  const v = value.trim();
  if (!v) return { text, caret: blank.start };
  return { text: text.slice(0, blank.start) + v + text.slice(blank.end), caret: blank.start + v.length };
}

/** The text cut into plain and fill-in pieces, for rendering. Joined, the pieces are the text again. */
export function splitBlanks(
  text: string,
  options: BlankOptions = {},
): { text: string; blank: Blank | null }[] {
  const out: { text: string; blank: Blank | null }[] = [];
  let at = 0;
  for (const blank of findBlanks(text, options)) {
    if (blank.start > at) out.push({ text: text.slice(at, blank.start), blank: null });
    out.push({ text: text.slice(blank.start, blank.end), blank });
    at = blank.end;
  }
  if (at < text.length) out.push({ text: text.slice(at), blank: null });
  return out;
}

/** "the time", "your address", or the words in quotes when they do not read as a noun. */
function nounFor(label: string): string {
  const s = label.replace(/^(?:insert|add|enter|fill in|specify|include)\s+/i, "");
  if (/^(?:the|your|my|our|their|his|her|a|an|which|what|how|when|where|who)\b/i.test(s))
    return s.charAt(0).toLowerCase() + s.slice(1);
  if (!/^[a-z][a-z' /-]*$/i.test(s) || s.length < 3 || /^(?:tbd|tbc|xx+|e\.?g|or|if)\b/i.test(s))
    return `“${label}”`;
  return `the ${s === s.toUpperCase() || /^[A-Z][a-z]/.test(s) ? s.toLowerCase() : s}`;
}

/** "Fill in the time and your address before you send.", or null when nothing is missing. */
export function missingSentence(blanks: readonly Blank[]): string | null {
  const names = [...new Set(blanks.map((b) => nounFor(b.label)))];
  if (names.length === 0) return null;
  return `Fill in ${listSome(names, 3)} before you send.`;
}
