// A letter as plain text: what the person wrote, with links that can be followed and none of the history under it.
// The text comes from the sanitised body, and is only ever shown as text.
import { splitQuoted } from "@akatsuki/wire";
import type { BodyLike } from "../../src/vm/bodyDocument.ts";
import { linkPolicy } from "../../src/vm/bodyDocument.ts";
import { htmlToText, visibleText } from "../../src/vm/threadAi.ts";

export interface Piece {
  text: string;
  /** Opens outside the app; only http, https and mailto. */
  url: string | null;
}

const LINK = /\bhttps?:\/\/[^\s<>"“”]+|\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gi;

export function pieces(text: string): Piece[] {
  const out: Piece[] = [];
  let at = 0;
  for (const m of text.matchAll(LINK)) {
    // The full stop after a link ends the sentence, not the address.
    const raw = m[0].replace(/[).,;:!?\]]+$/, "");
    const url = raw.includes("://") ? raw : `mailto:${raw}`;
    if (linkPolicy(url, false).kind !== "external") continue;
    if (m.index > at) out.push({ text: text.slice(at, m.index), url: null });
    out.push({ text: raw.length > 60 ? `${raw.slice(0, 57)}…` : raw, url });
    at = m.index + raw.length;
  }
  if (at < text.length) out.push({ text: text.slice(at), url: null });
  return out;
}

export const letterText = (body: BodyLike | null | undefined, snippet: string): string =>
  visibleText(body, snippet).trim();

/** What was quoted under the letter, as text; "" when nothing was. */
export function quotedText(body: BodyLike | null | undefined): string {
  if (!body) return "";
  if (body.text !== null && body.quoted.textStart !== null)
    return splitQuoted(body.text, body.quoted.textStart)
      .quoted.replace(/^[ \t]*>+ ?/gm, "")
      .trim();
  if (body.html !== null && body.quoted.htmlStart !== null)
    return htmlToText(splitQuoted(body.html, body.quoted.htmlStart).quoted).trim();
  return "";
}

/** The sender laid this out: a table, pictures or styles. As text it would lose something. */
export const laidOut = (body: BodyLike | null | undefined): boolean =>
  !!body?.html && /<(?:table|img|style|h[1-3]|ul|ol|video)\b|data-akatsuki-src/i.test(body.html);
export const formatted = (body: BodyLike | null | undefined): boolean =>
  laidOut(body) || (!!body?.html && /<(?:a|b|strong|em|i|u|font|span)\b/i.test(body.html));

/** "Hi Sami," on a line of its own: a preview of three lines has no room for it. */
const GREETING = /^[^\n.!?]{1,40}[,!]?\n+(?=\S)/;
export const withoutGreeting = (text: string): string =>
  /^(?:hi|hey|hello|dear|good (?:morning|afternoon|evening)|morning|hallo|liebe[r]?|guten|salut|bonjour|ciao)\b/i.test(
    text,
  )
    ? text.replace(GREETING, "")
    : text;

/** Paragraphs, so that the space between them can be less than a line. */
export const paragraphs = (text: string): string[] => text.split(/\n[ \t]*\n\s*/).filter((x) => x.trim());

/**
 * The beginning of a long letter, up to the end of a paragraph or a sentence; null when all of it may stand. What is
 * left over has to be worth a tap.
 */
export function opening(text: string, max = 300): string | null {
  if (text.length <= max * 1.4) return null;
  const head = text.slice(0, max);
  const paragraph = head.lastIndexOf("\n\n");
  if (paragraph > max * 0.45) return head.slice(0, paragraph).trim();
  const sentence = [...head.matchAll(/[.!?]["”’)]?\s/g)].at(-1);
  if (sentence && sentence.index > max * 0.35) return head.slice(0, sentence.index + 1).trim();
  return `${head.slice(0, Math.max(head.lastIndexOf(" "), 1)).trim()}…`;
}
