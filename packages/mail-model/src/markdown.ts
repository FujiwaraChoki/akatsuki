// Markdown for the composer (D-141): the plain-text part of a message is what the user typed, the HTML part is
// this rendering of it. Rust twin: crates/core::model::markdown. Both run fixtures/markdown.json, byte for byte.
//
// A small, email-shaped subset. Plain text with none of the markers renders exactly like the old plain-text
// conversion: paragraphs on blank lines, `<br>` for single newlines, `>` lines as a blockquote, bare URLs linked.
//
// Blocks (a line starts them; nothing nests except blockquotes):
//   ```            fenced code block, until a line that is only ``` (or the end)
//   # / ## / ###   heading (1 to 3 `#`, then a space)
//   - * +          bullet list item (marker, then a space); consecutive items make one list
//   1. or 1)       numbered list item (1 to 9 digits); `start` when the first number is not 1
//   >              blockquote (one optional space after `>` is dropped); up to 32 levels
//   blank line     ends the block; any other line is paragraph text (a numbered item interrupts a
//                  paragraph only when its number is 1)
// List items take continuation lines that start with two spaces or a tab (joined with `<br>`).
//
// Inline, scanned left to right (the first rule that applies at a position wins):
//   \x             a backslash before ASCII punctuation is that character, literally
//   `code`         code span, nothing inside is formatted
//   [text](url)    link, only http:, https: and mailto: URLs (no spaces); anything else stays literal
//   http(s)://…    bare URL at a word start, up to whitespace or an angle bracket; trailing . , ; : ! ? ' " and an
//                  unbalanced ) are left out
//   **x** __x__    strong          ~~x~~  strikethrough
//   *x* _x_        emphasis
// A delimiter run opens only before a non-space and closes only after one. `_` and `__` also need a non-word
// character (or the line edge) outside them, so snake_case_names stay as typed. Everything else is escaped.

type Chars = readonly string[];

const isSpace = (c: string | undefined) => c === " " || c === "\t" || c === "\n" || c === " ";
const WORD = /^[\p{Alphabetic}\p{N}]$/u;
const isWord = (c: string | undefined) => c !== undefined && WORD.test(c);
const ASCII_PUNCT = new Set(Array.from("!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~"));

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c]!);

const startsAt = (s: Chars, i: number, m: string) => {
  for (let k = 0; k < m.length; k++) if (s[i + k] !== m[k]) return false;
  return true;
};
/** ASCII-only lowercase (Rust `to_ascii_lowercase`), so no Unicode case folding sneaks into scheme checks. */
const asciiLower = (s: string) => s.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));
const startsAtLower = (s: Chars, i: number, m: string) => {
  for (let k = 0; k < m.length; k++)
    if (s[i + k] === undefined || asciiLower(s[i + k]!) !== m[k]) return false;
  return true;
};

const DELIMS = ["**", "__", "~~", "*", "_"] as const;
const TAG: Record<(typeof DELIMS)[number], string> = {
  "**": "strong",
  __: "strong",
  "~~": "del",
  "*": "em",
  _: "em",
};

/** Where the closing delimiter `m` for an opener at `i` is, or -1. */
function closing(s: Chars, i: number, m: string, noCloser?: Record<string, boolean>): number {
  const n = m.length;
  const under = m[0] === "_";
  if (isSpace(s[i + n]) || s[i + n] === undefined) return -1;
  if (under && isWord(s[i - 1])) return -1;
  if (noCloser?.[m]) return -1;
  for (let j = i + n; j + n <= s.length; j++) {
    // A literal delimiter inside an escape or a code span cannot close the surrounding emphasis.
    if (s[j] === "\\" && ASCII_PUNCT.has(s[j + 1]!)) {
      j++;
      continue;
    }
    if (s[j] === "`") {
      const end = s.indexOf("`", j + 1);
      if (end > j + 1) j = end;
      continue;
    }
    if (j === i + n || !startsAt(s, j, m) || isSpace(s[j - 1])) continue;
    // A single `*` or `_` never closes on half of a double one.
    if (n === 1 && (s[j + 1] === m || s[j - 1] === m)) continue;
    if (under && isWord(s[j + n])) continue;
    return j;
  }
  if (noCloser) noCloser[m] = true;
  return -1;
}

const URL_TAIL = new Set([".", ",", ";", ":", "!", "?", "'", '"']);

/** End (exclusive) of a bare URL starting at `i`. */
function urlEnd(s: Chars, i: number): number {
  let j = i;
  let balance = 0;
  while (j < s.length && !isSpace(s[j]) && s[j] !== "<" && s[j] !== ">") {
    if (s[j] === "(") balance++;
    if (s[j] === ")") balance--;
    j++;
  }
  for (;;) {
    const last = s[j - 1]!;
    if (URL_TAIL.has(last)) j--;
    else if (last === ")" && balance < 0) {
      j--;
      balance++;
    } else break;
  }
  return j;
}

const LINK_SCHEMES = ["http://", "https://", "mailto:"];

function rangeHasBacktick(s: Chars, start: number, end: number): boolean {
  for (let idx = start; idx < end; idx++) if (s[idx] === "`") return true;
  return false;
}

/** `links` is false inside link text, so links never nest. */
function inlineChars(s: Chars, links: boolean): string {
  let out = "";
  let i = 0;
  let nextTick = -2;
  let nextCloseBracket = -2;
  let failedBracket = -1;
  let noCloser: Record<string, boolean> = Object.create(null);
  while (i < s.length) {
    const c = s[i]!;
    if (c === "\\" && s[i + 1] !== undefined && ASCII_PUNCT.has(s[i + 1]!)) {
      out += esc(s[i + 1]!);
      i += 2;
      continue;
    }
    if (c === "`") {
      if (nextTick !== -1 && nextTick <= i) nextTick = s.indexOf("`", i + 1);
      const j = nextTick;
      if (j > i + 1) {
        out += `<code>${esc(s.slice(i + 1, j).join(""))}</code>`;
        i = j + 1;
        continue;
      }
    }
    if (links && c === "[") {
      if (nextCloseBracket !== -1 && nextCloseBracket <= i) nextCloseBracket = s.indexOf("]", i + 1);
      const k = nextCloseBracket;
      if (k > i + 1 && k !== failedBracket && s[k + 1] === "(") {
        let m = k + 2;
        let depth = 0;
        while (m < s.length && !isSpace(s[m])) {
          if (s[m] === "(") depth++;
          if (s[m] === ")") {
            if (depth === 0) break;
            depth--;
          }
          m++;
        }
        const url = s.slice(k + 2, m).join("");
        if (s[m] === ")" && LINK_SCHEMES.some((p) => startsAtLower(s, k + 2, p) && url.length > p.length)) {
          if (rangeHasBacktick(s, i + 1, m)) noCloser = Object.create(null);
          out += `<a href="${esc(url)}">${inlineChars(s.slice(i + 1, k), false)}</a>`;
          i = m + 1;
          continue;
        }
        failedBracket = k;
      }
    }
    if (
      links &&
      (c === "h" || c === "H") &&
      !isWord(s[i - 1]) &&
      (startsAtLower(s, i, "https://") || startsAtLower(s, i, "http://"))
    ) {
      const scheme = startsAtLower(s, i, "https://") ? 8 : 7;
      const j = urlEnd(s, i);
      if (j > i + scheme) {
        if (rangeHasBacktick(s, i, j)) noCloser = Object.create(null);
        const url = esc(s.slice(i, j).join(""));
        out += `<a href="${url}">${url}</a>`;
        i = j;
        continue;
      }
    }
    if (c === "*" || c === "_" || c === "~") {
      const m = DELIMS.find((d) => startsAt(s, i, d));
      if (m) {
        const j = closing(s, i, m, noCloser);
        if (j !== -1) {
          out += `<${TAG[m]}>${inlineChars(s.slice(i + m.length, j), links)}</${TAG[m]}>`;
          i = j + m.length;
          continue;
        }
        // An unmatched run is literal as a whole, so `**` never opens as two `*`.
        out += esc(m);
        i += m.length;
        continue;
      }
    }
    out += esc(c);
    i++;
  }
  return out;
}

/** One line of markdown inline syntax → HTML. */
export function markdownInline(line: string): string {
  return inlineChars(Array.from(line), true);
}

const trimSpaces = (s: string) => s.replace(/^[ \t]+|[ \t]+$/g, "");
const isBlank = (l: string) => trimSpaces(l) === "";
const isFence = (l: string) => l.startsWith("```");
const HEADING = /^(#{1,3}) (.*)$/s;
const BULLET = /^[-*+] (.*)$/s;
const NUMBERED = /^([0-9]{1,9})[.)] (.*)$/s;
const heading = (l: string) => {
  const m = HEADING.exec(l);
  return m && trimSpaces(m[2]!) !== "" ? { level: m[1]!.length, text: trimSpaces(m[2]!) } : null;
};
/** Lines that end a paragraph. A numbered item interrupts a paragraph only when it is `1.` (so a line like
 * "2024. was a good year" inside a paragraph stays text). */
const startsBlock = (l: string) =>
  isFence(l) || l.startsWith(">") || heading(l) !== null || BULLET.test(l) || NUMBERED.exec(l)?.[1] === "1";

// Leave extra quote markers as text so pasted mail cannot exhaust the call stack.
const MAX_QUOTE_DEPTH = 32;

function blocks(lines: readonly string[], depth = 0): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (isBlank(line)) {
      i++;
      continue;
    }
    if (isFence(line)) {
      const body: string[] = [];
      i++;
      while (i < lines.length && trimSpaces(lines[i]!) !== "```") body.push(lines[i++]!);
      i++;
      out.push(`<pre><code>${esc(body.join("\n"))}</code></pre>`);
      continue;
    }
    if (depth < MAX_QUOTE_DEPTH && line.startsWith(">")) {
      const inner: string[] = [];
      while (i < lines.length && lines[i]!.startsWith(">")) inner.push(lines[i++]!.replace(/^> ?/, ""));
      out.push(`<blockquote>${blocks(inner, depth + 1).join("\n")}</blockquote>`);
      continue;
    }
    const h = heading(line);
    if (h) {
      out.push(`<h${h.level}>${markdownInline(h.text)}</h${h.level}>`);
      i++;
      continue;
    }
    const numbered = NUMBERED.exec(line);
    if (numbered || BULLET.test(line)) {
      const re = numbered ? NUMBERED : BULLET;
      const items: string[][] = [];
      while (i < lines.length) {
        const l = lines[i]!;
        const m = re.exec(l);
        if (m) items.push([m[m.length - 1]!]);
        else if ((l.startsWith("  ") || l.startsWith("\t")) && !isBlank(l))
          items[items.length - 1]!.push(trimSpaces(l));
        else break;
        i++;
      }
      const li = items.map((parts) => `<li>${parts.map(markdownInline).join("<br>")}</li>`).join("");
      const start = numbered ? Number(numbered[1]) : 1;
      out.push(numbered ? `<ol${start !== 1 ? ` start="${start}"` : ""}>${li}</ol>` : `<ul>${li}</ul>`);
      continue;
    }
    const para: string[] = [line];
    i++;
    while (i < lines.length && !isBlank(lines[i]!) && !startsBlock(lines[i]!)) para.push(lines[i++]!);
    out.push(`<p>${para.map(markdownInline).join("<br>")}</p>`);
  }
  return out;
}

/** The composer's text → the HTML part of the message. */
export function markdownToHtml(text: string): string {
  return blocks(text.replace(/\r\n?/g, "\n").split("\n")).join("\n");
}
