// Conversations in two quiet lines each, under the day they came in. The face stands in the margin and is also what
// you press to pick a conversation; picked ones are dealt with together in the bar at the bottom.
import { capitalize, cleanSubject, countOf, nameOf, personOf } from "@akatsuki/pilot";
import {
  type KeyboardEvent,
  type MouseEvent,
  memo,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { navigate } from "../../app/router.tsx";
import type { ListResult, ThreadRow } from "../../backend/types.ts";
import { sendersLabel } from "../../lib/format.ts";
import { useMailbox } from "../data/mailbox.tsx";
import { Avatar } from "../kit/Avatar.tsx";
import { IconAction, TextAction } from "../kit/controls.tsx";
import { Icon } from "../kit/Icon.tsx";
import { useKeys } from "../kit/keys.tsx";
import { type Anchor, Menu } from "../kit/Layer.tsx";
import { leave } from "../stage/motion.ts";
import { dayTitle, groupBy, lineWhen } from "./days.ts";
import { useMany } from "./useMany.tsx";

export interface RowsProps {
  list: Pick<ListResult, "rows" | "status" | "loadMore">;
  /** Where a conversation opens. */
  href: (row: ThreadRow) => string;
  /** Instead of the day it came in: when it comes back, and no headings. */
  when?: (row: ThreadRow) => string;
  label: string;
}

/** Rows remembered per place, so coming back finds the same line under the keyboard and the same scroll. */
const left = new Map<string, { id: string; top: number }>();

export function Rows({ list, href, when, label }: RowsProps) {
  const mb = useMailbox();
  const { rows, status, loadMore } = list;
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [at, setAt] = useState<string | null>(null);
  const from = useRef<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const now = Date.now();
  const chosen = useMemo(() => rows.filter((r) => picked.has(r._id)), [rows, picked]);
  const under = rows.find((r) => r._id === at);
  const on = chosen.length > 0 ? chosen : under ? [under] : [];

  const focusAt = useCallback((i: number) => {
    const all = [...(root.current?.querySelectorAll<HTMLElement>(".fo-mail__open") ?? [])];
    const el = all[Math.max(0, Math.min(i, all.length - 1))];
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: "nearest" });
  }, []);
  const index = () => rows.findIndex((r) => r._id === at);
  const clear = () => setPicked(new Set());

  const many = useMany(
    on,
    (): Anchor =>
      chosen.length > 0
        ? bar.current
        : (root.current?.querySelector(`[data-id="${CSS.escape(at ?? "")}"]`) ?? null),
    clear,
  );

  // When the line under the keyboard goes away, the one that took its place is next.
  const place = useRef(-1);
  const held = useRef(false);
  useLayoutEffect(() => {
    const i = rows.findIndex((r) => r._id === at);
    if (i >= 0) place.current = i;
    else if (at !== null && held.current && rows.length > 0) focusAt(place.current);
  }, [rows, at, focusAt]);

  // Back from a conversation: the same scroll, and the keyboard on the line it was opened from.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, when the first rows are here
  useLayoutEffect(() => {
    const was = left.get(label);
    if (!was || rows.length === 0) return;
    left.delete(label);
    window.scrollTo(0, was.top);
    const i = rows.findIndex((r) => r._id === was.id);
    if (i >= 0) focusAt(i);
  }, [rows.length > 0]);

  // Older mail comes while the end is still a screen away.
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (status !== "more" || !end.current || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && loadMore(50), {
      rootMargin: "800px",
    });
    io.observe(end.current);
    return () => io.disconnect();
  }, [status, loadMore]);

  const toggle = useCallback(
    (id: string, range: boolean) => {
      const ids = rows.map((r) => r._id as string);
      const start = from.current;
      setPicked((was) => {
        const next = new Set(was);
        if (range && start && ids.includes(start)) {
          const [a, b] = [ids.indexOf(start), ids.indexOf(id)].sort((x, y) => x - y) as [number, number];
          for (const x of ids.slice(a, b + 1)) next.add(x);
        } else if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
      from.current = id;
    },
    [rows],
  );
  const open = useCallback(
    (row: ThreadRow) => {
      left.set(label, { id: row._id, top: window.scrollY });
      leave("next");
      navigate(href(row));
    },
    [href, label],
  );
  const step = (by: 1 | -1, pick: boolean) => () => {
    const i = index();
    const next = rows[i < 0 ? 0 : i + by];
    if (!next) return;
    if (pick) {
      if (under && !picked.has(under._id)) toggle(under._id, false);
      setPicked((was) => new Set(was).add(next._id));
    }
    focusAt(rows.indexOf(next));
  };
  useKeys({
    ...many.keys,
    "nav.next": step(1, false),
    "nav.prev": step(-1, false),
    "nav.open": under && (() => open(under)),
    "select.toggle": under && (() => toggle(under._id, false)),
    "select.extendDown": step(1, true),
    "select.extendUp": step(-1, true),
    "select.all": rows.length > 0 && (() => setPicked(new Set(rows.map((r) => r._id)))),
    ...(picked.size > 0 && { "nav.back": clear }),
  });
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    step(e.key === "ArrowDown" ? 1 : -1, e.shiftKey)();
  };

  const groups = when
    ? [{ title: "", rows: [...rows] }]
    : groupBy(rows, (r) => dayTitle(r.lastMessageAt, now, mb.tz));
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the arrows move between the links inside
    <div
      ref={root}
      className="fo-list"
      data-picking={chosen.length > 0 || undefined}
      onKeyDown={onKeyDown}
      onFocus={(e) => {
        held.current = true;
        const id = (e.target as HTMLElement).closest<HTMLElement>("[data-id]")?.dataset.id;
        if (id) setAt(id);
      }}
      onBlur={(e) => {
        // A line that is removed blurs too, but then there is nowhere the focus went.
        if (e.relatedTarget) held.current = false;
      }}
    >
      {groups.map((g) => (
        <section key={g.title} aria-label={g.title || label}>
          {g.title && <h2 className="fo-list__day">{g.title}</h2>}
          <ul>
            {g.rows.map((r) => (
              <Row
                key={r._id}
                row={r}
                href={href(r)}
                when={when ? when(r) : lineWhen(r.lastMessageAt, now, mb.tz)}
                picked={picked.has(r._id)}
                onPick={toggle}
                onOpen={open}
                acts={
                  chosen.length === 0 && r.labelKeys.includes("sys:inbox") ? (
                    <>
                      <TextAction
                        small
                        tabIndex={-1}
                        onClick={(e) => many.ask("later", e.currentTarget, [r])}
                      >
                        Later
                      </TextAction>
                      <TextAction small tabIndex={-1} onClick={() => many.done([r])}>
                        Done
                      </TextAction>
                    </>
                  ) : null
                }
              />
            ))}
          </ul>
        </section>
      ))}
      <div ref={end} />
      {chosen.length > 0 && (
        <div ref={bar} className="fo-picked" role="toolbar" aria-label="What to do with these">
          <span className="fo-picked__count" role="status">
            {capitalize(countOf(chosen.length, "conversation", "conversations"))}
          </span>
          {many.archive ? (
            <TextAction ink shortcut="thread.archive" onClick={many.archive}>
              Done
            </TextAction>
          ) : (
            many.toInbox && (
              <TextAction ink shortcut="thread.moveToInbox" onClick={many.toInbox}>
                Move to the inbox
              </TextAction>
            )
          )}
          {many.keys["thread.snooze"] && (
            <TextAction ink shortcut="thread.snooze" onClick={() => many.ask("later", bar.current)}>
              Later
            </TextAction>
          )}
          <Menu
            label="More for these"
            align="end"
            entries={() => many.menu(() => bar.current)}
            trigger={(p) => <IconAction icon="more" label="More for these" {...p} />}
          />
          <IconAction icon="close" label="Let go of these" onClick={clear} />
        </div>
      )}
      {many.layers}
    </div>
  );
}

const Row = memo(
  RowLine,
  (a, b) =>
    a.row === b.row &&
    a.picked === b.picked &&
    a.when === b.when &&
    a.href === b.href &&
    !a.acts === !b.acts &&
    a.onPick === b.onPick,
);

function RowLine({
  row,
  href,
  when,
  picked,
  onPick,
  onOpen,
  acts,
}: {
  row: ThreadRow;
  href: string;
  when: string;
  picked: boolean;
  onPick: (id: string, range: boolean) => void;
  onOpen: (row: ThreadRow) => void;
  acts: ReactNode;
}) {
  const { myEmails } = useMailbox();
  const person = personOf(row, myEmails);
  const unread = row.labelKeys.includes("sys:unread");
  const draft = row.labelKeys.includes("sys:drafts") || row.draftCount > 0;
  const names = sendersLabel(row, myEmails).replace(/, me$/, "").replace(/^me$/, "You");
  const subject = cleanSubject(row.subject) || "No subject";
  return (
    <li className="fo-mail" data-unread={unread || undefined} data-picked={picked || undefined}>
      <button
        type="button"
        className="fo-mail__pick"
        aria-pressed={picked}
        aria-label={`Pick ${nameOf(person)}, ${subject}`}
        tabIndex={-1}
        onClick={(e) => onPick(row._id, e.shiftKey)}
      >
        <Avatar name={person?.name} email={person?.email ?? ""} />
        <span className="fo-mail__tick">
          <Icon name="check" width={16} height={16} />
        </span>
      </button>
      <a
        className="fo-mail__open"
        href={href}
        data-id={row._id}
        onClick={(e: MouseEvent) => {
          if (e.metaKey || e.ctrlKey || e.button !== 0) return;
          e.preventDefault();
          if (e.shiftKey) onPick(row._id, true);
          else onOpen(row);
        }}
      >
        <span className="fo-mail__who">
          {names}
          {unread && <span className="fo-sr">, unread</span>}
        </span>
        <span className="fo-mail__marks">
          {draft && <span>Draft</span>}
          {row.labelKeys.includes("sys:starred") && (
            <>
              <Icon name="star" width={14} height={14} />
              <span className="fo-sr">Starred</span>
            </>
          )}
          {row.hasAttachments && (
            <>
              <Icon name="clip" width={14} height={14} />
              <span className="fo-sr">With a file</span>
            </>
          )}
          <time className="fo-mail__when">{when}</time>
        </span>
        <span className="fo-mail__line">
          <span className="fo-mail__subject">{subject}</span>
          {row.snippet && <span className="fo-mail__snippet">{row.snippet}</span>}
        </span>
      </a>
      {acts && <span className="fo-mail__acts">{acts}</span>}
    </li>
  );
}
