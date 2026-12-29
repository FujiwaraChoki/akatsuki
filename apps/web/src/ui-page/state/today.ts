// Today and the days before it, as the page shows them: live mail, Akatsuki's sentences, and what was done.
import { SYS } from "@akatsuki/mail-model";
import {
  buildPage,
  buildRun,
  type PageParagraph,
  type PastDay,
  pastDays,
  type Run,
  type RunSession,
} from "@akatsuki/pilot";
import { useStore } from "@akatsuki/pilot/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useBackend } from "../../backend/context.tsx";
import type { ThreadRow } from "../../backend/types.ts";
import { useBrief } from "../../home/useBrief.ts";
import { useDayStart, useHomeState } from "../../home/useHome.ts";
import {
  type DayEvent,
  day,
  keepOrderOf,
  loadDay,
  placeOf,
  saveDay,
  type TodayParagraph,
  weave,
} from "./day.ts";
import { standing, useMail } from "./mail.tsx";
import { finished, settled } from "./prepare.tsx";

/** How many conversations are read ahead: everyone who needs an answer, then what people wrote. */
const AHEAD_MAX = 14;
/** The page waits this long for Akatsuki's sentences before it goes on in its own words. */
const PATIENCE_MS = 9000;

export interface Today {
  status: "loading" | "ready";
  paragraphs: TodayParagraph[];
  days: PastDay[];
  run: Run<ThreadRow>;
  rows: ReadonlyMap<string, ThreadRow>;
  /** Everything loaded, for the command line. */
  inbox: readonly ThreadRow[];
  inboxComplete: boolean;
  /** Threads to read ahead. */
  ahead: string[];
  /** The page is being written: sentences appear one after the other. */
  writing: boolean;
  /** Sentence ids that may be shown while it is written; null shows all. */
  shown: ReadonlySet<string> | null;
  /** Akatsuki says who needs the person. Without it the page only knows who wrote. */
  judged: boolean;
  /** Akatsuki could not write the page: it stands in plain sentences. */
  failed: boolean;
  noMail: boolean;
  moreDays: boolean;
  loadMoreDays: () => void;
}

const closes = (e: DayEvent) =>
  !["read", "unread", "starred", "unstarred", "labelled", "reminded"].includes(e.event.kind);

export function useToday(): Today {
  const { me, tz, now, myEmails, ai } = useMail();
  const backend = useBackend();
  const dayStart = useDayStart(tz);
  const events = useStore(day);

  // The day's record belongs to this person and this date.
  const loaded = useRef("");
  const dayKey = `${me.userId}:${dayStart}`;
  if (loaded.current !== dayKey) {
    loaded.current = dayKey;
    loadDay(me.userId, dayStart);
  }
  useEffect(() => saveDay(me.userId, dayStart, events), [me.userId, dayStart, events]);

  const home = useHomeState({ dayStart, myEmails });
  const unread = backend.useThreadList(UNREAD);
  const inbox = backend.useThreadList(INBOX);
  const all = backend.useThreadList(ALL);

  // Who needs the person is only true once every unread conversation was looked at.
  useEffect(() => {
    if (unread.status === "more" && unread.rows.length < 400) unread.loadMore(100);
  }, [unread]);
  const oldest = inbox.rows[inbox.rows.length - 1]?.lastMessageAt ?? 0;
  useEffect(() => {
    if (inbox.status === "more" && oldest >= dayStart) inbox.loadMore(100);
  }, [inbox, oldest, dayStart]);

  const rows = useMemo(() => {
    const map = new Map<string, ThreadRow>();
    for (const r of all.rows) map.set(r._id, r);
    for (const r of inbox.rows) map.set(r._id, r);
    for (const r of unread.rows) map.set(r._id, r);
    for (const i of home.items) map.set(i.thread._id, i.thread);
    return map;
  }, [all.rows, inbox.rows, unread.rows, home.items]);

  // What was on the page stays on it when it is read; only dealing with it takes it off.
  const seen = useRef<{ key: string; ids: Set<string> }>({ key: dayKey, ids: new Set() });
  if (seen.current.key !== dayKey) seen.current = { key: dayKey, ids: new Set() };
  const mail = useMemo(() => {
    const out = new Map<string, ThreadRow>();
    const mine = (r: ThreadRow) => !!r.lastFrom && myEmails.has(r.lastFrom.email.toLowerCase());
    for (const r of unread.rows) {
      seen.current.ids.add(r._id);
      out.set(r._id, r);
    }
    for (const r of rows.values())
      if (
        !out.has(r._id) &&
        r.labelKeys.includes(SYS.inbox) &&
        !mine(r) &&
        (r.lastMessageAt >= dayStart || seen.current.ids.has(r._id))
      )
        // `buildRun` sorts unread mail; a letter that was read this morning still belongs to this morning.
        out.set(r._id, { ...r, unreadCount: Math.max(1, r.unreadCount) });
    return [...out.values()];
  }, [unread.rows, rows, myEmails, dayStart]);

  const closing = useMemo(() => events.filter(closes), [events]);
  const briefs = useStore(finished);
  const aiStatus = ai.status("brief");
  const judged = aiStatus === "ready" || aiStatus === "loading";
  // The order holds for the day, and starts anew when Akatsuki is turned on or off.
  const orderKey = `${dayKey}:${judged}`;
  const order = useRef<{ key: string; ids: readonly string[] }>({ key: orderKey, ids: [] });
  if (order.current.key !== orderKey) order.current = { key: orderKey, ids: [] };

  const run = useMemo(() => {
    const session: RunSession = {
      current: null,
      order: order.current.ids,
      handled: closing.flatMap((e) =>
        e.event.threadIds.map((threadId) => ({
          threadId,
          lastMessageAt: e.seen[threadId] ?? 0,
          place:
            e.place === "needs"
              ? ("run" as const)
              : e.place === "aside"
                ? ("aside" as const)
                : ("fyi" as const),
        })),
      ),
    };
    return buildRun<ThreadRow>({ items: home.items, inbox: mail }, briefs, session, {
      now,
      timeZone: tz,
      myEmails,
    });
  }, [home.items, mail, briefs, closing, now, tz, myEmails]);
  useEffect(() => {
    standing.current = (ids) => placeOf(run, ids);
  }, [run]);

  const loading = home.loading || (unread.status === "loading" && unread.rows.length === 0);

  // ───────────── Akatsuki's sentences ─────────────

  const items = useMemo(
    () =>
      loading
        ? []
        : run.decisions
            .map((d) => home.items.find((i) => i.thread._id === d.threadId))
            .filter((i) => i !== undefined),
    [loading, run.decisions, home.items],
  );
  const brief = useBrief(ai, items, me.name ?? "", tz);
  const ahead = useMemo(
    () =>
      ai.status("thread_brief") === "ready"
        ? [...run.decisions.map((d) => d.threadId), ...run.fyi.map((f) => f.threadId)].slice(0, AHEAD_MAX)
        : [],
    [ai, run],
  );

  const paragraphs = useMemo<TodayParagraph[]>(() => {
    if (loading) return [];
    const page: PageParagraph[] = buildPage({
      // Nobody has said what comes first: then the mail stands in the order it came.
      run: judged
        ? run
        : {
            ...run,
            decisions: [...run.decisions].sort((a, b) => a.thread.lastMessageAt - b.thread.lastMessageAt),
          },
      brief: brief.status === "done" || brief.status === "running" ? brief.brief : null,
      threadBriefs: briefs,
      order: order.current.ids,
      judged,
      terse: !judged,
      now,
      timeZone: tz,
    });
    return weave(page, closing, order.current.ids, { now, timeZone: tz });
  }, [loading, run, brief.status, brief.brief, briefs, closing, now, tz, judged]);
  useEffect(() => {
    order.current.ids = keepOrderOf(paragraphs, order.current.ids);
  }, [paragraphs]);

  // The page is written once, from the top. A sentence shows when its words are final, so nothing jumps.
  const done = useStore(settled);
  const [patience, setPatience] = useState(true);
  const [written, setWritten] = useState(false);
  useEffect(() => {
    if (loading) return;
    const t = setTimeout(() => setPatience(false), PATIENCE_MS);
    return () => clearTimeout(t);
  }, [loading]);
  const shown = useMemo<ReadonlySet<string> | null>(() => {
    if (written || !patience || (aiStatus !== "ready" && aiStatus !== "loading")) return null;
    const briefOver = brief.status === "done" || brief.status === "error" || (items.length === 0 && !loading);
    const what = Object.keys(brief.brief.what);
    // While it streams, the last line is still being written.
    const whole = new Set(briefOver ? items.map((i) => i.thread._id as string) : what.slice(0, -1));
    const ids = new Set<string>();
    for (const p of paragraphs)
      for (const s of p.sentences) {
        const id = s.threadIds[0];
        const ready =
          s.role !== "person" ||
          (id !== undefined &&
            (whole.has(id) ||
              (done.has(id) && !items.some((i) => i.thread._id === id)) ||
              !ahead.includes(id)));
        if (!ready) return ids;
        ids.add(s.id);
      }
    return null;
  }, [written, patience, aiStatus, brief, items, loading, paragraphs, done, ahead]);
  useEffect(() => {
    if (!loading && shown === null && aiStatus !== "loading") setWritten(true);
  }, [loading, shown, aiStatus]);

  // ───────────── the days before ─────────────

  const days = useMemo(() => {
    if (all.status === "loading") return [];
    const today = new Set([
      ...paragraphs.flatMap((p) => p.sentences.flatMap((s) => s.threadIds)),
      ...run.handled,
    ]);
    const list = pastDays(
      all.rows.filter((r) => !today.has(r._id)),
      { now, timeZone: tz, myEmails },
    );
    // The oldest day is only complete when everything is loaded.
    return all.status === "done" ? list : list.slice(0, -1);
  }, [all.rows, all.status, paragraphs, run.handled, now, tz, myEmails]);

  return {
    status: loading ? "loading" : "ready",
    paragraphs,
    days,
    run,
    rows,
    inbox: inbox.rows,
    inboxComplete: inbox.status === "done",
    ahead,
    writing: !written && shown !== null,
    shown,
    judged,
    failed: brief.status === "error",
    noMail: all.status === "done" && all.rows.length === 0,
    moreDays: all.status === "more" || all.status === "loading_more",
    loadMoreDays: () => {
      if (all.status === "more") all.loadMore(100);
    },
  };
}

const UNREAD = { labelKey: SYS.inbox, unreadOnly: true };
const INBOX = { labelKey: SYS.inbox };
const ALL = { labelKey: "all" };
