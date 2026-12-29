// One message, quoted on the page: who and when in the left margin, its words indented, its files on the right.
// HTML is hostile and only ever shown through the shared sanitised frame.
import { findVerificationCode } from "@akatsuki/mail-model";
import { capitalize, countOf, firstNameOf, listSome, nameOf } from "@akatsuki/pilot";
import { errorMessage } from "@akatsuki/ui";
import { splitQuoted } from "@akatsuki/wire";
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useBackend, useSyncOrigin } from "../../backend/context.tsx";
import type { MessageBody, MessageMeta } from "../../backend/types.ts";
import { fileSize } from "../../lib/format.ts";
import { useTheme } from "../../lib/theme.ts";
import { prepareHtml, textParagraphs } from "../../mail/bodyHtml.ts";
import { MessageFrame } from "../../mail/MessageFrame.tsx";
import { notify } from "../kit/notices.tsx";
import { fullStamp, stamp } from "../kit/text.ts";
import { Word } from "../kit/Word.tsx";
import type { Body } from "../state/bodies.ts";
import { useMail } from "../state/mail.tsx";

/** A line of the page with its two margins. */
export function Row({
  left,
  right,
  children,
  className,
}: {
  left?: ReactNode;
  right?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`pa-row ${className ?? ""}`}>
      {left && <div className="pa-row__left">{left}</div>}
      <div className="pa-row__body">{children}</div>
      {right && <div className="pa-row__right">{right}</div>}
    </div>
  );
}

const blobToDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });

const URLS = /(https?:\/\/[^\s<>"')\]]+[^\s<>"')\].,;:!?])/g;
/** Plain text with its links. */
function Linked({ text }: { text: string }) {
  return text.split(URLS).map((part, i) =>
    i % 2 === 1 ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed text
      <a key={i} className="pa-inline" href={part} target="_blank" rel="noopener noreferrer">
        {part}
      </a>
    ) : (
      part
    ),
  );
}

/** The block with name, title and address under a letter, which says again who wrote. */
function signed(paragraphs: string[], by: string | undefined): [words: string[], signature: string | null] {
  const last = paragraphs[paragraphs.length - 1]?.trim() ?? "";
  const lines = last.split("\n").map((l) => l.trim());
  if (lines[0] === "--") lines.shift();
  else if (!by || lines[0]?.toLowerCase() !== by.toLowerCase()) return [paragraphs, null];
  if (paragraphs.length < 2 || lines.length < 2 || lines.length > 8) return [paragraphs, null];
  return [paragraphs.slice(0, -1), lines.filter(Boolean).join(", ")];
}

function Words({ text, by }: { text: string; by?: string }) {
  const [paragraphs, signature] = signed(textParagraphs(text.trim()), by);
  return (
    <div className="pa-words">
      {paragraphs.map((p, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: paragraphs of one fixed text
        <p key={i}>
          <Linked text={p} />
        </p>
      ))}
      {signature && (
        <p className="pa-words__signature">
          <Linked text={signature} />
        </p>
      )}
    </div>
  );
}

// A picture that is not loaded keeps no empty space on the page; the margin says that it is missing.
const NO_GAPS = "<style>.ak-img-ph{display:none!important}</style>";

function Html({
  html,
  body,
  meta,
  images,
  onBlocked,
}: {
  html: string;
  body: MessageBody;
  meta: MessageMeta;
  images: boolean;
  onBlocked: (n: number) => void;
}) {
  const { worker } = useBackend();
  const syncOrigin = useSyncOrigin();
  const { mode } = useTheme();
  const [cids, setCids] = useState<ReadonlyMap<string, string>>(new Map());
  const ready = useMemo(
    () => prepareHtml(html, { showImages: images, syncOrigin, cidImages: cids }),
    [html, images, syncOrigin, cids],
  );
  useEffect(() => onBlocked(ready.blockedImages), [ready.blockedImages, onBlocked]);
  const missing = ready.missingCids.join();
  useEffect(() => {
    if (!missing) return;
    const stop = new AbortController();
    for (const partId of missing.split(","))
      worker
        .getPartBlob(body.messageId as never, partId, stop.signal)
        .then(blobToDataUrl)
        .then((url) => !stop.signal.aborted && setCids((m) => new Map(m).set(partId, url)))
        .catch(() => undefined);
    return () => stop.abort();
  }, [missing, worker, body.messageId]);
  const dark = mode === "dark";
  return (
    <MessageFrame
      html={ready.html + NO_GAPS}
      measureHtml={ready.measureHtml + NO_GAPS}
      syncOrigin={syncOrigin}
      title={`Message from ${nameOf(meta.from)}`}
      mode={dark && ready.plainLooking ? "dark" : "light"}
      paper={dark && !ready.plainLooking}
    />
  );
}

/** Kinds a browser draws and nothing else. */
const PICTURE = /^image\/(?:jpeg|png|webp|gif|avif)$/i;
const PICTURE_BYTES = 12 * 1024 * 1024;

/** Pictures that were sent along stand under the words, as in a letter. They come from the mailbox, not the web. */
function Pictures({
  files,
  meta,
  onOpen,
}: {
  files: MessageBody["attachments"];
  meta: MessageMeta;
  onOpen: (partId: string) => void;
}) {
  const { worker } = useBackend();
  const [urls, setUrls] = useState<ReadonlyMap<string, string>>(new Map());
  const ids = files.map((f) => f.partId).join("\n");
  useEffect(() => {
    const stop = new AbortController();
    const made: string[] = [];
    for (const partId of ids.split("\n"))
      worker.getPartBlob(meta._id, partId, stop.signal).then(
        (blob) => {
          if (stop.signal.aborted) return;
          const url = URL.createObjectURL(blob);
          made.push(url);
          setUrls((m) => new Map(m).set(partId, url));
        },
        // Its name stays in the margin, where it can be opened.
        () => undefined,
      );
    return () => {
      stop.abort();
      for (const url of made) URL.revokeObjectURL(url);
    };
  }, [ids, worker, meta._id]);
  return (
    <div className="pa-pictures">
      {files.map((f) => {
        const url = urls.get(f.partId);
        return (
          <button
            key={f.partId}
            type="button"
            aria-label={`Open ${f.filename}`}
            onClick={() => onOpen(f.partId)}
          >
            {url && <img src={url} alt="" />}
          </button>
        );
      })}
    </div>
  );
}

/** A long letter is cut where the reply would leave the screen, until someone wants to read all of it. */
const LONG_PX = 560;

export function MessageRow({
  meta,
  body,
  onRetry,
  images,
  onShowImages,
  latest,
  subject,
  aside,
  onFold,
}: {
  meta: MessageMeta;
  body: Body;
  onRetry: () => void;
  images: boolean;
  onShowImages: () => void;
  /** The newest message is never folded away. */
  latest: boolean;
  /** What the conversation is called, under who and when. */
  subject?: string;
  /** Said beside the letter: what is due. */
  aside?: ReactNode;
  onFold?: () => void;
}) {
  const { tz, now, myEmails, m } = useMail();
  const { worker } = useBackend();
  const [quoted, setQuoted] = useState(false);
  const [blocked, setBlocked] = useState(0);
  const [whole, setWhole] = useState(!latest);
  const [tall, setTall] = useState(false);
  const inner = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = inner.current;
    if (!el || whole) return;
    const measure = () => setTall(el.scrollHeight > LONG_PX + 160);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    for (const c of el.children) ro.observe(c);
    ro.observe(el);
    return () => ro.disconnect();
  }, [whole]);

  const data = body.status === "ready" ? body.body : null;
  const parts = useMemo(() => {
    if (!data) return null;
    // Letters of plain words are set by the page; only mail with a design of its own needs the frame.
    if (data.html && !isPlain(data.html)) {
      const s = splitQuoted(data.html, data.quoted.htmlStart);
      return { html: true, visible: s.visible, quoted: s.quoted };
    }
    const s = data.text ? splitQuoted(data.text, data.quoted.textStart) : null;
    if (s) return { html: false, visible: s.visible, quoted: s.quoted };
    return data.html
      ? { html: true, visible: data.html, quoted: null }
      : { html: false, visible: "", quoted: null };
  }, [data]);
  const files = data?.attachments.filter((a) => !a.inline) ?? [];
  const pictures = files.filter((f) => PICTURE.test(f.mimeType) && f.size <= PICTURE_BYTES);
  const code = useMemo(
    () => (data?.text && latest ? findVerificationCode({ subject: meta.subject, text: data.text }) : null),
    [data, latest, meta.subject],
  );
  const mine = meta.isOutbound;
  const others = [...meta.to, ...meta.cc].filter((a) => !myEmails.has(a.email.toLowerCase()));
  const toMe = [...meta.to, ...meta.cc].some((a) => myEmails.has(a.email.toLowerCase()));
  const to = mine
    ? `to ${listSome(others.map(firstNameOf), 2) || "yourself"}`
    : others.length > 0
      ? `to ${toMe ? "you and " : ""}${listSome(others.map(firstNameOf), 2)}`
      : null;

  const open = async (partId: string) => {
    // The tab opens in the press itself; browsers block it a moment later.
    const tab = window.open("", "_blank");
    try {
      const url = await worker.createLink(meta._id, partId);
      if (tab) {
        tab.opener = null;
        tab.location.href = url;
      } else window.location.assign(url);
    } catch (e) {
      tab?.close();
      notify({ title: errorMessage(e), tone: "error" });
    }
  };

  const sender = meta.from?.email.toLowerCase();
  const right = (aside || files.length > 0 || blocked > 0 || (data?.trackersRemoved ?? 0) > 0) && (
    <>
      {aside}
      {files.map((f) => (
        <p key={f.partId}>
          <Word full className="pa-file" title={f.filename} onClick={() => void open(f.partId)}>
            {f.filename || "Attachment"}
          </Word>
          <span className="pa-file__size">{fileSize(f.size)}</span>
        </p>
      ))}
      {blocked > 0 && (
        <p>
          {blocked === 1 ? "A picture is" : `${capitalize(countOf(blocked, "picture", "pictures"))} are`} not
          loaded.{" "}
          <Word inline onClick={onShowImages}>
            Show {blocked === 1 ? "it" : "them"}
          </Word>
          {sender && (
            <>
              , or{" "}
              <Word
                inline
                onClick={() => {
                  onShowImages();
                  void m.setSenderPref({ sender, allowRemoteImages: true }).catch(() => undefined);
                }}
              >
                always for {firstNameOf(meta.from)}
              </Word>
            </>
          )}
          .
        </p>
      )}
      {(data?.trackersRemoved ?? 0) > 0 && (
        <p>{capitalize(countOf(data!.trackersRemoved, "tracker", "trackers"))} removed.</p>
      )}
    </>
  );

  return (
    <Row
      className={parts?.html ? "pa-message pa-message--html" : "pa-message"}
      left={
        <>
          <p className="pa-message__who">{mine ? "You" : nameOf(meta.from)}</p>
          <p title={fullStamp(meta.date, tz)}>{stamp(meta.date, now, tz)}</p>
          {to && <p>{to}</p>}
          {mine && <Opened messageId={meta._id} />}
          {subject && <p className="pa-message__subject">{subject}</p>}
          {onFold && (
            <p>
              <Word onClick={onFold}>Fold</Word>
            </p>
          )}
        </>
      }
      right={right || undefined}
    >
      {code && (
        <p className="pa-code">
          <span className="pa-code__digits">{code}</span>
          <Word
            full
            onClick={() => {
              void navigator.clipboard?.writeText(code).then(() => notify({ title: "Code copied." }));
            }}
          >
            Copy the code
          </Word>
        </p>
      )}
      <div ref={inner} className="pa-message__in" data-cut={(!whole && tall) || undefined}>
        {body.status === "loading" && <p className="pa-quiet">{meta.snippet}</p>}
        {body.status === "error" && (
          <p className="pa-quiet">
            {meta.snippet}
            <br />
            {errorMessage(body.error)}{" "}
            <Word inline onClick={onRetry}>
              Try again
            </Word>
          </p>
        )}
        {parts &&
          (parts.html && data ? (
            <Html html={parts.visible} body={data} meta={meta} images={images} onBlocked={setBlocked} />
          ) : (
            <Words text={parts.visible || meta.snippet} by={nameOf(meta.from)} />
          ))}
      </div>
      {pictures.length > 0 && (
        <Pictures files={pictures.slice(0, 6)} meta={meta} onOpen={(partId) => void open(partId)} />
      )}
      {!whole && tall && (
        <Word full onClick={() => setWhole(true)}>
          Read all of it
        </Word>
      )}
      {parts?.quoted?.trim() &&
        (quoted ? (
          <div className="pa-message__quote">
            {parts.html && data ? (
              <Html html={parts.quoted} body={data} meta={meta} images={images} onBlocked={() => {}} />
            ) : (
              <Words text={parts.quoted.replace(/^> ?/gm, "")} />
            )}
            <Word onClick={() => setQuoted(false)}>Hide the earlier text</Word>
          </div>
        ) : (
          (whole || !tall) && <Word onClick={() => setQuoted(true)}>Show the text it answers</Word>
        ))}
    </Row>
  );
}

/** Whether a letter with a receipt was opened. A hint, so it says "perhaps" when a machine may have done it. */
function Opened({ messageId }: { messageId: MessageMeta["_id"] }) {
  const { tz, now } = useMail();
  const r = useBackend().useReadReceipt(messageId);
  if (!r) return null;
  const last = r.opens[r.opens.length - 1];
  if (!last) return <p>Not opened yet</p>;
  return (
    <p>
      {last.proxied ? "Perhaps opened" : "Opened"} {stamp(last.at, now, tz)}
    </p>
  );
}

const DESIGNED = /<(?!\/?(?:p|br|div|span|blockquote)\b)[a-z]|\sstyle=|\sbgcolor=|\scolor=/i;
/** Only paragraphs and line breaks: the text part says the same, and can be set in the page's own type. */
const isPlain = (html: string): boolean => !DESIGNED.test(html) && !/data-akatsuki-(?:src|cid)=/.test(html);
