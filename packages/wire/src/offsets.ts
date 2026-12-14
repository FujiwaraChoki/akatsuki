// Offsets on the wire are UTF-8 byte offsets (D-251). The worker and the desktop are Rust, whose strings are
// UTF-8, so `MessageBody.quoted.htmlStart` / `textStart` count bytes. JavaScript strings are UTF-16: an
// offset must be converted before `slice()`, or any non-ASCII character before the quote (é, 東, 😀) shifts
// the cut. Fixture: fixtures/offsets.json and fixtures/worker/message-body.non-ascii.json.

/** The UTF-8 byte length of a string (equals `new TextEncoder().encode(s).length`). */
export function utf8ByteLength(s: string): number {
  let n = 0;
  const len = s.length;
  for (let i = 0; i < len; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) {
      n += 1;
    } else if (c < 0x800) {
      n += 2;
    } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < len) {
      const next = s.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        n += 4;
        i++;
      } else {
        n += 3;
      }
    } else {
      n += 3;
    }
  }
  return n;
}

/**
 * Converts a UTF-8 byte offset into `s` to the UTF-16 index for `s.slice()`. Throws `RangeError` when the
 * offset is negative, not an integer, past the end, or inside a multi-byte character (a server bug).
 */
export function utf8OffsetToUtf16(s: string, byteOffset: number): number {
  if (!Number.isInteger(byteOffset) || byteOffset < 0) throw new RangeError(`bad byte offset ${byteOffset}`);
  let bytes = 0;
  const len = s.length;
  let i = 0;
  while (i < len) {
    if (bytes === byteOffset) return i;
    if (bytes > byteOffset) break;
    const c = s.charCodeAt(i);
    if (c < 0x80) {
      bytes += 1;
      i += 1;
    } else if (c < 0x800) {
      bytes += 2;
      i += 1;
    } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < len) {
      const next = s.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 2;
      } else {
        bytes += 3;
        i += 1;
      }
    } else {
      bytes += 3;
      i += 1;
    }
  }
  if (bytes === byteOffset) return i;
  throw new RangeError(
    bytes > byteOffset
      ? `byte offset ${byteOffset} is inside a character`
      : `byte offset ${byteOffset} is past the end`,
  );
}

/** Converts a UTF-16 index (a JavaScript string position) to a UTF-8 byte offset. */
export function utf16ToUtf8Offset(s: string, index: number): number {
  if (!Number.isInteger(index) || index < 0 || index > s.length) throw new RangeError(`bad index ${index}`);
  return utf8ByteLength(s.slice(0, index));
}

/**
 * Splits a body at a quoted-history byte offset: `{ visible, quoted }`, with `quoted` empty when the offset
 * is `null`. An invalid offset (out of range or mid-character) keeps the whole body visible instead of
 * throwing, so a bad server value never hides text.
 */
export function splitQuoted(s: string, byteOffset: number | null): { visible: string; quoted: string } {
  if (byteOffset === null) return { visible: s, quoted: "" };
  try {
    const i = utf8OffsetToUtf16(s, byteOffset);
    return { visible: s.slice(0, i), quoted: s.slice(i) };
  } catch {
    return { visible: s, quoted: "" };
  }
}
