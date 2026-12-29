// Instant undo (the web's D-265, here D-336): `optimisticApply` patches cached rows but never inserts them (§16.1),
// so undoing an archive would show the thread again only when the server answered. When a gesture is sent, the
// rows are remembered as they were; the `mail.undo` optimistic update applies the per-thread inverse
// (`inverseAction`, D-250) and puts removed rows back into every cached list page whose view contains them.
import { type ApplyContext, effectOf, inverseAction, type ThreadAction } from "@akatsuki/mail-model";
import {
  MAIL_QUERIES,
  type OptimisticThreadRow,
  optimisticApply,
  viewContains,
} from "@akatsuki/mail-model/optimistic";
import type { OptimisticLocalStore } from "convex/browser";

type Row = OptimisticThreadRow & { sortAt?: number };

interface Remembered {
  action: ThreadAction | ((row: Row) => ThreadAction);
  rows: Row[];
  at: number;
}

const MAX_AGE_MS = 60_000;
const remembered = new Map<string, Remembered>();
/** Being undone right now: kept however long the answer takes (offline). */
const undoing = new Set<string>();

function prune(now: number) {
  for (const [k, v] of remembered) if (now - v.at > MAX_AGE_MS && !undoing.has(k)) remembered.delete(k);
}

/** Captures the cached rows of `threadIds` before an action changes them (call inside the optimistic update). */
export function rememberForUndo(
  localStore: OptimisticLocalStore,
  clientOpId: string,
  threadIds: readonly string[],
  action: Remembered["action"],
  now = Date.now(),
): void {
  prune(now);
  const ids = new Set(threadIds);
  const rows = new Map<string, Row>();
  for (const { value } of localStore.getAllQueries(MAIL_QUERIES.listThreads)) {
    for (const r of value?.page ?? [])
      if (ids.has(r._id) && !rows.has(r._id)) rows.set(r._id, { ...(r as Row) });
  }
  for (const { value } of localStore.getAllQueries(MAIL_QUERIES.getThread)) {
    const r = value?.thread as Row | undefined;
    if (r && ids.has(r._id) && !rows.has(r._id)) rows.set(r._id, { ...r });
  }
  remembered.set(clientOpId, { action, rows: [...rows.values()], at: now });
}

/** Call when the undo was answered. Until then its rows are needed: Convex runs its optimistic update again on top of
 * every result that arrives, for example the answer for the other mailbox of the same gesture. */
export function forgetUndo(clientOpId: string): void {
  undoing.delete(clientOpId);
  remembered.delete(clientOpId);
}

const NOOP: ThreadAction = { kind: "modify", add: [], remove: [] };

/** The optimistic update for `mail.undo({clientOpId, undoClientOpId})`. */
export function undoOptimisticUpdate(opts: {
  contextFor: (accountId: string) => ApplyContext;
  isFolderAccount: (accountId: string) => boolean;
}) {
  return (localStore: OptimisticLocalStore, args: { undoClientOpId: string }): void => {
    const entry = remembered.get(args.undoClientOpId);
    if (!entry) return;
    undoing.add(args.undoClientOpId);
    const inverses = new Map<string, ThreadAction>();
    const validRows: Row[] = [];
    for (const row of entry.rows) {
      const action = typeof entry.action === "function" ? entry.action(row) : entry.action;
      const ctx = opts.contextFor(row.accountId);
      const effect = effectOf({ keys: row.labelKeys, deleted: false }, action, ctx);
      const inverse = inverseAction(action, effect, opts.isFolderAccount(row.accountId));
      if (!inverse) continue;
      inverses.set(row._id, inverse);
      validRows.push(row);
    }
    if (validRows.length > 0) {
      // Rows still cached (e.g. a star toggle, or a view that still contains the thread) get the inverse in one pass.
      optimisticApply(
        localStore,
        validRows.map((r) => r._id),
        (row) => inverses.get(row._id) ?? NOOP,
        { contextFor: opts.contextFor },
      );
      // Rows the action removed come back where their view contains them again, batched once per cached query.
      for (const { args: qArgs, value } of localStore.getAllQueries(MAIL_QUERIES.listThreads)) {
        if (!value) continue;
        const present = new Set(value.page.map((r) => r._id));
        const last = value.page[value.page.length - 1] as Row | undefined;
        const lastSortAt = last?.sortAt ?? 0;
        const toAdd: Row[] = [];
        for (const row of validRows) {
          if (present.has(row._id)) continue;
          if (!viewContains(qArgs.view, { keys: row.labelKeys, deleted: false }, row)) continue;
          const sortAt = row.sortAt ?? 0;
          if (!value.isDone && last && lastSortAt > sortAt) continue; // belongs to a later page
          present.add(row._id);
          toAdd.push({ ...row, pendingOpCount: row.pendingOpCount + 1 });
        }
        if (toAdd.length === 0) continue;
        const page = [...(value.page as Row[]), ...toAdd].sort((a, b) => (b.sortAt ?? 0) - (a.sortAt ?? 0));
        localStore.setQuery(MAIL_QUERIES.listThreads, qArgs, { ...value, page });
      }
    }
  };
}
