// How a message body is shown. Plain text, and HTML that is only text in disguise, is set in the page's own type.
// Anything with a layout of its own (tables, images, styles) goes to the sandboxed web view (src/components/
// ThreadBody) in a document made of the sanitised body, with the same content policy as everywhere in the app.
import { splitQuoted } from "@akatsuki/wire";
import {
  type BodyLike,
  contentSecurityPolicy,
  type DocOptions,
  escapeHtml,
  messageBodyHtml,
} from "../../src/vm/bodyDocument";
import { htmlToText } from "../../src/vm/threadAi";

export type Shown =
  | {
      kind: "text";
      text: string;
      quoted: string /** There is an HTML original to look at. */;
      original: boolean;
    }
  | { kind: "html" };

const LAYOUT =
  /<(?:table|ol|pre|img|style|video|svg|picture|center|h[1-3])\b|\bdata-akatsuki-(?:src|cid)=|background(?:-color)?\s*:/i;
const LINK = /<a\b[^>]*\bhref\s*=/i;

/** Paragraphs stay apart and list items keep their mark, which the text for the model does not need. */
const pageText = (html: string) =>
  htmlToText(html.replace(/<\/(?:p|ul)>/gi, "$&<br>").replace(/<li\b[^>]*>/gi, "$&\u2022 "));

export function shownAs(body: BodyLike): Shown {
  if (body.html !== null) {
    const { visible, quoted } = splitQuoted(body.html, body.quoted.htmlStart);
    // A link shown without its address would hide where it goes; the web view opens it properly.
    if (LAYOUT.test(visible) || LINK.test(visible)) return { kind: "html" };
    return { kind: "text", text: pageText(visible), quoted: pageText(quoted), original: true };
  }
  const { visible, quoted } = splitQuoted(body.text ?? "", body.quoted.textStart);
  return { kind: "text", text: visible.trim(), quoted: quoted.trim(), original: false };
}

const URL_RE = /\bhttps?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/g;

/** Plain text cut at its web addresses. */
export function linkPieces(text: string): { text: string; url: string | null }[] {
  const out: { text: string; url: string | null }[] = [];
  let at = 0;
  for (const m of text.matchAll(URL_RE)) {
    if (m.index > at) out.push({ text: text.slice(at, m.index), url: null });
    out.push({ text: m[0], url: m[0] });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at), url: null });
  return out;
}

/** Brings its own background and its own margins: ours around them would be a frame in a frame. */
const FRAMED = /<(?:table|td|div)\b[^>]*(?:\bbgcolor\s*=|background(?:-color)?\s*:)/i;

/** The document for one HTML message, without a header of its own: the stage has said who wrote. */
export function messageDocument(id: string, body: BodyLike, opts: DocOptions & { bottom: number }): string {
  const t = opts.theme;
  // Attachments are rows of the app, not of the document.
  const inner = messageBodyHtml(id, { ...body, attachments: body.attachments.filter((a) => a.inline) }, opts);
  // A message with its own ground is a card at the paper's edge, in both modes; in the dark every other one is white.
  const framed = t.dark || FRAMED.test(inner);
  const css = `
:root{color-scheme:${t.dark ? "dark" : "light"}}
html,body{margin:0;padding:0;background:${t.background};color:${t.foreground}}
body{font:17px/1.5 -apple-system,system-ui,sans-serif;-webkit-text-size-adjust:100%;overflow-wrap:anywhere;padding:0 ${framed ? 8 : 24}px ${Math.round(opts.bottom)}px}
.paper{background:${t.paper};color:${t.paperText};${framed ? `border-radius:16px;padding:${FRAMED.test(inner) ? 0 : 16}px;` : ""}overflow-x:auto}
.paper img{max-width:100%;height:auto}
.paper table{max-width:100%}
.paper blockquote{margin:0 0 1em;padding:0 0 0 16px;color:${t.paperMuted ?? t.muted}}
details.quoted>summary{display:inline-block;list-style:none;cursor:pointer;color:${t.muted};padding:12px 0;letter-spacing:2px}
details.quoted>summary::-webkit-details-marker{display:none}`;
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${escapeHtml(contentSecurityPolicy(opts.imageOrigin))}"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><style>${css}</style></head><body>${inner}</body></html>`;
}
