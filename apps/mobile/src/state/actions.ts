// Thread actions (ARCHITECTURE §2 "life of one action", §5.2, §16.1): build the action with packages/mail-model's
// helpers, write the call to the durable outbox, run `mail.apply` with the optimistic update so the row moves at
// once, and offer Undo for 10 seconds. Undo is instant too: the rows are remembered and put back optimistically
// (vm/undoOptimistic.ts). A snooze is undone with `mail.unsnooze`, because undoing its ops alone would leave the
// timer active. Failures reported later by the worker arrive through `ops.failures` (components/Toasts).

import type { Id } from "@akatsuki/convex";
import { api } from "@akatsuki/convex";
import {
  ActionUnavailableError,
  isFolderProvider,
  type ThreadAction,
  type ThreadActions,
} from "@akatsuki/mail-model";
import { applyOptimisticUpdate, snoozeOptimisticUpdate } from "@akatsuki/mail-model/optimistic";
import { useMutation } from "convex/react";
import { useCallback, useMemo, useRef } from "react";
import { sqliteOutboxStorage } from "../lib/db";
import { errorText } from "../lib/errors";
import * as haptics from "../lib/haptics";
import { newClientId } from "../lib/ids";
import { createOutbox } from "../vm/outbox";
import { describeTime } from "../vm/snooze";
import { forgetUndo, rememberForUndo, undoOptimisticUpdate } from "../vm/undoOptimistic";
import { useMail } from "./mail";
import { dismissToast, showToast } from "./toasts";

export const outbox = createOutbox(sqliteOutboxStorage);

export const UNDO_MS = 10_000;

export type ThreadRef = { _id: string; accountId: string };

/** What a gesture does, as a function of the account's action helpers. */
export type ActionBuilder = (a: ThreadActions) => ThreadAction;

export interface ActionSpec {
  /** Past-tense toast text, e.g. "Archived". */
  done: string;
  build: ActionBuilder;
}

export const ACTIONS = {
  archive: { done: "Archived", build: (a) => a.archive() },
  moveToInbox: { done: "Moved to Inbox", build: (a) => a.moveToInbox() },
  trash: { done: "Moved to Trash", build: (a) => a.trash() },
  untrash: { done: "Restored", build: (a) => a.untrash() },
  spam: { done: "Reported as spam", build: (a) => a.spam() },
  notSpam: { done: "Moved to Inbox", build: (a) => a.notSpam() },
  markRead: { done: "Marked as read", build: (a) => a.markRead() },
  markUnread: { done: "Marked as unread", build: (a) => a.markUnread() },
  star: { done: "Starred", build: (a) => a.star() },
  unstar: { done: "Unstarred", build: (a) => a.unstar() },
} satisfies Record<string, ActionSpec>;

export type ActionName = keyof typeof ACTIONS;

/** The newest undoable gesture, for the `z` key. */
let lastUndo: { id: string; run: () => void; at: number } | null = null;
/** `mail.unsnooze` clientOpId → the snooze it undoes (read by the unsnooze optimistic update). */
const unsnoozeOf = new Map<string, string>();

const DEFAULT_SNOOZE: ThreadAction = { kind: "modify", add: ["sys:snoozed"], remove: ["sys:inbox"] };

export function useThreadActions() {
  const mail = useMail();
  const isFolderAccount = useCallback(
    (accountId: string) => isFolderProvider(mail.accountById.get(accountId)?.provider ?? "gmail"),
    [mail.accountById],
  );
  const snoozeActionFor = useCallback(
    (accountId: string) => mail.actionsFor(accountId)?.snooze() ?? DEFAULT_SNOOZE,
    [mail],
  );
  const updates = useMemo(() => {
    const apply = applyOptimisticUpdate({ contextFor: mail.contextFor });
    const snooze = snoozeOptimisticUpdate({ contextFor: mail.contextFor, snoozeActionFor });
    const undo = undoOptimisticUpdate({ contextFor: mail.contextFor, isFolderAccount });
    return { apply, snooze, undo };
  }, [mail.contextFor, snoozeActionFor, isFolderAccount]);
  const updatesRef = useRef(updates);
  updatesRef.current = updates;
  const snoozeActionForRef = useRef(snoozeActionFor);
  snoozeActionForRef.current = snoozeActionFor;

  const applyBase = useMutation(api.mail.apply);
  const applyMutation = useMemo(
    () =>
      applyBase.withOptimisticUpdate((store, args) => {
        rememberForUndo(store, args.clientOpId, args.threadIds, args.action);
        updatesRef.current.apply(store, args);
      }),
    [applyBase],
  );
  const snoozeBase = useMutation(api.mail.snooze);
  const snoozeMutation = useMemo(
    () =>
      snoozeBase.withOptimisticUpdate((store, args) => {
        rememberForUndo(store, args.clientOpId, args.threadIds, (row) =>
          snoozeActionForRef.current(row.accountId),
        );
        updatesRef.current.snooze(store, args);
      }),
    [snoozeBase],
  );
  const undoBase = useMutation(api.mail.undo);
  const undoMutation = useMemo(
    () => undoBase.withOptimisticUpdate((store, args) => updatesRef.current.undo(store, args)),
    [undoBase],
  );
  const unsnoozeBase = useMutation(api.mail.unsnooze);
  const unsnoozeMutation = useMemo(
    () =>
      unsnoozeBase.withOptimisticUpdate((store, args) => {
        const of = unsnoozeOf.get(args.clientOpId);
        if (of) updatesRef.current.undo(store, { undoClientOpId: of });
      }),
    [unsnoozeBase],
  );
  const reminderMutation = useMutation(api.mail.setReminder);

  const fail = useCallback((key: string) => {
    return (err: unknown) => {
      haptics.warning();
      showToast({ id: `err:${key}`, text: errorText(err), tone: "error" });
    };
  }, []);

  /**
   * Shows "<text> · Undo" for 10 s; `undo` runs at most once (toast button, `z`, or the returned function, which
   * Home's "Handled" list keeps). `onUndo` is told whichever way it ran. `quiet`: no toast, the caller shows it.
   */
  const offerUndo = useCallback(
    (text: string, undo: () => void, onUndo?: () => void, quiet = false): (() => void) => {
      const id = `undo:${newClientId()}`;
      let done = false;
      const run = () => {
        if (done) return;
        done = true;
        dismissToast(id);
        if (lastUndo?.id === id) lastUndo = null;
        undo();
        onUndo?.();
        haptics.tick();
      };
      if (!quiet) showToast({ id, text, durationMs: UNDO_MS, actions: [{ label: "Undo", run }] });
      lastUndo = { id, run, at: Date.now() };
      return run;
    },
    [],
  );

  const undoOps = useCallback(
    (clientOpIds: readonly string[]) => () => {
      for (const undoClientOpId of clientOpIds) {
        const clientOpId = newClientId();
        outbox
          .run("mail.undo", clientOpId, { clientOpId, undoClientOpId }, () =>
            undoMutation({ clientOpId, undoClientOpId }),
          )
          .catch(fail(clientOpId))
          .finally(() => forgetUndo(undoClientOpId));
      }
    },
    [undoMutation, fail],
  );

  /**
   * Runs one named action on threads (grouped per account: actions differ between Gmail and folder accounts).
   * Resolves to its undo (null when it offers none or did not run).
   */
  const run = useCallback(
    async (
      name: ActionName,
      threads: readonly ThreadRef[],
      opts: {
        undo?: boolean;
        onUndo?: () => void;
        quiet?: boolean;
        /** The conversations whose mailbox cannot do this. */
        onRefused?: (threadIds: string[]) => void;
      } = {},
    ): Promise<(() => void) | null> => {
      const spec: ActionSpec = ACTIONS[name];
      const byAccount = new Map<string, string[]>();
      for (const t of threads) {
        let arr = byAccount.get(t.accountId);
        if (!arr) {
          arr = [];
          byAccount.set(t.accountId, arr);
        }
        arr.push(t._id);
      }
      const clientOpIds: string[] = [];
      const refused: string[] = [];
      for (const [accountId, ids] of byAccount) {
        const helpers = mail.actionsFor(accountId);
        if (!helpers) {
          refused.push(...ids);
          continue;
        }
        let action: ThreadAction;
        try {
          action = spec.build(helpers);
        } catch (err) {
          // The other mailboxes still do it, with Undo; these stay where they are, and the reason is shown.
          const text = err instanceof ActionUnavailableError ? err.message : errorText(err);
          showToast({ id: `unavail:${name}`, text, tone: "error" });
          refused.push(...ids);
          continue;
        }
        for (let i = 0; i < ids.length; i += 500) {
          const clientOpId = newClientId();
          const args = { clientOpId, threadIds: ids.slice(i, i + 500) as Id<"threads">[], action };
          clientOpIds.push(clientOpId);
          outbox.run("mail.apply", clientOpId, args, () => applyMutation(args)).catch(fail(clientOpId));
        }
      }
      if (refused.length > 0) opts.onRefused?.(refused);
      if (clientOpIds.length === 0) return null;
      haptics.success();
      return opts.undo !== false ? offerUndo(spec.done, undoOps(clientOpIds), opts.onUndo, opts.quiet) : null;
    },
    [mail, applyMutation, offerUndo, undoOps, fail],
  );

  /** Snoozes threads until `until`; returns its undo (`mail.unsnooze`). */
  const snooze = useCallback(
    (
      threads: readonly ThreadRef[],
      until: number,
      opts: { onUndo?: () => void; quiet?: boolean } = {},
    ): (() => void) => {
      const clientOpId = newClientId();
      const threadIds = threads.map((t) => t._id) as Id<"threads">[];
      const args = { clientOpId, threadIds, until, returnUnread: false };
      outbox.run("mail.snooze", clientOpId, args, () => snoozeMutation(args)).catch(fail(clientOpId));
      haptics.success();
      return offerUndo(
        `Snoozed until ${describeTime(until, Date.now(), mail.timeZone)}`,
        () => {
          const undoId = newClientId();
          unsnoozeOf.set(undoId, clientOpId);
          outbox
            .run("mail.unsnooze", undoId, { clientOpId: undoId, threadIds }, () =>
              unsnoozeMutation({ clientOpId: undoId, threadIds }),
            )
            .catch(fail(undoId))
            .finally(() => {
              unsnoozeOf.delete(undoId);
              forgetUndo(clientOpId);
            });
        },
        opts.onUndo,
        opts.quiet,
      );
    },
    [snoozeMutation, unsnoozeMutation, offerUndo, fail, mail.timeZone],
  );

  /** Brings snoozed threads back now. `mail.unsnooze` ends the timer too, which a move to the inbox does not. */
  const unsnooze = useCallback(
    (threads: readonly (ThreadRef & { snoozedUntil?: number })[]) => {
      const clientOpId = newClientId();
      const threadIds = threads.map((t) => t._id) as Id<"threads">[];
      const args = { clientOpId, threadIds };
      outbox.run("mail.unsnooze", clientOpId, args, () => unsnoozeMutation(args)).catch(fail(clientOpId));
      haptics.success();
      offerUndo("Back in the inbox", () => {
        for (const t of threads) {
          if (!t.snoozedUntil) continue;
          const id = newClientId();
          const again = {
            clientOpId: id,
            threadIds: [t._id] as Id<"threads">[],
            until: t.snoozedUntil,
            returnUnread: false,
          };
          outbox.run("mail.snooze", id, again, () => snoozeMutation(again)).catch(fail(id));
        }
      });
    },
    [unsnoozeMutation, snoozeMutation, offerUndo, fail],
  );

  const remind = useCallback(
    (thread: ThreadRef, at: number) => {
      reminderMutation({ threadId: thread._id as Id<"threads">, at, condition: "if_no_reply" })
        .then(() =>
          showToast({
            id: `remind:${thread._id}`,
            text: `Reminder ${describeTime(at, Date.now(), mail.timeZone)} if no reply`,
          }),
        )
        .catch(fail(`remind:${thread._id}`));
      haptics.success();
    },
    [reminderMutation, mail.timeZone, fail],
  );

  const single = useCallback(
    (thread: ThreadRef, action: ThreadAction, done: string | null) => {
      const clientOpId = newClientId();
      const args = { clientOpId, threadIds: [thread._id] as Id<"threads">[], action };
      outbox.run("mail.apply", clientOpId, args, () => applyMutation(args)).catch(fail(clientOpId));
      haptics.tick();
      if (done) offerUndo(done, undoOps([clientOpId]));
    },
    [applyMutation, offerUndo, undoOps, fail],
  );

  const labelAction = useCallback(
    (thread: ThreadRef, labelId: string, add: boolean) => {
      const helpers = mail.actionsFor(thread.accountId);
      if (!helpers) return;
      single(
        thread,
        add ? helpers.addLabel(labelId) : helpers.removeLabel(labelId),
        add ? "Label added" : "Label removed",
      );
    },
    [mail, single],
  );

  const moveTo = useCallback(
    (thread: ThreadRef, folderKey: string, title: string) => {
      const helpers = mail.actionsFor(thread.accountId);
      if (!helpers?.available("moveTo")) return;
      single(thread, helpers.moveTo(folderKey), `Moved to ${title}`);
    },
    [mail, single],
  );

  const unsubscribe = useCallback(
    (thread: ThreadRef, method: "one_click_post" | "mailto") => {
      const helpers = mail.actionsFor(thread.accountId);
      if (!helpers) return;
      single(thread, helpers.unsubscribe(method), null);
      showToast({ id: `unsub:${thread._id}`, text: "Unsubscribe requested" });
    },
    [mail, single],
  );

  /**
   * Applies an action built per account to many threads (bulk label and move). Threads whose account cannot do
   * it (`build` returns null) are skipped; one Undo covers every call.
   */
  const applyEach = useCallback(
    (
      threads: readonly ThreadRef[],
      build: (h: ThreadActions, accountId: string) => ThreadAction | null,
      done: string,
    ) => {
      const byAccount = new Map<string, string[]>();
      for (const t of threads) {
        let arr = byAccount.get(t.accountId);
        if (!arr) {
          arr = [];
          byAccount.set(t.accountId, arr);
        }
        arr.push(t._id);
      }
      const clientOpIds: string[] = [];
      for (const [accountId, ids] of byAccount) {
        const helpers = mail.actionsFor(accountId);
        let action: ThreadAction | null = null;
        try {
          action = helpers ? build(helpers, accountId) : null;
        } catch {
          action = null;
        }
        if (!action) continue;
        for (let i = 0; i < ids.length; i += 500) {
          const clientOpId = newClientId();
          const args = { clientOpId, threadIds: ids.slice(i, i + 500) as Id<"threads">[], action };
          clientOpIds.push(clientOpId);
          outbox.run("mail.apply", clientOpId, args, () => applyMutation(args)).catch(fail(clientOpId));
        }
      }
      if (clientOpIds.length === 0) return 0;
      haptics.success();
      offerUndo(done, undoOps(clientOpIds));
      return clientOpIds.length;
    },
    [mail, applyMutation, offerUndo, undoOps, fail],
  );

  /** Adds a label (of one mailbox) to the threads of that mailbox, or takes it off them. */
  const labelMany = useCallback(
    (threads: readonly ThreadRef[], labelId: string, labelAccountId: string, add = true) =>
      applyEach(
        threads.filter((t) => t.accountId === labelAccountId),
        (h) => (add ? h.addLabel(labelId) : h.removeLabel(labelId)),
        `${threads.length === 1 ? "Label" : "Labels"} ${add ? "added" : "removed"}`,
      ),
    [applyEach],
  );

  /** Files threads under a label the way Gmail's "Move to" does: the label goes on, the inbox goes off. */
  const fileUnder = useCallback(
    (threads: readonly ThreadRef[], labelKey: string, title: string, labelAccountId: string) =>
      applyEach(
        threads.filter((t) => t.accountId === labelAccountId),
        (h) =>
          h.available("moveTo")
            ? h.moveTo(labelKey)
            : { kind: "modify", add: [labelKey], remove: ["sys:inbox"] },
        `Moved to ${title}`,
      ),
    [applyEach],
  );

  /** Moves threads to a folder key (`sys:inbox` works for every account; other folders for their own). */
  const moveMany = useCallback(
    (threads: readonly ThreadRef[], folderKey: string, title: string, folderAccountId?: string) =>
      applyEach(
        folderAccountId ? threads.filter((t) => t.accountId === folderAccountId) : threads,
        (h) =>
          h.available("moveTo") ? h.moveTo(folderKey) : folderKey === "sys:inbox" ? h.moveToInbox() : null,
        `Moved to ${title}`,
      ),
    [applyEach],
  );

  /** The `z` key: undo the newest gesture that is still inside its window. */
  const undoLast = useCallback(() => {
    const last = lastUndo;
    if (!last || Date.now() - last.at > UNDO_MS) return false;
    last.run();
    return true;
  }, []);

  return useMemo(
    () => ({
      run,
      snooze,
      unsnooze,
      remind,
      labelAction,
      moveTo,
      labelMany,
      moveMany,
      fileUnder,
      unsubscribe,
      undoLast,
    }),
    [
      run,
      snooze,
      unsnooze,
      remind,
      labelAction,
      moveTo,
      labelMany,
      moveMany,
      fileUnder,
      unsubscribe,
      undoLast,
    ],
  );
}
