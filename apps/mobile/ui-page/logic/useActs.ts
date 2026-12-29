// What a person can do to a conversation, with the page in mind: a gesture that takes it off the page is written into
// the journal (its sentence turns into the past tense, with its undo); one that leaves it where it is says so in a note.
// The mutations, their optimistic updates and the outbox are the app's own (src/state/actions).

import type { Id } from "@akatsuki/convex";
import { api } from "@akatsuki/convex";
import { SYS } from "@akatsuki/mail-model";
import { WireError } from "@akatsuki/wire";
import { useMutation } from "convex/react";
import { useCallback, useMemo } from "react";
import { convex } from "../../src/lib/clients";
import { errorText } from "../../src/lib/errors";
import * as haptics from "../../src/lib/haptics";
import { newClientId } from "../../src/lib/ids";
import { UNDO_MS, useThreadActions } from "../../src/state/actions";
import { useMail } from "../../src/state/mail";
import { showToast } from "../../src/state/toasts";
import { type JournalEntry, placeOf, without } from "./journal";
import { type Row, usePageState } from "./PageProvider";
import { countOf, onPhrase, type PastEvent, type PastObject, pastObject } from "./pilot";
import { journal, undoOf } from "./state";

type Leaving = "archived" | "trashed" | "spam";
const ACTION = { archived: "archive", trashed: "trash", spam: "spam" } as const;
const SAID = { archived: "Archived", trashed: "Moved to trash", spam: "Reported as spam" } as const;
/** How a note away from today names what was done: "Archived six conversations." */
const said = (verb: string, rows: readonly Row[]): string =>
  rows.length === 1 ? `${verb}.` : `${verb}: ${countOf(rows.length, "conversation", "conversations")}.`;
const inInbox = (r: Row) => r.labelKeys.includes(SYS.inbox);
const refs = (rows: readonly Row[]) => rows.map((r) => ({ _id: r._id, accountId: r.accountId }));

export function useActs() {
  const mail = useMail();
  const page = usePageState();
  const actions = useThreadActions();
  const setReminder = useMutation(api.mail.setReminder);
  const cancelReminder = useMutation(api.mail.cancelReminder);
  const setSender = useMutation(api.senderPrefs.set);
  const { run, now } = page;
  const me = mail.selfEmails;
  const timeZone = mail.timeZone;

  /** Writes a gesture into the journal; the returned id takes it out again. */
  const record = useCallback(
    (rows: readonly Row[], event: PastEvent, state: JournalEntry["state"] = "done"): string => {
      const id = newClientId();
      const ids = rows.map((r) => r._id);
      const entry: JournalEntry = {
        id,
        event,
        place: placeOf(run, ids),
        seen: Object.fromEntries(rows.map((r) => [r._id, r.lastMessageAt])),
        state,
        at: Date.now(),
      };
      // The same conversations again: the newest gesture is what happened to them.
      journal.set((list) => [
        ...list.filter((e) => e.state === "leaving" || !e.event.threadIds.every((t) => ids.includes(t))),
        entry,
      ]);
      return id;
    },
    [run],
  );
  const takeBack = useCallback((id: string) => {
    undoOf.delete(id);
    journal.set((list) => without(list, id));
  }, []);

  /** Away from today the sentence cannot be seen turning into the past: a note says it, with the same undo. */
  const note = useCallback((id: string, text: string) => {
    showToast({
      id: `did:${id}`,
      text,
      durationMs: UNDO_MS,
      actions: [{ label: "Undo", run: () => undoOf.get(id)?.() }],
    });
  }, []);

  /** Archive, trash and spam: off the page, into the past tense. `say`: this is not today, a note says so. */
  const leave = useCallback(
    async (kind: Leaving, rows: readonly Row[], object?: PastObject, say = false) => {
      if (rows.length === 0) return;
      // What was not in the inbox was not on today either: nothing to tell there.
      if (say && !rows.some(inInbox)) return void actions.run(ACTION[kind], refs(rows));
      const id = record(rows, { kind, ...(object ?? pastObject(rows, me)) });
      const undo = await actions.run(ACTION[kind], refs(rows), { quiet: true, onUndo: () => takeBack(id) });
      if (!undo) return takeBack(id);
      undoOf.set(id, undo);
      if (say) note(id, said(SAID[kind], rows));
    },
    [record, takeBack, actions, me, note],
  );

  const later = useCallback(
    (rows: readonly Row[], until: number, say = false) => {
      if (rows.length === 0) return;
      const id = record(rows, { kind: "snoozed", until, ...pastObject(rows, me) });
      undoOf.set(id, actions.snooze(refs(rows), until, { quiet: true, onUndo: () => takeBack(id) }));
      if (say) note(id, said(`Back ${onPhrase(until, Date.now(), timeZone)}`, rows));
    },
    [record, takeBack, actions, me, note, timeZone],
  );

  const remind = useCallback(
    async (rows: readonly Row[], at: number, note?: string | null) => {
      const when = onPhrase(at, Date.now(), timeZone);
      haptics.success();
      try {
        const made = await Promise.all(
          rows.map((r) =>
            setReminder({
              threadId: r._id as Id<"threads">,
              at,
              condition: note ? "always" : "if_no_reply",
              ...(note ? { note } : {}),
            }),
          ),
        );
        showToast({
          id: "remind",
          text: note ? `Akatsuki will remind you ${when}.` : `Back ${when} if nobody answers.`,
          durationMs: 6000,
          actions: [
            {
              label: "Undo",
              run: () => {
                for (const t of made)
                  if (t?.timerId) void cancelReminder({ timerId: t.timerId }).catch(() => {});
                showToast({ id: "remind", text: "No reminder.", durationMs: 2000 });
              },
            },
          ],
        });
      } catch (e) {
        haptics.warning();
        showToast({ id: "remind", text: errorText(e), tone: "error" });
      }
    },
    [setReminder, cancelReminder, timeZone],
  );

  const mark = useCallback(
    (name: "star" | "unstar" | "markRead" | "markUnread", rows: readonly Row[]) =>
      void actions.run(name, refs(rows)),
    [actions],
  );

  const label = useCallback(
    (rows: readonly Row[], labelId: string, accountId: string, add = true) => {
      if (rows.length === 1 && rows[0]) actions.labelAction(rows[0], labelId, add);
      else actions.labelMany(rows, labelId, accountId, add);
    },
    [actions],
  );

  /** Into a folder, or under a label and out of the inbox where the provider knows no folders. */
  const move = useCallback(
    (rows: readonly Row[], to: { key: string; title: string; accountId?: string }) => {
      if (to.key === SYS.inbox || !to.accountId) actions.moveMany(refs(rows), to.key, to.title, to.accountId);
      else actions.fileUnder(refs(rows), to.key, to.title, to.accountId);
    },
    [actions],
  );

  /** Back into the inbox: from the archive, from spam, from the trash, or before its time. */
  const bringBack = useCallback(
    (rows: readonly Row[], from: "moveToInbox" | "notSpam" | "untrash" | "unsnooze") => {
      if (from === "unsnooze") actions.unsnooze(rows);
      else void actions.run(from, refs(rows));
    },
    [actions],
  );

  /** Nothing more from this address, and what is here goes to spam. */
  const block = useCallback(
    async (row: Row, sender: { name?: string; email: string }) => {
      const previous = await convex?.query(api.senderPrefs.get, { sender: sender.email }).catch(() => null);
      if (previous?.blocked) return showToast({ id: "block", text: `${sender.email} is already blocked.` });
      const id = record([row], { kind: "spam", ...pastObject([row], me) });
      try {
        await setSender({ sender: sender.email, blocked: true });
      } catch (e) {
        takeBack(id);
        return showToast({ id: "block", text: errorText(e), tone: "error" });
      }
      const undo = await actions.run("spam", refs([row]), {
        quiet: true,
        onUndo: () => {
          takeBack(id);
          void setSender({ sender: sender.email, blocked: false }).catch((e) =>
            showToast({
              id: "block",
              text: e instanceof WireError ? e.message : errorText(e),
              tone: "error",
            }),
          );
        },
      });
      if (undo) undoOf.set(id, undo);
      showToast({ id: "block", text: `${sender.name ?? sender.email} is blocked.` });
    },
    [record, takeBack, actions, me, setSender],
  );

  /** The newest gesture that can still be taken back. */
  const undoLast = useCallback((): boolean => {
    const last = journal.get().findLast((e) => undoOf.has(e.id));
    if (last) {
      undoOf.get(last.id)?.();
      return true;
    }
    return actions.undoLast();
  }, [actions]);

  return useMemo(
    () => ({
      archive: (rows: readonly Row[], object?: PastObject, say = false) =>
        leave("archived", rows, object, say),
      trash: (rows: readonly Row[], say = false) => leave("trashed", rows, undefined, say),
      spam: (rows: readonly Row[], say = false) => leave("spam", rows, undefined, say),
      later,
      remind,
      mark,
      label,
      move,
      bringBack,
      block,
      undoLast,
      record,
      takeBack,
      unsubscribe: actions.unsubscribe,
      now,
    }),
    [
      leave,
      later,
      remind,
      mark,
      label,
      move,
      bringBack,
      block,
      undoLast,
      record,
      takeBack,
      actions.unsubscribe,
      now,
    ],
  );
}
export type Acts = ReturnType<typeof useActs>;
