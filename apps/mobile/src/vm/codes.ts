// Verification codes in a conversation: the "Copy code" cards above the thread (like Gmail's). Detection is
// `findVerificationCode` from @akatsuki/mail-model, run on the visible (non-quoted) part of each body so a reply
// that quotes an old code does not offer it again. Memoized per body object: bodies come from the cache in
// lib/bodies and keep their identity across renders.
import { findVerificationCode } from "@akatsuki/mail-model";
import { splitQuoted } from "@akatsuki/wire";
import type { BodyLike } from "./bodyDocument";

type CodeBody = Pick<BodyLike, "html" | "text" | "quoted">;

const memo = new WeakMap<CodeBody, { subject: string; code: string | null }>();

/** The code in one message, or `null`; computed once per (body, subject). */
export function messageCode(subject: string, body: CodeBody): string | null {
  const hit = memo.get(body);
  if (hit && hit.subject === subject) return hit.code;
  const html = body.html === null ? null : splitQuoted(body.html, body.quoted.htmlStart).visible;
  const text = body.text === null ? null : splitQuoted(body.text, body.quoted.textStart).visible;
  const code = findVerificationCode({ subject, text, html });
  memo.set(body, { subject, code });
  return code;
}

export interface ThreadCode {
  messageId: string;
  code: string;
}

/** Most cards shown above one conversation (older codes have usually expired). */
export const MAX_CODE_CARDS = 3;

/**
 * The codes of a conversation, newest message first, one card per distinct code. `messages` is oldest first (the
 * thread order); messages without a ready body are skipped.
 */
export function threadCodes(
  messages: readonly { id: string; subject: string; body: CodeBody | null }[],
): ThreadCode[] {
  const out: ThreadCode[] = [];
  const seen = new Set<string>();
  for (let i = messages.length - 1; i >= 0 && out.length < MAX_CODE_CARDS; i--) {
    const m = messages[i]!;
    if (!m.body) continue;
    const code = messageCode(m.subject, m.body);
    if (!code || seen.has(code)) continue;
    seen.add(code);
    out.push({ messageId: m.id, code });
  }
  return out;
}

/** What a screen reader says for the copy button: the code one character at a time. */
export function copyCodeLabel(code: string): string {
  return `Copy verification code ${[...code].join(" ")}`;
}
