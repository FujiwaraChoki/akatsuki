// Home (D-140, "Briefing"): a greeting, the AI brief (or a count sentence without AI), then the conversations
// that need the user in three sections. MailApp owns the cursor, the keys and the actions; Home renders the
// list in place of the thread list and hosts the inline reply (the real composer, moved into the item's slot).
import { homeWhy, SYS } from "@akatsuki/mail-model";
import { Kbd } from "@akatsuki/ui";
import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import type { UseAi } from "../ai/useAi.ts";
import { SenderAvatar } from "../avatars/index.ts";
import type { MeView } from "../backend/types.ts";
import { composer, useComposer } from "../compose/store.ts";
import { countSentence, greeting, type HomeItemView, homeDate, restLine, SECTION_TITLE } from "./model.ts";
import { useBrief } from "./useBrief.ts";
import type { HandledBatch } from "./useHome.ts";

export interface HomeViewProps {
  me: MeView;
  ai: UseAi;
  items: HomeItemView[];
  rest: Record<string, number>;
  loading: boolean;
  handled: HandledBatch[];
  cursorId: string | null;
  now: number;
  listRef: RefObject<HTMLDivElement | null>;
  onCursor: (id: string) => void;
  onActivate: (id: string) => void;
  onReply: (id: string) => void;
  onDone: (id: string) => void;
  onTomorrow: (id: string) => void;
  onUndo: () => void;
  onShowRest: () => void;
}

const senderName = (i: HomeItemView) =>
  i.thread.lastFrom?.name?.trim() ||
  i.thread.lastFrom?.email ||
  i.thread.participants[0]?.email ||
  "(no sender)";

export function HomeView(props: HomeViewProps) {
  const { me, ai, items, rest, loading, handled, cursorId, now, listRef } = props;
  const tz = me.profile.timezone;
  const userName = me.name ?? me.email;
  const brief = useBrief(ai, items, userName, tz);
  const { inline, draft } = useComposer();
  const provenance = brief.available ? ai.provenance("brief") : null;
  const restText = restLine(rest);
  const handledCount = handled.reduce((n, b) => n + b.ids.length, 0);
  const lastHandled = handled[handled.length - 1];
  const present = new Set(items.map((i) => i.thread._id as string));

  // Keep the cursor row in view (j/k, and names in the brief).
  useEffect(() => {
    if (!cursorId) return;
    document.getElementById(`ak-home-${cursorId}`)?.scrollIntoView({ block: "nearest" });
  }, [cursorId]);

  return (
    <section
      ref={listRef}
      className="ak-home"
      // Holds the keyboard like the thread list (j/k, Enter, r, e, h, z are the shell's keys).
      tabIndex={-1}
      aria-label="Home conversations"
    >
      <div className="ak-home__inner">
        <header className="ak-home__head">
          <h1 className="ak-home__greeting">
            {greeting(now, tz, me.name)}
            <span className="ak-home__dot" aria-hidden="true" />
          </h1>
          <p className="ak-home__date">{homeDate(now, tz)}</p>
        </header>

        <section
          className="ak-home__brief"
          aria-label="Brief"
          aria-busy={brief.status === "running" || undefined}
        >
          {brief.available && brief.brief.segments.length > 0 ? (
            <p className="ak-home__brief-text">
              {brief.brief.segments.map((s, i) =>
                s.threadId && present.has(s.threadId) ? (
                  <button
                    // biome-ignore lint/suspicious/noArrayIndexKey: segments are positional
                    key={i}
                    type="button"
                    className="ak-home__name-link"
                    onClick={() => props.onCursor(s.threadId!)}
                  >
                    {s.text}
                  </button>
                ) : (
                  // biome-ignore lint/suspicious/noArrayIndexKey: segments are positional
                  <span key={i}>{s.text}</span>
                ),
              )}
            </p>
          ) : (
            <p className="ak-home__brief-text">
              {loading
                ? " "
                : brief.available && brief.status === "running"
                  ? "Reading your mail…"
                  : countSentence(items)}
            </p>
          )}
          {provenance && brief.status !== "error" && (
            <p className="ak-home__provenance">Brief by AI · {provenance}</p>
          )}
          {brief.status === "error" && <p className="ak-home__provenance">The brief could not be written.</p>}
          {brief.hint && <p className="ak-home__provenance">{brief.hint}</p>}
        </section>

        {(["reply", "important", "today"] as const).map((section) => {
          const rows = items.filter((i) => i.section === section);
          if (rows.length === 0) return null;
          return (
            <section key={section} className="ak-home__section" aria-label={SECTION_TITLE[section]}>
              <h2 className="ak-home__section-title">
                {SECTION_TITLE[section]}
                <span className="ak-home__section-count">{rows.length}</span>
              </h2>
              <ul className="ak-home__list">
                {rows.map((i) => {
                  const id = i.thread._id as string;
                  const cursor = id === cursorId;
                  const unread = i.thread.labelKeys.includes(SYS.unread);
                  const name = senderName(i);
                  const at =
                    i.reason === "returned"
                      ? (i.thread.returnedAt ?? i.thread.lastMessageAt)
                      : i.thread.lastMessageAt;
                  const what = brief.available ? brief.brief.what[id] : undefined;
                  const showInline = inline === id && draft?.threadId === id;
                  return (
                    // Pointer duplicates of the keys: click selects, a second click or double click opens.
                    // biome-ignore lint/a11y/useKeyWithClickEvents: j/k and Enter are the keyboard path
                    <li
                      key={id}
                      id={`ak-home-${id}`}
                      aria-current={cursor || undefined}
                      className="ak-home__item"
                      data-cursor={cursor || undefined}
                      data-unread={unread || undefined}
                      onClick={(e) => {
                        if ((e.target as HTMLElement).closest("button, a, .ak-compose")) return;
                        if (cursor) props.onActivate(id);
                        else props.onCursor(id);
                      }}
                    >
                      <span className="ak-home__avatar">
                        <SenderAvatar
                          name={i.thread.lastFrom?.name}
                          email={i.thread.lastFrom?.email ?? name}
                          size="md"
                        />
                        {unread && (
                          <span className="ak-home__unread">
                            <span className="ak-visually-hidden">Unread</span>
                          </span>
                        )}
                      </span>
                      <div className="ak-home__body">
                        <div className="ak-home__meta">
                          <span className="ak-home__name">{name}</span>
                          <span className="ak-home__why">{homeWhy(i.reason, at, now)}</span>
                          {cursor && !showInline && (
                            <span className="ak-home__hints">
                              <button
                                type="button"
                                className="ak-home__hint"
                                onClick={() => props.onReply(id)}
                              >
                                <Kbd shortcut="thread.reply" /> Write
                              </button>
                              <button
                                type="button"
                                className="ak-home__hint"
                                onClick={() => props.onDone(id)}
                              >
                                <Kbd shortcut="thread.archive" /> Done
                              </button>
                              <button
                                type="button"
                                className="ak-home__hint"
                                onClick={() => props.onTomorrow(id)}
                              >
                                <Kbd shortcut="thread.snooze" /> Tomorrow
                              </button>
                            </span>
                          )}
                        </div>
                        <p className="ak-home__what" data-ai={what ? "" : undefined}>
                          {what ?? (i.thread.snippet || "(no preview)")}
                        </p>
                        <p className="ak-home__subject">{i.thread.subject || "(no subject)"}</p>
                        {showInline && <InlineSlot />}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}

        {!loading && items.length === 0 && handledCount === 0 && (
          <p className="ak-home__empty">You are all caught up.</p>
        )}

        {handledCount > 0 && lastHandled && (
          <p className="ak-home__handled" aria-live="polite">
            <span>Handled {handledCount}</span>
            <span className="ak-home__handled-last">
              {lastHandled.verb} {lastHandled.names.slice(0, 3).join(", ")}
              {lastHandled.names.length > 3 ? ` and ${lastHandled.names.length - 3} more` : ""}
            </span>
            <button type="button" className="ak-textbutton" onClick={props.onUndo}>
              Undo <Kbd shortcut="undo" />
            </button>
          </p>
        )}

        <footer className="ak-home__foot">
          {restText && (
            <button type="button" className="ak-home__rest" onClick={props.onShowRest}>
              Also today · {restText}
            </button>
          )}
          <p className="ak-home__keys">
            <span>
              <Kbd shortcut="nav.next" /> <Kbd shortcut="nav.prev" /> Move
            </span>
            <span>
              <Kbd shortcut="nav.open" /> Open
            </span>
            <span>
              <Kbd shortcut="thread.reply" /> Write
            </span>
            <span>
              <Kbd shortcut="thread.archive" /> Done
            </span>
            <span>
              <Kbd shortcut="thread.snooze" /> Tomorrow
            </span>
            <span>
              <Kbd shortcut="undo" /> Undo
            </span>
          </p>
        </footer>
      </div>
    </section>
  );
}

/** Where the inline composer goes: the overlay moves its host element in here (compose/extension.tsx). */
function InlineSlot() {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    composer.setSlot(el);
    return () => {
      if (composer.get().slot === el) composer.setSlot(null);
    };
  }, []);
  return <div ref={ref} className="ak-home__slot" />;
}
