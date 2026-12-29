// The run: loads what needs the person, orders it (@akatsuki/pilot `buildRun`) and prepares the answers of whoever
// comes next. One provider for the signed-in part, so the deck, the finish and the run list show the same thing.
import { api } from "@akatsuki/convex";
import { SYS } from "@akatsuki/mail-model";
import { buildRun, keepOrder, type Run } from "@akatsuki/pilot";
import { useStore } from "@akatsuki/pilot/react";
import { usePaginatedQuery, useQuery } from "convex/react";
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";
import { AppState } from "react-native";
import { useAiEnv } from "../../src/lib/ai";
import { useMail } from "../../src/state/mail";
import { dayStartOf, type HomeData, type HomeThread, nextDayStart } from "../../src/vm/home";
import { useConversation } from "./conversation";
import { briefs, letters, session } from "./stores";

export type FocusRun = Run<HomeThread>;

export interface RunState {
  /** Undefined until the first answer from the server. */
  run: FocusRun | undefined;
  /** Every unread page is loaded: only then may the app say that someone is finished. */
  complete: boolean;
  now: number;
}

const Ctx = createContext<RunState>({ run: undefined, complete: false, now: 0 });
export const useRun = (): RunState => useContext(Ctx);

let latest: FocusRun | undefined;
/** The run on screen, for actions that fire outside a render. */
export const currentRun = (): FocusRun | undefined => latest;

/** How many conversations are answered ahead of time; the rest follows when they move up. */
const AHEAD = 6;

function Prepare({ threadId }: { threadId: string }) {
  useConversation(threadId);
  return null;
}

export function RunProvider({ children }: { children: ReactNode }) {
  const mail = useMail();
  const ai = useAiEnv();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  // The day rolls over at local midnight, and a phone that slept through it notices when it wakes.
  useEffect(() => {
    const ms = Math.max(1000, nextDayStart(now, mail.timeZone) - now + 500);
    const id = setTimeout(() => setNow(Date.now()), Math.min(ms, 2 ** 31 - 1));
    return () => clearTimeout(id);
  }, [now, mail.timeZone]);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") setNow(Date.now());
      else void letters.flush();
    });
    return () => sub.remove();
  }, []);

  const dayStart = useMemo(() => dayStartOf(now, mail.timeZone), [now, mail.timeZone]);
  const home = useQuery(api.mail.home, mail.entitled ? { dayStart } : "skip") as HomeData | undefined;
  const view = useMemo(() => ({ labelKey: SYS.inbox, unreadOnly: true }), []);
  const inbox = usePaginatedQuery(api.mail.listThreads, mail.entitled ? { view } : "skip", {
    initialNumItems: 50,
  });
  const { status, loadMore } = inbox;
  useEffect(() => {
    if (status === "CanLoadMore") loadMore(100);
  }, [status, loadMore]);

  const known = useStore(briefs);
  const state = useStore(session);
  const run = useMemo(
    () =>
      home
        ? buildRun({ items: home.items, inbox: inbox.results as unknown as HomeThread[] }, known, state, {
            now,
            timeZone: mail.timeZone,
            myEmails: mail.selfEmails,
          })
        : undefined,
    [home, inbox.results, known, state, now, mail.timeZone, mail.selfEmails],
  );
  latest = run;

  // Whoever is shown first stays first and stays on screen. The people behind them may still change places while
  // their briefs arrive (a deadline moves someone up); the first step through the run fixes that order too.
  const first = run?.current?.threadId;
  useEffect(() => {
    if (!first) return;
    session.set((s) =>
      s.current === null ? { ...s, current: first, order: s.order.length > 0 ? s.order : [first] } : s,
    );
  }, [first]);

  // The two people in front are written for at once, everyone else a moment later.
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setSettled(true), 900);
    return () => clearTimeout(id);
  }, []);
  const ahead = useMemo(() => {
    if (!run) return [];
    const ids = run.decisions.map((d) => d.threadId);
    const at = Math.max(0, ids.indexOf(run.current?.threadId ?? ""));
    const line = [...ids.slice(at), ...ids.slice(0, at)];
    const reading = line.length < 2 ? run.fyi.map((f) => f.threadId) : [];
    return [...line, ...reading].slice(0, settled ? AHEAD : 2);
  }, [run, settled]);

  const value = useMemo<RunState>(
    () => ({ run, complete: home !== undefined && status === "Exhausted", now }),
    [run, home, status, now],
  );
  return (
    <Ctx.Provider value={value}>
      {ai.loaded ? ahead.map((id) => <Prepare key={id} threadId={id} />) : null}
      {children}
    </Ctx.Provider>
  );
}

/** Call before the first move: from now on nobody changes places. */
export function holdOrder(): void {
  if (latest) session.set((s) => keepOrder(s, latest!));
}
