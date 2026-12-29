// Someone else's words, on the bare page. Text is set in our type; HTML goes through the sanitiser's output in a
// sandboxed frame (mail/bodyHtml.ts, mail/MessageFrame.tsx). Quoted history, remote pictures and trackers are named in
// one quiet line each, and never shown without asking.

import { findVerificationCode } from "@akatsuki/mail-model";
import { nameOf } from "@akatsuki/pilot";
import { errorMessage } from "@akatsuki/ui";
import { splitQuoted } from "@akatsuki/wire";
import { Fragment, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useSyncOrigin } from "../../backend/context.tsx";
import type { MessageBody, MessageMeta } from "../../backend/types.ts";
import { fileSize } from "../../lib/format.ts";
import { useTheme } from "../../lib/theme.ts";
import { prepareHtml, textParagraphs } from "../../mail/bodyHtml.ts";
import { MessageFrame } from "../../mail/MessageFrame.tsx";
import type { BodyView } from "../data/bodies.ts";
import { useMailbox } from "../data/mailbox.tsx";
import { TextAction } from "../kit/controls.tsx";
import { useKeys } from "../kit/keys.tsx";
import { rememberFrame } from "./frames.ts";

const URL_RE = /\bhttps?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/g;

/** A line of plain text with its web addresses as links. */
function linked(line: string) {
  const out = [];
  let at = 0;
  for (const m of line.matchAll(URL_RE)) {
    out.push(line.slice(at, m.index));
    out.push(
      <a key={m.index} href={m[0]} target="_blank" rel="noopener noreferrer">
        {m[0].replace(/^https?:\/\/(?:www\.)?/, "").replace(/\/$/, "")}
      </a>,
    );
    at = m.index + m[0].length;
  }
  out.push(line.slice(at));
  return out.map((x, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: pieces of one line
    <Fragment key={i}>{x}</Fragment>
  ));
}

export function Message({
  meta,
  view,
  retry,
  clamp,
  showImages,
  onShowImages,
  children,
}: {
  meta: MessageMeta;
  view: BodyView;
  retry: () => void;
  /** Folds a long message behind "Read the rest". */
  clamp: boolean;
  showImages: boolean;
  onShowImages: () => void;
  /** More for the line under the message. */
  children?: ReactNode;
}) {
  const { offline } = useMailbox();
  if (view.status === "ready")
    return (
      <Body meta={meta} body={view.body} clamp={clamp} showImages={showImages} onShowImages={onShowImages}>
        {children}
      </Body>
    );
  if (view.status === "loading")
    return (
      <>
        <div className="fo-words" aria-busy="true">
          <p>{meta.snippet}</p>
        </div>
        <div className="fo-meta">{children}</div>
      </>
    );
  return (
    <div className="fo-words">
      <p>{meta.snippet}</p>
      <p className="fo-small fo-soft fo-line">
        {view.status === "gone"
          ? "The rest of this message is gone from your mailbox."
          : offline
            ? "The rest of this message is not on this device. It loads when you are back online."
            : `The rest of this message did not load. ${errorMessage(view.error)}`}
        {view.status === "error" && !offline && (
          <TextAction small ink underline onClick={retry}>
            Try again
          </TextAction>
        )}
      </p>
    </div>
  );
}

function Body({
  meta,
  body,
  clamp,
  showImages,
  onShowImages,
  children,
}: {
  meta: MessageMeta;
  body: MessageBody;
  clamp: boolean;
  showImages: boolean;
  onShowImages: () => void;
  /** More for the line under the message. */
  children?: ReactNode;
}) {
  const { backend, prefs, m, toast } = useMailbox();
  const syncOrigin = useSyncOrigin();
  const theme = useTheme();
  const sender = meta.from?.email ?? null;
  const pref = backend.useSenderPref(sender);
  const [quoted, setQuoted] = useState(false);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  const folded = clamp && long && !open;
  const allow = showImages || prefs.remoteImages === "proxy" || pref?.allowRemoteImages === true;

  const html = useMemo(
    () => (body.html ? splitQuoted(body.html, body.quoted.htmlStart) : null),
    [body.html, body.quoted.htmlStart],
  );
  const text = useMemo(
    () => (body.text ? splitQuoted(body.text, body.quoted.textStart) : null),
    [body.text, body.quoted.textStart],
  );
  const cid = useInlineImages(body, html?.visible ?? null, syncOrigin);
  const shownHtml = html ? (quoted ? `${html.visible}${html.quoted}` : html.visible) : null;
  const prepared = useMemo(
    () =>
      shownHtml === null ? null : prepareHtml(shownHtml, { showImages: allow, syncOrigin, cidImages: cid }),
    [shownHtml, allow, syncOrigin, cid],
  );
  // A plain letter that only happens to be HTML is set in our type like every other letter.
  const plain = !!prepared?.plainLooking && !!text?.visible.trim() && !hasMarkup(prepared.html);
  const code = useMemo(
    () =>
      findVerificationCode({
        subject: meta.subject,
        text: text?.visible ?? null,
        html: html?.visible ?? null,
      }),
    [meta.subject, text, html],
  );
  const blocked = prepared && !plain && !allow ? prepared.blockedImages : 0;
  useKeys({ "thread.showImages": blocked > 0 && onShowImages });
  const frameHtml = prepared && (blocked ? NO_GAPS + prepared.html : prepared.html);
  const title = `Message from ${nameOf(meta.from)}`;
  const dark = theme.mode === "dark";
  const mode = dark && prepared?.plainLooking ? "dark" : "light";
  const paper = dark && !prepared?.plainLooking;
  useEffect(
    () => (frameHtml && !plain ? rememberFrame(title, { html: frameHtml, mode, paper }) : undefined),
    [frameHtml, plain, title, mode, paper],
  );

  const words = plain || !prepared;
  const more = words ? !!text?.quoted.trim() : !!html?.quoted.trim();
  return (
    <>
      {code && (
        <p className="fo-code">
          <span className="fo-title">{code}</span>
          <TextAction
            small
            ink
            underline
            onClick={() =>
              void navigator.clipboard
                .writeText(code)
                .then(() => toast({ title: "Copied the code", durationMs: 2500 }))
            }
          >
            Copy the code
          </TextAction>
        </p>
      )}
      {blocked > 0 && (
        <p className="fo-line fo-line--first fo-small fo-soft">
          {blocked === 1 ? "The picture stays" : "Pictures stay"} off, so nobody sees that you read this.
          <TextAction small ink underline shortcut="thread.showImages" onClick={onShowImages}>
            Show {blocked === 1 ? "it" : "them"}
          </TextAction>
          {sender && (
            <TextAction
              small
              underline
              onClick={() => void m.setSenderPref({ sender, allowRemoteImages: true }).catch(() => undefined)}
            >
              Always from this sender
            </TextAction>
          )}
        </p>
      )}
      <Fold folded={folded} onLong={setLong} frame={!words}>
        {words ? (
          <div className="fo-words">
            {textParagraphs(`${text?.visible ?? ""}${quoted ? `\n\n${text?.quoted ?? ""}` : ""}`).map(
              (p, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: paragraphs are positional
                <p key={i} data-quoted={p.startsWith(">") || undefined}>
                  {linked(p.replace(/^> ?/gm, ""))}
                </p>
              ),
            )}
          </div>
        ) : (
          <div className="fo-frame" data-paper={paper || undefined}>
            <MessageFrame
              html={frameHtml!}
              measureHtml={blocked ? NO_GAPS + prepared!.measureHtml : prepared!.measureHtml}
              syncOrigin={syncOrigin}
              title={title}
              mode={mode}
              paper={paper}
            />
          </div>
        )}
      </Fold>
      {!folded && body.trackersRemoved > 0 && (
        <p className="fo-line fo-small fo-soft">
          {body.trackersRemoved === 1 ? "One tracker was" : `${body.trackersRemoved} trackers were`} removed
          from this message.
        </p>
      )}
      <div className="fo-meta">
        {folded && (
          <TextAction small ink underline onClick={() => setOpen(true)}>
            Read the rest
          </TextAction>
        )}
        <Files meta={meta} body={body} />
        {children}
        {!folded && more && (
          <TextAction small aria-expanded={quoted} onClick={() => setQuoted((q) => !q)}>
            {quoted ? "Hide the quoted text" : "Show the quoted text"}
          </TextAction>
        )}
      </div>
    </>
  );
}

/** A picture that stays off takes no room. The line above the message says that there are some. */
const NO_GAPS = "<style>.ak-img-ph{display:none!important}</style>";

/** Lists, links, tables, pictures and emphasis are worth a frame; bare paragraphs are not. */
const hasMarkup = (html: string) =>
  /<(?:a|img|table|ul|ol|b|strong|i|em|u|h[1-6]|hr|pre|blockquote|font|center)[\s>]/i.test(html);

/** Pictures that came inside the message: they load from the mailbox, so they need no consent. */
function useInlineImages(body: MessageBody, html: string | null, syncOrigin: string | null) {
  const { backend } = useMailbox();
  const [found, setFound] = useState<Map<string, string>>(() => new Map());
  const missing = useMemo(
    () =>
      html
        ? prepareHtml(html, { showImages: false, syncOrigin, cidImages: new Map() }).missingCids.join(",")
        : "",
    [html, syncOrigin],
  );
  useEffect(() => {
    if (!missing) return;
    const stop = new AbortController();
    void Promise.all(
      missing.split(",").map(async (part) => {
        const blob = await backend.worker.getPartBlob(body.messageId, part, stop.signal).catch(() => null);
        if (!blob || !/^image\/(png|gif|jpeg|webp)$/.test(blob.type)) return null;
        const url = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.readAsDataURL(blob);
        });
        return [part, url] as const;
      }),
    ).then((all) => {
      const loaded = all.filter((x) => x !== null);
      if (!stop.signal.aborted && loaded.length) setFound(new Map(loaded));
    });
    return () => stop.abort();
  }, [missing, body.messageId, backend.worker]);
  return found;
}

/** The first lines, fading out. A message that almost fits is shown whole. */
function Fold({
  folded,
  onLong,
  frame,
  children,
}: {
  folded: boolean;
  onLong: (long: boolean) => void;
  frame: boolean;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const report = useRef(onLong);
  report.current = onLong;
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      // Registered as a length in stage.css, so this is in pixels.
      const limit = Number.parseFloat(getComputedStyle(el).getPropertyValue("--fo-fold")) || 208;
      report.current(el.firstElementChild!.getBoundingClientRect().height > limit + 40);
      const cut = wholeLines(el, limit);
      if (cut) el.style.setProperty("--fo-cut", `${cut}px`);
      else el.style.removeProperty("--fo-cut");
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el.firstElementChild!);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={box} className="fo-fold" data-folded={folded || undefined} data-frame={frame || undefined}>
      <div>{children}</div>
    </div>
  );
}

/** The height at which the last whole line above `limit` ends. Null for a frame, whose lines are its own. */
function wholeLines(box: HTMLElement, limit: number): number | null {
  const words = box.querySelector(".fo-words");
  if (!words) return null;
  const from = words.getBoundingClientRect().top;
  const line = Number.parseFloat(getComputedStyle(words).lineHeight);
  let cut = 0;
  for (const p of words.children) {
    const r = p.getBoundingClientRect();
    const top = r.top - from;
    if (top + line > limit) break;
    cut = top + Math.min(Math.round(r.height / line), Math.floor((limit - top) / line)) * line;
  }
  return cut || null;
}

function Files({ meta, body }: { meta: MessageMeta; body: MessageBody }) {
  const { backend, toast } = useMailbox();
  const files = body.attachments.filter((a) => !a.inline);
  return files.map((a) => (
    <TextAction
      key={a.partId}
      small
      ink
      underline
      aria-label={`Download ${a.filename}, ${fileSize(a.size)}`}
      onClick={async () => {
        try {
          const link = document.createElement("a");
          link.href = await backend.worker.createLink(meta._id, a.partId);
          link.download = a.filename;
          link.rel = "noopener noreferrer";
          link.click();
        } catch (e) {
          toast({ title: `${a.filename} did not download. ${errorMessage(e)}`, tone: "error" });
        }
      }}
    >
      {a.filename}
    </TextAction>
  ));
}
