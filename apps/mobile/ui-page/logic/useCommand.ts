// The command line's brain: one line becomes an intent, the intent a plan, and the plan either happens at once
// (reading, finding, one conversation that was named) or waits for its button. @akatsuki/pilot understands and plans;
// this carries it out. It never sends.
import type { Id } from "@akatsuki/convex";
import { api } from "@akatsuki/convex";
import { router } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { convex } from "../../src/lib/clients";
import { kvSet } from "../../src/lib/db";
import * as haptics from "../../src/lib/haptics";
import { useMail } from "../../src/state/mail";
import { strangerIn, withAddress } from "./answer";
import { handOver } from "./handover";
import { type Row, usePageState } from "./PageProvider";
import {
  type ActPlan,
  type Addr,
  type CommandContext,
  createStore,
  type Intent,
  type Plan,
  parseCommand,
  planCommand,
  planThreadIds,
} from "./pilot";
import { spoken } from "./state";
import type { Acts } from "./useActs";

export type FindPlan = Extract<Plan<Row>, { kind: "find" }>;
/** What stands above the line and waits for an answer. */
export type Waiting = Extract<Plan<Row>, { kind: "act" | "question" | "nothing" | "error" }>;

/** The last thing that was found: today's page writes it at its top. */
export const found = createStore<(FindPlan & { sentence: string }) | null>(null);

export interface CommandPlace {
  /** The conversation on screen, with the people in it. */
  open?: { threadId: string; people: readonly Addr[] } | null;
  /** Not today's page: what is found opens the search. */
  elsewhere?: boolean;
  /** A new letter is on screen. */
  letter?: boolean;
  /** Changes the text on screen. */
  revise?: (instruction: string) => void;
  /** "send it": bring Send to the person; a time opens send later with it. */
  onSend?: (at: number | null) => void;
  /** An action took the open conversation off the page. */
  onLeft?: () => void;
}

const HISTORY = 30;

export function useCommand(acts: Acts, place: CommandPlace) {
  const mail = useMail();
  const page = usePageState();
  const [busy, setBusy] = useState(false);
  const [plan, setPlan] = useState<Waiting | null>(null);
  /** Put back on the line when an action is done: "archive this and tell him thanks". */
  const [rest, setRest] = useState<string | null>(null);
  /** Whose address the question on screen asks for. */
  const [asking, setAsking] = useState<string | null>(null);
  const last = useRef<{ intent: Intent; line: string } | null>(null);
  const turn = useRef(0);
  const latest = useRef({ page, place, acts, mail });
  latest.current = { page, place, acts, mail };

  const rowsFor = useCallback(async (ids: readonly string[]): Promise<Row[]> => {
    const { page: cur } = latest.current;
    const rows = await Promise.all(
      ids.map(
        async (id) =>
          cur.rowOf(id) ??
          ((await convex
            ?.query(api.mail.getThread, { threadId: id as Id<"threads"> })
            .then((r) => r?.thread as unknown as Row | undefined)
            .catch(() => undefined)) as Row | undefined),
      ),
    );
    return rows.filter((r): r is Row => !!r);
  }, []);

  /** Runs a plan the person agreed to. */
  const carryOut = useCallback(
    async (p: ActPlan) => {
      const { acts: does, place: where } = latest.current;
      setPlan(null);
      const ids = planThreadIds(p);
      const rows = await rowsFor(ids);
      const { verb, until, label, note } = p.params;
      switch (verb) {
        case "archive":
          void does.archive(rows);
          break;
        case "trash":
          void does.trash(rows);
          break;
        case "spam":
          void does.spam(rows);
          break;
        case "snooze":
          if (until !== null) does.later(rows, until);
          break;
        case "remind":
          if (until !== null) void does.remind(rows, until, note);
          break;
        case "read":
          does.mark("markRead", rows);
          break;
        case "unread":
          does.mark("markUnread", rows);
          break;
        case "star":
        case "unstar":
          does.mark(verb, rows);
          break;
        case "label": {
          // A name can be a label of several mailboxes: each conversation gets the one of its own.
          const name = label?.name.toLowerCase();
          const own = latest.current.mail.labels.filter((l) => l.name.toLowerCase() === name);
          for (const l of own) {
            const mine = rows.filter((r) => r.accountId === l.accountId);
            if (mine.length > 0) does.label(mine, l._id, l.accountId);
          }
          break;
        }
      }
      found.set((f) => {
        if (!f || !["archive", "trash", "spam", "snooze"].includes(verb)) return f;
        const left = f.rows.filter((r) => !ids.includes(r._id));
        return left.length === f.rows.length ? f : left.length === 0 ? null : { ...f, rows: left };
      });
      const intent = last.current?.intent;
      if (intent?.kind === "act" && intent.rest) setRest(intent.rest);
      else if (
        ["archive", "trash", "spam", "snooze"].includes(verb) &&
        where.open &&
        ids.includes(where.open.threadId)
      )
        where.onLeft?.();
    },
    [rowsFor],
  );

  /** Resolves to true when the line should keep its words: something in them has to be said differently. */
  const follow = useCallback(
    async (intent: Intent, line: string): Promise<boolean> => {
      const mine = ++turn.current;
      last.current = { intent, line };
      const { page: cur, place: where, mail: m, acts: does } = latest.current;
      setBusy(true);
      setPlan(null);
      setAsking(null);
      const ctx: CommandContext = {
        open: where.open ?? null,
        letter: where.letter ?? false,
        people: cur.people,
        labels: m.labels
          .filter((l) => l.labelKey.startsWith("l:"))
          .map((l) => ({ _id: l._id, name: l.name })),
        now: Date.now(),
        timeZone: m.timeZone,
      };
      const open = where.open ? cur.rowOf(where.open.threadId) : undefined;
      const rows = open && !cur.rows.includes(open) ? [open, ...cur.rows] : cur.rows;
      const p = await planCommand<Row>(intent, rows, {
        ...ctx,
        myEmails: m.selfEmails,
        shown: found.get()?.rows.map((r) => r._id),
        search: cur.search,
        ...(cur.nlSearch ? { nlSearch: cur.nlSearch } : {}),
        complete: cur.complete,
      });
      if (mine !== turn.current) return false;
      setBusy(false);
      switch (p.kind) {
        case "act":
          if (p.needsConfirm) {
            haptics.tick();
            setPlan(p);
          } else await carryOut(p);
          return false;
        case "question":
        case "nothing":
        case "error":
          setPlan(p);
          if (p.kind === "question" && strangerIn(intent)) {
            setAsking(strangerIn(intent));
            return false;
          }
          return p.kind !== "question" || p.choices.length === 0;
        case "reply":
          if (where.open?.threadId === p.threadId) where.revise?.(p.instruction);
          else {
            handOver(
              p.threadId,
              p.instruction,
              p.alternatives.flatMap((a) => a.threadIds.slice(0, 1)),
            );
            router.navigate({ pathname: "/thread/[threadId]", params: { threadId: p.threadId } });
          }
          return false;
        case "revise":
          where.revise?.(p.instruction);
          return false;
        case "compose":
          handOver("compose", line);
          router.navigate("/compose");
          return false;
        case "find":
          found.set({ ...p, sentence: line });
          if (where.open || where.letter || where.elsewhere)
            router.navigate({ pathname: "/search", params: { q: p.query } });
          return false;
        case "navigate":
          goTo(p.to, p.label?._id);
          return false;
        case "undo":
          if (!does.undoLast()) setPlan({ kind: "nothing", title: "There is nothing to undo." });
          return false;
        case "send":
          if (where.onSend) where.onSend(p.at);
          else setPlan({ kind: "nothing", title: "Open the letter you want to send first." });
          return false;
      }
    },
    [carryOut],
  );

  const run = useCallback(
    async (typed: string): Promise<boolean> => {
      const line = typed.trim();
      if (!line) return false;
      const asked = last.current;
      const answer = asked && asking !== null ? withAddress(asked.intent, line) : null;
      // A new letter is started from the words themselves: the address stands in them where the name stood.
      if (asked && answer && asking) return follow(answer, asked.line.replace(asking, line));
      spoken.set((l) => [line, ...l.filter((x) => x !== line)].slice(0, HISTORY));
      void kvSet("page:lines", spoken.get()).catch(() => {});
      const { page: cur, place: where, mail: m } = latest.current;
      const intent = parseCommand(line, {
        open: where.open ?? null,
        letter: where.letter ?? false,
        people: cur.people,
        labels: m.labels
          .filter((l) => l.labelKey.startsWith("l:"))
          .map((l) => ({ _id: l._id, name: l.name })),
        now: Date.now(),
        timeZone: m.timeZone,
      });
      return follow(intent, line);
    },
    [follow, asking],
  );

  const dismiss = useCallback(() => {
    turn.current++;
    setBusy(false);
    setPlan(null);
    setAsking(null);
  }, []);
  const takeRest = useCallback(() => setRest(null), []);

  return {
    run,
    /** One of a question's choices. */
    choose: (intent: Intent) => void follow(intent, last.current?.line ?? ""),
    again: () => last.current && void follow(last.current.intent, last.current.line),
    carryOut,
    plan,
    asking,
    /** Shows a plan made elsewhere (a set-aside group), or changes the one on screen. */
    show: setPlan,
    dismiss,
    busy,
    rest,
    takeRest,
  };
}
export type Command = ReturnType<typeof useCommand>;

function goTo(to: Extract<Intent, { kind: "navigate" }>["to"], labelId?: string): void {
  switch (to) {
    case "home":
      router.navigate("/");
      return;
    case "settings":
      router.navigate("/settings");
      return;
    case "help":
      router.navigate({ pathname: "/settings", params: { at: "help" } });
      return;
    default:
      router.navigate({
        pathname: "/mail",
        params: { place: to, ...(labelId ? { label: labelId } : {}) },
      });
  }
}
