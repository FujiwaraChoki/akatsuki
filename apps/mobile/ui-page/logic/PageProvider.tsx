// The mail behind the page, once for every screen: today's items, the unread inbox, everything else for the days
// below, and from them the run and the written page.
import { nlSearchToQuery } from "@akatsuki/ai";
import type { Id } from "@akatsuki/convex";
import { api } from "@akatsuki/convex";
import { SYS } from "@akatsuki/mail-model";
import { useStore } from "@akatsuki/pilot/react";
import { usePaginatedQuery, useQuery } from "convex/react";
import * as Network from "expo-network";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AppState } from "react-native";
import { useAiEnv } from "../../src/lib/ai";
import { convex, worker } from "../../src/lib/clients";
import { kvGet, kvSet } from "../../src/lib/db";
import { useHomeBrief } from "../../src/lib/homeBrief";
import { prefetchInbox } from "../../src/lib/prefetch";
import { useMail } from "../../src/state/mail";
import { dayStartOf, type HomeData, nextDayStart } from "../../src/vm/home";
import { searchNow } from "../../src/vm/search";
import type { ThreadRowLike } from "../../src/vm/threadList";
import { answeredElsewhere, type JournalEntry, sessionOf, type WrittenParagraph, writePage } from "./journal";
import { mergeOrder } from "./order";
import { type Addr, asideKind, buildRun, type PastDay, pageOrder, pastDays, type Run } from "./pilot";
import { journal, pageOrderStore, spoken, threadBriefs } from "./state";

export type Row = ThreadRowLike & { isBulk: boolean };

export interface PageState {
  now: number;
  /** Nothing has arrived yet. */
  loading: boolean;
  /** Connected mailboxes hold no mail at all. */
  empty: boolean;
  offline: boolean;
  run: Run<Row>;
  page: WrittenParagraph[];
  days: PastDay[];
  moreDays: boolean;
  loadDays(): void;
  /** `off`: the page is written without AI. */
  ai: "loading" | "reading" | "written" | "failed" | "off";
  aiProblem: string | null;
  egress: string | null;
  /** Fetches new mail and writes today again. */
  rewrite(): Promise<void>;
  /** Rows a command can act on, and whether that is all of the inbox. */
  rows: Row[];
  complete: boolean;
  rowOf(threadId: string): Row | undefined;
  /** Everyone who can be named, most written to first. */
  people: Addr[];
  search(query: string): Promise<Row[]>;
  /** Undefined while AI cannot run. */
  nlSearch?: (sentence: string) => Promise<{ query: string; explanation: string }>;
}

const Ctx = createContext<PageState | null>(null);
export function usePageState(): PageState {
  const v = useContext(Ctx);
  if (!v) throw new Error("usePageState outside PageProvider");
  return v;
}

const DAYS_PAGE = 60;
const INBOX_PAGE = 100;
const KNOWING_READ = 8;

/** Connected or not. A connection that is only not known to reach the internet counts as one. */
export function useOffline(): boolean {
  const net = Network.useNetworkState();
  return net.isConnected === false;
}

export function PageProvider({ children }: { children: ReactNode }) {
  const mail = useMail();
  const ai = useAiEnv();
  const offline = useOffline();
  const timeZone = mail.timeZone;
  const [now, setNow] = useState(() => Date.now());
  const dayStart = useMemo(() => dayStartOf(now, timeZone), [now, timeZone]);

  // The minute moves; midnight and coming back to the app start a new day at once.
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const minute = setInterval(tick, 60_000);
    const midnight = setTimeout(tick, Math.min(nextDayStart(now, timeZone) - now + 500, 2 ** 31 - 1));
    const sub = AppState.addEventListener("change", (s) => s === "active" && tick());
    return () => {
      clearInterval(minute);
      clearTimeout(midnight);
      sub.remove();
    };
  }, [now, timeZone]);

  const on = mail.entitled;
  const home = useQuery(api.mail.home, on ? { dayStart } : "skip") as HomeData | undefined;
  const inbox = usePaginatedQuery(api.mail.listThreads, on ? { view: { labelKey: SYS.inbox } } : "skip", {
    initialNumItems: INBOX_PAGE,
  });
  const all = usePaginatedQuery(api.mail.listThreads, on ? { view: { labelKey: "all" } } : "skip", {
    initialNumItems: DAYS_PAGE,
  });
  // The run says "nobody needs you" and a command says "all newsletters": both need the whole inbox.
  useEffect(() => {
    if (inbox.status === "CanLoadMore") inbox.loadMore(INBOX_PAGE);
  }, [inbox.status, inbox.loadMore]);

  const inboxRows = inbox.results as unknown as Row[];
  const allRows = all.results as unknown as Row[];

  // ───────────── the journal, kept for the day ─────────────
  const entries = useStore(journal);
  const day = useRef<number | null>(null);
  useEffect(() => {
    if (day.current === dayStart) return;
    const first = day.current === null;
    day.current = dayStart;
    if (!first) {
      journal.set([]);
      pageOrderStore.set([]);
    }
    const key = `page:journal:${dayStart}`;
    void kvGet<JournalEntry[]>(key).then((saved) => {
      if (saved && day.current === dayStart && journal.get().length === 0)
        journal.set(saved.map((e) => ({ ...e, state: "done" })));
    });
    if (first)
      void kvGet<string[]>("page:lines").then((l) => l && spoken.get().length === 0 && spoken.set(l));
  }, [dayStart]);
  useEffect(() => {
    // A message that is still leaving is not kept as sent.
    const done = entries.filter((e) => e.state === "done");
    if (done.length > 0) void kvSet(`page:journal:${dayStart}`, done).catch(() => {});
  }, [entries, dayStart]);

  // ───────────── the page ─────────────
  // The brief is asked about who needs an answer and, in the same request, about the people who only wrote: a sentence
  // of Akatsuki's says more than their first line does.
  const first = inbox.status !== "LoadingFirstPage";
  const briefed = useMemo(() => {
    if (!home || !first) return undefined;
    const have = new Set(home.items.map((i) => i.thread._id as string));
    const wrote = inboxRows
      .filter((r) => !have.has(r._id) && r.unreadCount > 0 && asideKind(r) === null)
      .slice(0, KNOWING_READ);
    return [...home.items, ...wrote.map((thread) => ({ thread, section: "important", reason: "important" }))];
  }, [home, first, inboxRows]) as HomeData["items"] | undefined;
  const brief = useHomeBrief(briefed, { dayStart, selfEmails: mail.selfEmails, timeZone });
  const briefs = useStore(threadBriefs);
  const order = useStore(pageOrderStore);
  const items = home?.items as { thread: Row; section: never; reason: never }[] | undefined;
  const run = useMemo(
    () =>
      buildRun<Row>({ items: items ?? [], inbox: inboxRows }, briefs, sessionOf(entries, order), {
        now,
        timeZone,
        myEmails: mail.selfEmails,
      }),
    [items, inboxRows, briefs, entries, order, now, timeZone, mail.selfEmails],
  );
  const written = brief.state === "off" ? null : (brief.brief ?? null);
  const page = useMemo(
    () =>
      writePage<Row>({
        run,
        brief: written,
        threadBriefs: briefs,
        entries: [
          ...answeredElsewhere(allRows, entries, { dayStart, myEmails: mail.selfEmails }),
          ...entries,
        ],
        order,
        now,
        timeZone,
      }),
    [run, written, briefs, allRows, entries, dayStart, mail.selfEmails, order, now, timeZone],
  );
  useEffect(() => {
    const next = pageOrder(page as never);
    // What left the page keeps its place in the order, for its undo.
    const kept = [...order.filter((id) => !next.includes(id))];
    const merged = mergeOrder(order, next, kept);
    if (merged.join() !== order.join()) pageOrderStore.set(merged);
  }, [page, order]);

  const days = useMemo(
    () => pastDays(allRows, { now, timeZone, myEmails: mail.selfEmails }),
    [allRows, now, timeZone, mail.selfEmails],
  );

  // ───────────── what commands need ─────────────
  const rows = useMemo(() => {
    const seen = new Set<string>();
    return [...(items ?? []).map((i) => i.thread), ...inboxRows].filter(
      (r) => !seen.has(r._id) && !!seen.add(r._id),
    );
  }, [items, inboxRows]);
  const byId = useMemo(() => new Map([...allRows, ...rows].map((r) => [r._id, r])), [allRows, rows]);
  const people = useMemo(() => {
    const count = new Map<string, { who: Addr; n: number }>();
    for (const r of byId.values()) {
      const mine = !!r.lastFrom && mail.selfEmails.has(r.lastFrom.email.toLowerCase());
      for (const p of [...(r.lastFrom ? [r.lastFrom] : []), ...r.participants]) {
        const key = p.email.toLowerCase();
        if (mail.selfEmails.has(key)) continue;
        const cur = count.get(key) ?? { who: p, n: 0 };
        count.set(key, { who: cur.who.name ? cur.who : p, n: cur.n + (r.isBulk ? 0 : mine ? 3 : 1) });
      }
    }
    return [...count.values()].sort((a, b) => b.n - a.n).map((x) => x.who);
  }, [byId, mail.selfEmails]);

  const search = useCallback(async (q: string): Promise<Row[]> => {
    if (!convex || !q.trim()) return [];
    const r = await convex.query(api.search.threads, {
      q,
      nowAt: searchNow(Date.now()),
      paginationOpts: { numItems: 50, cursor: null },
    });
    return r.page as unknown as Row[];
  }, []);

  const splits = useQuery(api.splits.list, on ? {} : "skip");
  const canSearch = ai.quickStatus("nl_search") === "ready";
  const context = ai.context;
  const nlSearch = useMemo(
    () =>
      canSearch
        ? async (query: string) =>
            nlSearchToQuery(
              {
                query,
                timezone: timeZone,
                labels: [
                  ...new Set(mail.labels.filter((l) => l.labelKey.startsWith("l:")).map((l) => l.name)),
                ],
                splits: (splits ?? []).map((s) => s.name),
              },
              await context(),
            )
        : undefined,
    [canSearch, timeZone, mail.labels, splits, context],
  );

  const accounts = mail.accounts;
  const again = brief.rewrite;
  const rewrite = useCallback(async () => {
    if (worker)
      await Promise.allSettled(accounts.map((a) => worker!.syncAccount(a._id as Id<"mailAccounts">)));
    again();
  }, [accounts, again]);

  // Letters of the people on the page are on the phone before they are opened (Wi-Fi only).
  const persist = mail.prefs?.cacheBodiesOnDevice ?? true;
  const wanted = run.decisions.map((d) => d.threadId).join(",");
  useEffect(() => {
    if (convex && wanted) void prefetchInbox(convex, wanted.split(","), persist);
  }, [wanted, persist]);

  const loading = !on || home === undefined || inbox.status === "LoadingFirstPage";
  const quick = ai.quickStatus("brief");
  const value: PageState = {
    now,
    loading,
    empty: !loading && all.status === "Exhausted" && allRows.length === 0,
    offline,
    run,
    page,
    days,
    moreDays: all.status === "CanLoadMore" || all.status === "LoadingMore",
    loadDays: () => all.status === "CanLoadMore" && all.loadMore(DAYS_PAGE),
    ai:
      quick === "loading"
        ? "loading"
        : quick !== "ready" || (home !== undefined && home.items.length === 0)
          ? "off"
          : brief.state === "error"
            ? "failed"
            : brief.state === "ready"
              ? "written"
              : "reading",
    aiProblem: brief.state === "error" ? brief.message : null,
    egress: written ? brief.egress : null,
    rewrite,
    rows,
    complete: inbox.status === "Exhausted",
    rowOf: (id) => byId.get(id),
    people,
    search,
    nlSearch,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
