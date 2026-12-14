// Verification codes: finds the one-time code in a sign-in or verification email so the reader can offer a
// "Copy code" button (like Gmail's). Pure and conservative: a code is only returned when the message reads like
// a verification email and the code sits next to a word such as "code", "OTP" or "PIN". The Rust twin is
// `crates/core::model::codes`; both run `fixtures/verification-codes.json`.

/** What the detector reads: the subject and the body (plain text preferred, HTML as a fallback). */
export interface CodeSource {
  subject?: string | null;
  text?: string | null;
  html?: string | null;
}

/** Only the start of a body is read: codes sit near the top. */
const MAX_BODY_CHARS = 6000;
/** How many words a code may sit from its keyword ("Your code is: 123456" is 2). */
const MAX_DISTANCE = 8;

/** At least one of these must appear somewhere (lowercased) for the message to count as a verification email. */
const INTENT = [
  "verif",
  "vérif",
  "otp",
  "one-time",
  "one time",
  "passcode",
  "security code",
  "your code",
  "code is",
  "code:",
  "login",
  "log in",
  "log-in",
  "sign in",
  "sign-in",
  "signin",
  "sign up",
  "sign-up",
  "authenticat",
  "2fa",
  "two-factor",
  "two-step",
  "2-step",
  "confirm",
  "bestätig",
  "sicherheit",
  "anmeld",
  "einmal",
  "zugang",
  "connexion",
  "código",
  "codice",
];

/** A word containing one of these is a code keyword ("code:", "Sicherheitscode", "código")… */
const KEYWORD_PARTS = ["code", "código", "codigo", "codice", "kod", "kód", "код"];
/** …unless it also contains one of these ("postcode", "promo-code", "Gutscheincode"). */
const KEYWORD_EXCLUDE = [
  "promo",
  "coupon",
  "gutschein",
  "rabatt",
  "aktion",
  "discount",
  "voucher",
  "gift",
  "postcode",
  "zipcode",
  "barcode",
  "qrcode",
  "decode",
  "encode",
  "unicode",
  "sourcecode",
];
/** Whole words that are keywords on their own. */
const KEYWORD_WORDS = ["otp", "pin", "tan", "passcode"];
/** "promo code", "zip code", "QR code": the word before "code" turns it into something else. */
const EXCLUDED_PREV = [
  "promo",
  "promotional",
  "coupon",
  "discount",
  "gift",
  "voucher",
  "referral",
  "invite",
  "invitation",
  "zip",
  "post",
  "postal",
  "area",
  "country",
  "dial",
  "qr",
  "bar",
  "source",
  "dress",
  "colour",
  "color",
  "tax",
  "error",
  "status",
  "product",
  "tracking",
];

const LEADING = "([{<\"'“‘«*";
const TRAILING = ".,;:!?)]}>\"'”’»*";

/** Tags whose content is never text. */
const SKIPPED_TAGS = new Set(["head", "style", "script", "title"]);
/** Tags that do not break a word: `<span>2</span><span>8</span>` reads as "28". */
const INLINE_TAGS = new Set([
  "a",
  "b",
  "strong",
  "i",
  "em",
  "u",
  "span",
  "font",
  "small",
  "big",
  "sup",
  "sub",
  "mark",
  "code",
]);

function sliceCodePoints(s: string, max: number): string {
  if (s.length <= max) return s;
  let count = 0;
  let i = 0;
  const len = s.length;
  while (i < len && count < max) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < len) {
      const next = s.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) i++;
    }
    i++;
    count++;
  }
  return i >= len ? s : s.slice(0, i);
}

/**
 * The verification code in a message, as it should be pasted ("282543", "ABC-123"), or `null`.
 * Spaced or dashed digit groups ("282 543", "282-543", "G-282543") are returned as bare digits.
 */
export function findVerificationCode(source: CodeSource): string | null {
  const body = source.text?.trim()
    ? sliceCodePoints(source.text, MAX_BODY_CHARS)
    : source.html
      ? htmlToText(source.html, MAX_BODY_CHARS)
      : "";
  const text = `${source.subject ?? ""}\n${body}`;
  const lower = text.toLowerCase();
  if (!INTENT.some((w) => lower.includes(w))) return null;

  const words = text
    .split(/\s+/u)
    .filter((w) => w !== "")
    .map(stripPunctuation);
  const keywords: number[] = [];
  for (let i = 0; i < words.length; i++) {
    if (isKeyword(words[i]!.toLowerCase(), i > 0 ? words[i - 1]!.toLowerCase() : "")) keywords.push(i);
  }
  if (keywords.length === 0) return null;

  let best: { code: string; distance: number } | null = null;
  for (let i = 0; i < words.length; i++) {
    const found = candidateAt(words, i);
    if (!found) continue;
    const distance = distanceTo(keywords, i, found.end);
    if (distance > MAX_DISTANCE) continue;
    if (isYear(found.code) && distance > 2) continue;
    if (!best || distance < best.distance) best = { code: found.code, distance };
  }
  return best?.code ?? null;
}

/** A code starting at word `i`: a run of short digit groups ("282 543"), or one code-shaped word. */
function candidateAt(words: readonly string[], i: number): { code: string; end: number } | null {
  let j = i;
  let digits = "";
  while (j < words.length && j - i < 8 && isDigits(words[j]!) && words[j]!.length <= 4) {
    digits += words[j];
    j++;
  }
  if (j - i >= 2 && digits.length >= 4 && digits.length <= 8) return { code: digits, end: j - 1 };
  const code = codeShape(words[i]!);
  return code === null ? null : { code, end: i };
}

/** The code a single word stands for, or `null`. */
export function codeShape(word: string): string | null {
  const len = [...word].length;
  if (isDigits(word)) return len >= 4 && len <= 8 ? word : null;
  const parts = word.split("-");
  if (parts.length === 2) {
    const [a, b] = parts as [string, string];
    // "282-543", "1234-5678" (equal halves, so phone numbers like "555-1234" stay out).
    if (isDigits(a) && isDigits(b) && a.length === b.length && a.length >= 3 && a.length <= 4) return a + b;
    // "G-282543" (Google).
    if (a.length === 1 && isUpperAscii(a) && isDigits(b) && b.length >= 4 && b.length <= 8) return b;
  }
  // Upper-case letters and digits, both present, 5–8 of them, at most one dash: "X7K2QP", "ABC-123".
  if (parts.length > 2 || parts.some((p) => p.length < 2)) return null;
  const chars = parts.join("");
  if (chars.length < 5 || chars.length > 8) return null;
  let digit = false;
  let letter = false;
  for (const c of chars) {
    if (c >= "0" && c <= "9") digit = true;
    else if (isUpperAscii(c)) letter = true;
    else return null;
  }
  return digit && letter ? word : null;
}

function isKeyword(word: string, prev: string): boolean {
  if (KEYWORD_WORDS.includes(word)) return true;
  if (!KEYWORD_PARTS.some((p) => word.includes(p))) return false;
  if (KEYWORD_EXCLUDE.some((p) => word.includes(p))) return false;
  return !EXCLUDED_PREV.includes(prev);
}

function distanceTo(keywords: readonly number[], start: number, end: number): number {
  let best = Number.POSITIVE_INFINITY;
  for (const k of keywords) {
    const d = k < start ? start - k : k > end ? k - end : 0;
    if (d < best) best = d;
  }
  return best;
}

function isYear(code: string): boolean {
  return code.length === 4 && (code.startsWith("19") || code.startsWith("20"));
}

function isDigits(s: string): boolean {
  if (s === "") return false;
  for (const c of s) if (c < "0" || c > "9") return false;
  return true;
}

function isUpperAscii(s: string): boolean {
  for (const c of s) if (c < "A" || c > "Z") return false;
  return s !== "";
}

function stripPunctuation(word: string): string {
  const chars = [...word];
  let a = 0;
  let b = chars.length;
  while (a < b && LEADING.includes(chars[a]!)) a++;
  while (b > a && TRAILING.includes(chars[b - 1]!)) b--;
  return chars.slice(a, b).join("");
}

/** Sanitized HTML to text, just enough for finding codes: no layout, entities decoded, cells kept apart. */
export function htmlToText(html: string, maxChars = Number.POSITIVE_INFINITY): string {
  let out = "";
  let i = 0;
  let chars = 0;
  const len = html.length;
  while (i < len && chars < maxChars) {
    const ch = html.charCodeAt(i);
    if (ch === 60 /* '<' */) {
      if (html.startsWith("<!--", i)) {
        const end = html.indexOf("-->", i + 4);
        i = end < 0 ? len : end + 3;
        continue;
      }
      const close = html.indexOf(">", i + 1);
      if (close < 0) break;
      const name = tagName(html, i + 1);
      const closing = html.charCodeAt(i + 1) === 47 /* '/' */;
      i = close + 1;
      if (!closing && SKIPPED_TAGS.has(name)) {
        const end = findClosingTag(html, name, i);
        if (end < 0) break;
        const endClose = html.indexOf(">", end);
        i = endClose < 0 ? len : endClose + 1;
        continue;
      }
      if (!INLINE_TAGS.has(name)) {
        out += " ";
        chars++;
      }
      continue;
    }
    if (ch === 38 /* '&' */) {
      const semi = html.indexOf(";", i + 1);
      if (semi > i && semi - i <= 10) {
        const decoded = decodeEntity(html.slice(i + 1, semi));
        if (decoded !== null) {
          out += decoded;
          chars++;
          i = semi + 1;
          continue;
        }
      }
    }
    if (ch >= 0xd800 && ch <= 0xdbff && i + 1 < len) {
      const next = html.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += html.slice(i, i + 2);
        chars++;
        i += 2;
        continue;
      }
    }
    out += html[i];
    chars++;
    i++;
  }
  return out;
}

function findClosingTag(html: string, lowerName: string, from: number): number {
  const nLen = lowerName.length;
  const len = html.length;
  let pos = from;
  for (;;) {
    const idx = html.indexOf("</", pos);
    if (idx < 0 || idx + 2 + nLen > len) return -1;
    let match = true;
    for (let k = 0; k < nLen; k++) {
      let c = html.charCodeAt(idx + 2 + k);
      if (c >= 65 && c <= 90) c += 32;
      if (c !== lowerName.charCodeAt(k)) {
        match = false;
        break;
      }
    }
    if (match) return idx;
    pos = idx + 2;
  }
}

function tagName(html: string, from: number): string {
  let i = from;
  const len = html.length;
  if (i < len && html.charCodeAt(i) === 47 /* '/' */) i++;
  let name = "";
  while (i < len) {
    let c = html.charCodeAt(i);
    if (c >= 65 && c <= 90) c += 32;
    if ((c >= 97 && c <= 122) || (c >= 48 && c <= 57)) name += String.fromCharCode(c);
    else break;
    i++;
  }
  return name;
}

function decodeEntity(name: string): string | null {
  switch (name) {
    case "nbsp":
      return " ";
    case "amp":
      return "&";
    case "lt":
      return "<";
    case "gt":
      return ">";
    case "quot":
      return '"';
    case "apos":
      return "'";
  }
  let cp: number | null = null;
  if (/^#[0-9]{1,7}$/.test(name)) cp = Number.parseInt(name.slice(1), 10);
  else if (/^#[xX][0-9a-fA-F]{1,6}$/.test(name)) cp = Number.parseInt(name.slice(2), 16);
  if (cp === null || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return null;
  return cp === 0xa0 ? " " : String.fromCodePoint(cp);
}
