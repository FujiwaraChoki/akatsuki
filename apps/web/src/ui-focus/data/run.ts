// The run as the screens use it: who needs you, what is worth reading, what is set aside, and what you did about it.
import {
  buildRun,
  type Decision,
  handle,
  jumpTo,
  keepOrder,
  type Run,
  skip as skipTo,
  unhandle,
} from "@akatsuki/pilot";
import { useStore } from "@akatsuki/pilot/react";
import { createContext, useContext, useEffect, useMemo, useRef } from "react";
import type { ThreadId, ThreadRow } from "../../backend/types.ts";
import { useDayStart, useHomeState } from "../../home/useHome.ts";
import { type Mailbox, useMailbox } from "./mailbox.tsx";
import { briefs, type Deed, finishedBriefs, log, session } from "./stores.ts";

export type FocusRun = Run<ThreadRow>;
export type FocusDecision = Decision<ThreadRow>;

const UNREAD = { labelKey: "sys:inbox", unreadOnly: true } as const;
const isUnread = (t: ThreadRow) => t.unreadCount > 0 || t.labelKeys.includes("sys:unread");

/**
 * The unread inbox, every page of it. A conversation read during this session stays part of it: reading Noah's note
 * must not make it vanish from under the reader.
 */
function useMorning(mb: Mailbox): { rows: ThreadRow[]; complete: boolean } {
  const list = mb.backend.useThreadList(mb.accounts.length > 0 ? UNREAD : null);
  const { status, loadMore } = list;
  useEffect(() => {
    if (status === "more") loadMore(100);
  }, [status, loadMore]);
  const seen = useRef(new Map<string, ThreadRow>());
  for (const r of list.rows) seen.current.set(r._id, r);
  const here = useMemo(() => new Set<string>(list.rows.map((r) => r._id)), [list.rows]);
  const gone = [...seen.current.keys()].filter((id) => !here.has(id));
  const key = gone.join(",");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for `gone`
  const ids = useMemo(() => gone as ThreadId[], [key]);
  const fresh = mb.backend.useThreadRows(ids);
  const rows = useMemo(() => {
    const kept = (fresh ?? [])
      .filter((r) => r.labelKeys.includes("sys:inbox") && !isUnread(r))
      .map((r) => ({ ...r, unreadCount: 1 }));
    return [...list.rows, ...kept];
  }, [list.rows, fresh]);
  return { rows, complete: mb.accounts.length === 0 || status === "done" };
}

export interface RunView {
  run: FocusRun;
  /** False until the whole unread inbox is here: only then may the app say that you are done. */
  complete: boolean;
  loading: boolean;
  /** The conversations were dealt with: move on, and remember what was done. */
  done: (threadIds: readonly string[], deed: Deed) => void;
  undone: (threadIds: readonly string[]) => void;
  skip: (by: 1 | -1) => void;
  jump: (threadId: string) => void;
}

export function useRunView(): RunView {
  const mb = useMailbox();
  const { tz, myEmails } = mb;
  const dayStart = useDayStart(tz);
  const home = useHomeState({ dayStart, myEmails });
  const inbox = useMorning(mb);
  const now = useStore(session);
  const said = useStore(briefs);
  const run = useMemo(
    () =>
      buildRun<ThreadRow>({ items: home.items, inbox: inbox.rows }, finishedBriefs(said), now, {
        now: Date.now(),
        timeZone: tz,
        myEmails,
      }),
    [home.items, inbox.rows, said, now, tz, myEmails],
  );
  const loading = home.loading || (!inbox.complete && inbox.rows.length === 0);

  // Whoever is on screen stays there, and a brief that arrives late reorders nobody.
  const latest = useRef(run);
  latest.current = run;
  const shown = `${run.current?.threadId ?? ""}|${run.decisions.map((d) => d.threadId).join(",")}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `shown` stands for the run
  useEffect(() => {
    if (loading) return;
    session.set((s) => {
      const kept = keepOrder(s, latest.current);
      const current = latest.current.current?.threadId ?? null;
      return kept.current === current ? kept : { ...kept, current };
    });
  }, [shown, loading]);

  return useMemo(
    () => ({
      run,
      complete: inbox.complete && !home.loading,
      loading,
      done: (ids, deed) => {
        session.set((s) => handle(s, latest.current, ids));
        log.set((l) => [...l, { threadIds: ids, deed }]);
      },
      undone: (ids) => {
        session.set((s) => unhandle(s, ids));
        log.set((l) => l.filter((e) => !e.threadIds.some((id) => ids.includes(id))));
      },
      skip: (by) => session.set((s) => skipTo(s, latest.current, by)),
      jump: (id) => session.set((s) => jumpTo(s, latest.current, id)),
    }),
    [run, inbox.complete, home.loading, loading],
  );
}

const Ctx = createContext<RunView | null>(null);
export const RunProvider = Ctx.Provider;
export function useRun(): RunView {
  const v = useContext(Ctx);
  if (!v) throw new Error("useRun outside RunProvider");
  return v;
}
