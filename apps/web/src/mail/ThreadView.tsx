// The reading pane: an open thread (ARCHITECTURE §4.2 `mail.getThread`, §7.2 bodies, §14.3 rendering).
// Headers come live from Convex; bodies stream from the worker once per thread and are cached on the device.
// First Light (SPEC §3.1.5, D-137): the serif subject with its chips inline, then only the newest message (and
// any unread ones before it) in full. Earlier messages wait behind one quiet "N earlier messages" line; opened,
// they are one-line rows separated by hairlines. No crumb, no cards. Each message leads with its sender's avatar
// (the one colour in the reader): a two-line header (name and date, then recipients) when open, a one-line row when
// collapsed; the "earlier" line shows the faces it hides.
import { findVerificationCode, SYS } from "@akatsuki/mail-model";
import { AvatarStack, Badge, Heading, Spinner } from "@akatsuki/ui";
import { splitQuoted } from "@akatsuki/wire";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TriageChip } from "../ai/TriageChip.tsx";
import { extensions } from "../app/extensions.ts";
import { SenderAvatar } from "../avatars/index.ts";
import { useBackend, useBodies, useSyncOrigin } from "../backend/context.tsx";
import type { LabelView, MessageBody, MessageMeta, Prefs, ThreadDetail } from "../backend/types.ts";
import { ErrorState } from "../components/ErrorState.tsx";
import { IconPaperclip } from "../components/Icons.tsx";
import { displayName, fileSize, fullDate, messageWhen } from "../lib/format.ts";
import { useTheme } from "../lib/theme.ts";
import type { BodyLoader, BodyState } from "./bodyCache.ts";
import { prepareHtml, textParagraphs } from "./bodyHtml.ts";
import { CodeCard } from "./CodeCard.tsx";
import { MessageFrame } from "./MessageFrame.tsx";

const LOADING_STATE: BodyState = { status: "loading" };
const NOT_FOUND_ERROR = { code: "not_found" };
const NOT_FOUND_STATE: BodyState = { status: "error", error: NOT_FOUND_ERROR };

function sameBodyState(a: BodyState | undefined, b: BodyState): boolean {
  if (!a || a.status !== b.status) return false;
  if (a.status === "loading") return true;
  if (a.status === "ready" && b.status === "ready") return a.body === b.body;
  if (a.status === "error" && b.status === "error") return a.error === b.error;
  return false;
}

function buildBodyStates(
  loader: BodyLoader,
  threadId: ThreadDetail["thread"]["_id"] | null,
  ids: readonly ThreadDetail["messages"][number]["_id"][],
  prev: ReadonlyMap<string, BodyState>,
): { states: Map<string, BodyState>; changed: boolean } {
  const states = new Map<string, BodyState>();
  const failed = threadId ? loader.errorFor(threadId) : undefined;
  const isLoading = !threadId || loader.isLoading(threadId);
  const finished = threadId ? loader.finished(threadId) : false;
  let changed = states.size !== prev.size;
  for (const id of ids) {
    const old = prev.get(id);
    const body = loader.cache.peek(id);
    let next: BodyState;
    if (body) next = old?.status === "ready" && old.body === body ? old : { status: "ready", body };
    else if (isLoading) next = LOADING_STATE;
    else if (failed !== undefined)
      next = old?.status === "error" && old.error === failed ? old : { status: "error", error: failed };
    else if (finished) next = NOT_FOUND_STATE;
    else next = LOADING_STATE;
    states.set(id, next);
    if (!sameBodyState(old, next)) changed = true;
  }
  if (states.size !== prev.size) changed = true;
  return { states, changed };
}

/** Body states for the messages of a thread; starts (or joins) the thread's body stream. */
export function useThreadBodies(
  loader: BodyLoader,
  detail: ThreadDetail | null | undefined,
): { states: Map<string, BodyState>; retry: () => void } {
  const threadId = detail?.thread._id ?? null;
  const ids = useMemo(() => detail?.messages.map((m) => m._id) ?? [], [detail?.messages]);
  const key = ids.join(",");
  const [attempt, setAttempt] = useState(0);
  const [, setTick] = useState(0);
  const prevRef = useRef<Map<string, BodyState>>(new Map());
  const latestRef = useRef({ threadId, ids });
  latestRef.current = { threadId, ids };

  useEffect(() => {
    const off = loader.subscribe(() => {
      const { threadId: tid, ids: curIds } = latestRef.current;
      const { changed } = buildBodyStates(loader, tid, curIds, prevRef.current);
      if (changed) setTick((t) => t + 1);
    });
    return () => {
      off();
    };
  }, [loader]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for `ids`
  useEffect(() => {
    if (threadId && ids.length > 0) void loader.loadThread(threadId, ids, { force: attempt > 0 });
  }, [loader, threadId, key, attempt]);

  const { states, changed } = buildBodyStates(loader, threadId, ids, prevRef.current);
  if (changed) prevRef.current = states;
  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  return { states: prevRef.current, retry };
}

export interface ThreadViewProps {
  detail: ThreadDetail;
  labelsByKey: ReadonlyMap<string, LabelView>;
  timezone: string;
  prefs: Prefs;
  multiAccount: boolean;
  /** Bumped by the "Show remote images" command. */
  showImagesTick: number;
  /** Bumped by the "Expand all messages" command (shift+x). */
  expandAllTick: number;
}

export function ThreadView({
  detail,
  labelsByKey,
  timezone,
  prefs,
  multiAccount,
  showImagesTick,
  expandAllTick,
}: ThreadViewProps) {
  const loader = useBodies();
  const { states: bodies, retry } = useThreadBodies(loader, detail);
  const { thread, messages, account } = detail;
  const last = messages[messages.length - 1];
  const [expanded, setExpanded] = useState<Set<string>>(() => defaultExpanded(messages));
  const [showImages, setShowImages] = useState(false);
  const [showEarlier, setShowEarlier] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reset per thread only
  useEffect(() => {
    setExpanded(defaultExpanded(messages));
    setShowImages(false);
    setShowEarlier(false);
  }, [thread._id]);
  // A new message arriving while the thread is open expands it (collapsing the last one stays possible).
  const lastId = last?._id;
  useEffect(() => {
    if (lastId) setExpanded((s) => (s.has(lastId) ? s : new Set([...s, lastId])));
  }, [lastId]);
  useEffect(() => {
    if (showImagesTick > 0) setShowImages(true);
  }, [showImagesTick]);
  useEffect(() => {
    if (expandAllTick > 0) {
      setShowEarlier(true);
      setExpanded(new Set(messages.map((m) => m._id)));
    }
  }, [expandAllTick, messages]);

  const labels = thread.labelKeys
    .map((k) => labelsByKey.get(k))
    .filter(
      (l): l is LabelView => l !== undefined && !l.hidden && l.kind !== "system" && l.role === undefined,
    );
  const footers = extensions().filter((e) => e.threadFooter);
  const meta = [
    ...(thread.labelKeys.includes(SYS.starred) ? ["Starred"] : []),
    ...(thread.snoozedUntil ? [`Snoozed until ${fullDate(thread.snoozedUntil, timezone)}`] : []),
    ...(multiAccount ? [account.email] : []),
    ...(thread.pendingOpCount > 0 ? ["Saving…"] : []),
  ];
  // Read from the first unread message on, or just the newest; everything before it is "earlier".
  const firstUnread = messages.findIndex((m) => m.isUnread);
  const start = showEarlier ? 0 : firstUnread >= 0 ? firstUnread : Math.max(0, messages.length - 1);
  const earlier = messages.slice(0, start);
  const shown = messages.slice(start);

  const onToggleMessage = useCallback((id: string) => {
    setExpanded((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }, []);
  const onShowImages = useCallback(() => setShowImages(true), []);

  return (
    <article className="ak-thread" aria-labelledby={`subject-${thread._id}`}>
      <header className="ak-thread__header">
        <div className="ak-thread__title">
          <Heading level={1} variant="subject" id={`subject-${thread._id}`} className="ak-thread__subject">
            {thread.subject || "(no subject)"}
          </Heading>
          <span className="ak-thread__chips">
            <TriageChip triage={thread.triage} />
            {labels.map((l) => (
              <Badge key={l._id} tone="outline">
                {l.name}
              </Badge>
            ))}
          </span>
        </div>
        {meta.length > 0 && <p className="ak-thread__meta">{meta.join(" · ")}</p>}
      </header>
      {detail.truncated && (
        <p className="ak-thread__truncated">Older messages in this conversation are not shown.</p>
      )}
      {earlier.length > 0 && (
        <button type="button" className="ak-thread__earlier" onClick={() => setShowEarlier(true)}>
          <AvatarStack people={earlierPeople(earlier, account.email)} size="sm" />
          <span>{earlierText(earlier)}</span>
        </button>
      )}
      <ol className="ak-thread__messages">
        {shown.map((m) => (
          <li key={m._id}>
            <MessageView
              meta={m}
              accountEmail={account.email}
              subject={thread.subject}
              state={bodies.get(m._id) ?? LOADING_STATE}
              expanded={m === last || expanded.has(m._id)}
              collapsible={m !== last}
              onToggle={onToggleMessage}
              timezone={timezone}
              prefs={prefs}
              showImages={showImages}
              onShowImages={onShowImages}
              onRetry={retry}
            />
          </li>
        ))}
      </ol>
      {footers.map((e) => {
        const Footer = e.threadFooter!;
        return <Footer key={e.id} thread={detail} />;
      })}
    </article>
  );
}

/** "1 earlier message from Kwame Mensah", "3 earlier messages from Kwame Mensah and you". */
function earlierText(earlier: MessageMeta[]): string {
  const names = [...new Set(earlier.map((m) => (m.isOutbound ? "you" : displayName(m.from))))];
  const who =
    names.length <= 2 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `${earlier.length} earlier message${earlier.length === 1 ? "" : "s"} from ${who}`;
}

/** The distinct senders of the hidden messages, newest first ("you" as the account). */
function earlierPeople(earlier: MessageMeta[], accountEmail: string): { name?: string; email: string }[] {
  const seen = new Set<string>();
  const out: { name?: string; email: string }[] = [];
  for (const m of [...earlier].reverse()) {
    const p = m.isOutbound || !m.from ? { email: m.from?.email ?? accountEmail } : m.from;
    const key = p.email.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(p);
  }
  return out;
}

function defaultExpanded(messages: MessageMeta[]): Set<string> {
  const s = new Set(messages.filter((m) => m.isUnread).map((m) => m._id));
  const last = messages[messages.length - 1];
  if (last) s.add(last._id);
  return s;
}

interface MessageViewProps {
  meta: MessageMeta;
  /** Keys the avatar of the account's own messages when they carry no sender. */
  accountEmail: string;
  /** The thread's subject: verification emails often carry the code there. */
  subject: string;
  state: BodyState;
  expanded: boolean;
  /** The newest message is always open: its header is not a toggle. */
  collapsible: boolean;
  onToggle: (id: string) => void;
  timezone: string;
  prefs: Prefs;
  showImages: boolean;
  onShowImages: () => void;
  onRetry?: () => void;
}

const MessageView = memo(function MessageView({
  meta,
  accountEmail,
  subject,
  state,
  expanded,
  collapsible,
  onToggle,
  timezone,
  prefs,
  showImages,
  onShowImages,
  onRetry,
}: MessageViewProps) {
  const from = meta.from;
  const recipients = [...meta.to, ...meta.cc].map((a) => displayName(a)).join(", ");
  const head = (
    <>
      <SenderAvatar
        className="ak-message__avatar"
        name={from?.name}
        email={from?.email ?? accountEmail}
        size={expanded ? "xl" : "md"}
        decorative
      />
      {expanded ? (
        <span className="ak-message__who">
          <span className="ak-message__from" title={from?.email}>
            {displayName(from)}
          </span>
          <span className="ak-message__to">to {recipients || "undisclosed recipients"}</span>
        </span>
      ) : (
        <>
          <span className="ak-message__from">{displayName(from)}</span>
          <span className="ak-message__snippet">{meta.snippet}</span>
        </>
      )}
      <time
        className="ak-message__date"
        dateTime={new Date(meta.date).toISOString()}
        title={fullDate(meta.date, timezone)}
      >
        {messageWhen(meta.date, Date.now(), timezone)}
      </time>
    </>
  );
  return (
    <section
      className="ak-message"
      data-expanded={expanded || undefined}
      aria-label={`Message from ${displayName(from)}`}
    >
      {collapsible ? (
        <button
          type="button"
          className="ak-message__head"
          onClick={() => onToggle(meta._id)}
          aria-expanded={expanded}
        >
          {head}
        </button>
      ) : (
        <div className="ak-message__head">{head}</div>
      )}
      {expanded && (
        <div className="ak-message__body">
          <Body
            meta={meta}
            subject={subject}
            state={state}
            prefs={prefs}
            showImages={showImages}
            onShowImages={onShowImages}
            onRetry={onRetry}
          />
        </div>
      )}
    </section>
  );
});

function Body({
  meta,
  subject,
  state,
  prefs,
  showImages,
  onShowImages,
  onRetry,
}: {
  meta: MessageMeta;
  subject: string;
  state: BodyState;
  prefs: Prefs;
  showImages: boolean;
  onShowImages: () => void;
  onRetry?: () => void;
}) {
  if (state.status === "loading")
    return (
      <div className="ak-message__loading">
        <Spinner size="sm" label="Loading message" />
        <span className="ak-message__skeleton" />
        <span className="ak-message__skeleton ak-message__skeleton--short" />
      </div>
    );
  if (state.status === "error") return <ErrorState error={state.error} onRetry={onRetry} inline />;
  return (
    <ReadyBody
      meta={meta}
      subject={subject}
      body={state.body}
      prefs={prefs}
      showImages={showImages}
      onShowImages={onShowImages}
    />
  );
}

function ReadyBody({
  meta,
  subject,
  body,
  prefs,
  showImages,
  onShowImages,
}: {
  meta: MessageMeta;
  subject: string;
  body: MessageBody;
  prefs: Prefs;
  showImages: boolean;
  onShowImages: () => void;
}) {
  const backend = useBackend();
  const syncOrigin = useSyncOrigin();
  const sender = meta.from?.email ?? null;
  const senderPref = backend.useSenderPref(sender);
  const m = backend.useMutations();
  const [showQuoted, setShowQuoted] = useState(false);
  const [cidImages, setCidImages] = useState<Map<string, string>>(new Map());
  const allowImages = showImages || prefs.remoteImages === "proxy" || senderPref?.allowRemoteImages === true;

  const split = useMemo(
    () => (body.html ? splitQuoted(body.html, body.quoted.htmlStart) : null),
    [body.html, body.quoted.htmlStart],
  );
  const html = split ? (showQuoted ? `${split.visible}${split.quoted}` : split.visible) : null;
  // Only the new part of the message: a code quoted from an earlier email is stale.
  const code = useMemo(() => {
    const text = body.text ? splitQuoted(body.text, body.quoted.textStart).visible : null;
    return findVerificationCode({ subject, text, html: split?.visible ?? null });
  }, [subject, body.text, body.quoted.textStart, split]);
  const prepared = useMemo(
    () => (html !== null ? prepareHtml(html, { showImages: allowImages, syncOrigin, cidImages }) : null),
    [html, allowImages, syncOrigin, cidImages],
  );

  // Inline (cid) images: fetched with the bearer token, injected as data: URLs (§14.3).
  const missing = prepared?.missingCids.join(",") ?? "";
  useEffect(() => {
    if (!missing) return;
    let cancelled = false;
    const ctrl = new AbortController();
    (async () => {
      const found = new Map<string, string>();
      await Promise.all(
        missing.split(",").map(async (partId) => {
          try {
            const blob = await backend.worker.getPartBlob(body.messageId, partId, ctrl.signal);
            if (!/^image\/(png|gif|jpeg|webp)$/.test(blob.type)) return;
            found.set(partId, await blobToDataUrl(blob));
          } catch {
            /* leave the placeholder */
          }
        }),
      );
      if (!cancelled && found.size > 0) setCidImages((prev) => new Map([...prev, ...found]));
    })();
    return () => {
      cancelled = true;
      ctrl.abort();
    };
  }, [missing, body.messageId, backend.worker]);

  const blocked = prepared?.blockedImages ?? 0;
  const theme = useTheme();
  const plainLooking = prepared?.plainLooking ?? false;
  return (
    <>
      {code && <CodeCard code={code} />}
      {blocked > 0 && !allowImages && (
        // One quiet line, no tinted box (SPEC §3.1.5).
        <p className="ak-images-banner" role="note">
          <span>Images hidden</span>
          <span aria-hidden="true"> · </span>
          <button type="button" className="ak-textbutton" onClick={onShowImages}>
            Show images
          </button>
          {sender && (
            <>
              <span aria-hidden="true"> · </span>
              <button
                type="button"
                className="ak-textbutton"
                onClick={() => void m.setSenderPref({ sender, allowRemoteImages: true })}
              >
                Always show from this sender
              </button>
            </>
          )}
        </p>
      )}
      {prepared ? (
        <MessageFrame
          html={prepared.html}
          measureHtml={prepared.measureHtml}
          syncOrigin={syncOrigin}
          title={`Message from ${displayName(meta.from)}`}
          mode={theme.mode === "dark" && plainLooking ? "dark" : "light"}
          paper={theme.mode === "dark" && !plainLooking}
        />
      ) : (
        <div className="ak-textbody">
          {textParagraphs(body.text ?? "").map((p, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: paragraphs are positional
            <p key={i}>{p}</p>
          ))}
        </div>
      )}
      {split?.quoted && (
        <button
          type="button"
          className="ak-quoted-toggle"
          aria-expanded={showQuoted}
          onClick={() => setShowQuoted((s) => !s)}
        >
          {showQuoted ? "Hide quoted text" : "Show quoted text"}
        </button>
      )}
      {body.attachments.filter((a) => !a.inline).length > 0 && (
        <ul className="ak-attachments" aria-label="Attachments">
          {body.attachments
            .filter((a) => !a.inline)
            .map((a) => (
              <li key={a.partId}>
                <button
                  type="button"
                  className="ak-attachment"
                  onClick={async () => {
                    const url = await backend.worker.createLink(body.messageId, a.partId);
                    const link = document.createElement("a");
                    link.href = url;
                    link.download = a.filename;
                    link.rel = "noopener noreferrer";
                    link.click();
                  }}
                >
                  <IconPaperclip />
                  <span className="ak-attachment__name">{a.filename}</span>
                  <span className="ak-attachment__size">{fileSize(a.size)}</span>
                </button>
              </li>
            ))}
        </ul>
      )}
    </>
  );
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}
