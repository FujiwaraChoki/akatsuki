// Home's data for MailApp (D-140): `mail.home`, kept stable for the session (items stay until handled), the
// "Handled" fold with undo, and the day boundary, which moves at local midnight.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useBackend } from "../backend/context.tsx";
import type { AccountId, HomeResult, ThreadId, ThreadRow } from "../backend/types.ts";
import { composer } from "../compose/store.ts";
import { dayStartOf, type HomeItemView, mergeHome } from "./model.ts";

export interface HandledBatch {
  ids: ThreadId[];
  /** "Archived", "Snoozed", "Replied"… */
  verb: string;
  /** Names for the line ("Mia, Kofi"). */
  names: string[];
  /** Keep a scheduled reply folded only while it remains scheduled on the server. */
  scheduledClientSendId?: string;
}

const NO_ITEMS: HomeResult["items"] = [];
const NO_REST: HomeResult["rest"] = {};
const NO_IDS: ThreadId[] = [];

/** The start of today in `tz`, re-read every minute so Home rolls over at midnight. */
export function useDayStart(tz: string): number {
  const [day, setDay] = useState(() => dayStartOf(Date.now(), tz));
  useEffect(() => {
    setDay(dayStartOf(Date.now(), tz));
    const t = setInterval(() => setDay(dayStartOf(Date.now(), tz)), 60_000);
    return () => clearInterval(t);
  }, [tz]);
  return day;
}

export interface HomeState {
  items: HomeItemView[];
  rest: Record<string, number>;
  loading: boolean;
  handled: HandledBatch[];
  markHandled(rows: readonly ThreadRow[], verb: string): void;
  /** Brings handled conversations back (after the mail undo reverted their action). */
  unhandle(ids: readonly string[]): void;
}

export function useHomeState(opts: {
  dayStart: number;
  accountId?: AccountId;
  myEmails: ReadonlySet<string>;
  enabled?: boolean;
}): HomeState {
  const backend = useBackend();
  const { dayStart, accountId, myEmails, enabled = true } = opts;
  const args = useMemo(
    () => (enabled ? { dayStart, ...(accountId && { accountId }) } : null),
    [enabled, dayStart, accountId],
  );
  const res = backend.useHome(args);
  const serverItems = res?.items ?? NO_ITEMS;

  // Everything shown this session (per day and account), with the freshest row we have.
  const scope = `${dayStart}:${accountId ?? ""}`;
  const seen = useRef({ scope, items: new Map<string, HomeItemView>() });
  if (seen.current.scope !== scope) seen.current = { scope, items: new Map() };
  for (const i of serverItems) seen.current.items.set(i.thread._id, i);
  // `seen` only grows when serverItems changes.
  const seenIds = useMemo(
    () =>
      enabled
        ? ([...seen.current.items.keys()].filter(
            (id) => !serverItems.some((i) => i.thread._id === id),
          ) as ThreadId[])
        : NO_IDS,
    [enabled, serverItems],
  );
  const fresh = backend.useThreadRows(seenIds);
  if (fresh)
    for (const row of fresh) {
      const cur = seen.current.items.get(row._id);
      if (cur) seen.current.items.set(row._id, { ...cur, thread: row });
    }
  // Gone entirely (deleted, moved to another account): drop it.
  if (fresh) for (const id of seenIds) if (!fresh.some((r) => r._id === id)) seen.current.items.delete(id);

  const [batches, setHandled] = useState<HandledBatch[]>([]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new day or mailbox starts a new fold
  useEffect(() => setHandled([]), [scope]);
  const sends = backend.useSends();
  const handled = useMemo(
    () =>
      batches.filter(
        (b) =>
          !b.scheduledClientSendId ||
          sends?.some((s) => s.clientSendId === b.scheduledClientSendId && s.state === "scheduled"),
      ),
    [batches, sends],
  );
  const handledIds = useMemo(() => new Set(handled.flatMap((b) => b.ids as string[])), [handled]);

  // The fresh rows' content, so a new array with the same rows does not rebuild Home.
  const freshKey = (fresh ?? [])
    .map(
      (r) =>
        `${r._id}:${r.lastMessageAt}:${r.lastFrom?.email ?? ""}:${r.snoozedUntil ?? ""}:${r.labelKeys.join(",")}`,
    )
    .join("|");
  // biome-ignore lint/correctness/useExhaustiveDependencies: freshKey stands for the seen rows
  const items = useMemo(
    () => mergeHome(serverItems, seen.current.items, handledIds, myEmails),
    [serverItems, freshKey, handledIds, myEmails],
  );

  const markHandled = useCallback(
    (rows: readonly ThreadRow[], verb: string, scheduledClientSendId?: string) => {
      if (rows.length === 0) return;
      setHandled((h) => [
        ...h,
        {
          ids: rows.map((r) => r._id),
          verb,
          ...(scheduledClientSendId && { scheduledClientSendId }),
          names: rows.map((r) => r.lastFrom?.name?.split(/\s+/)[0] || r.lastFrom?.email || "(no sender)"),
        },
      ]);
    },
    [],
  );
  const unhandle = useCallback(
    (ids: readonly string[]) => setHandled((h) => h.filter((b) => !b.ids.some((id) => ids.includes(id)))),
    [],
  );

  // The composer's pending sends include requests that can still fail or be undone.
  useEffect(
    () =>
      composer.onSendConfirmed(({ draft, clientSendId }, state) => {
        if (draft.mode !== "reply" && draft.mode !== "reply_all") return;
        const item = items.find((i) => i.thread._id === draft.threadId);
        if (!item) return;
        if (state === "scheduled") markHandled([item.thread], "Scheduled", clientSendId);
        else markHandled([item.thread], "Replied");
      }),
    [items, markHandled],
  );

  const rest = res?.rest ?? NO_REST;
  const loading = enabled && res === undefined;
  return useMemo(
    () => ({ items, rest, loading, handled, markHandled, unhandle }),
    [items, rest, loading, handled, markHandled, unhandle],
  );
}
