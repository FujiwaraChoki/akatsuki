// Everything that can be done to a conversation, each at once on screen and each with one line that takes it back.
// The work itself is the app's (src/state/actions, src/state/sendQueue); this adds the run and the words.
import type { Id } from "@akatsuki/convex";
import { api } from "@akatsuki/convex";
import { SYS } from "@akatsuki/mail-model";
import { type AsideGroup, handle, onPhrase, unhandle, untilPhrase } from "@akatsuki/pilot";
import { useMutation } from "convex/react";
import { router } from "expo-router";
import { useMemo } from "react";
import { convex } from "../../src/lib/clients";
import { getDeviceId } from "../../src/lib/device";
import { errorText } from "../../src/lib/errors";
import * as haptics from "../../src/lib/haptics";
import { newClientId } from "../../src/lib/ids";
import { type ActionName, UNDO_MS, useThreadActions } from "../../src/state/actions";
import { useMail } from "../../src/state/mail";
import { startSend } from "../../src/state/sendQueue";
import { dismissToast, showToast } from "../../src/state/toasts";
import { howMany, partly } from "../logic/mail";
import { blockName } from "../logic/rules";
import { type Hold, sendLetter } from "../logic/send";
import { recipients } from "../logic/words";
import { useOnline } from "./conversation";
import { currentRun } from "./run";
import { letters, replies, session } from "./stores";
import { count, type Deed, uncount } from "./tally";

export interface ThreadLike {
  _id: string;
  accountId: string;
  labelKeys: readonly string[];
  unreadCount?: number;
}
const refOf = (t: ThreadLike) => ({ _id: t._id, accountId: t.accountId });

// ───────────── the line ─────────────

let shown = "";
/** One line of what just happened, with Undo while it can be undone. A new one replaces it. */
export function say(text: string, undo?: () => void, opts: { id?: string; ms?: number } = {}): string {
  const id = opts.id ?? `line:${newClientId()}`;
  shown = id;
  showToast({
    id,
    text,
    durationMs: opts.ms ?? (undo ? UNDO_MS : 4000),
    actions: undo
      ? [
          {
            label: "Undo",
            run: () => {
              dismissToast(id);
              undo();
            },
          },
        ]
      : [],
  });
  return id;
}
export const complain = (id: string, text: string, action?: { label: string; run: () => void }) => {
  haptics.warning();
  showToast({ id, text, tone: "error", durationMs: action ? 10_000 : 6000, actions: action ? [action] : [] });
};

let deviceId: string | null = null;
void getDeviceId()
  .then((id) => {
    deviceId = id;
  })
  .catch(() => {});

/** Moves the run on, and back again. Conversations that are not in it are left alone. */
function leaveRun(ids: readonly string[], deed: Deed | null): () => void {
  const run = currentRun();
  if (run) session.set((s) => handle(s, run, ids));
  if (deed) count(ids, deed);
  return () => {
    session.set((s) => unhandle(s, ids));
    if (deed) uncount(ids);
  };
}

export function useFocusActions() {
  const mail = useMail();
  const actions = useThreadActions();
  const online = useOnline();
  const setPref = useMutation(api.senderPrefs.set);
  const saveRule = useMutation(api.rules.save);
  const removeRule = useMutation(api.rules.remove);
  const setReminder = useMutation(api.mail.setReminder);
  const cancelReminder = useMutation(api.mail.cancelReminder);
  const { timeZone } = mail;
  const undoSeconds = mail.prefs?.undoSendSeconds ?? 10;

  return useMemo(() => {
    /** What was handled is read; taking it back makes it unread again, or it would not return to the run. */
    const read = (threads: readonly ThreadLike[]): (() => void) => {
      const unread = threads.filter((t) => t.labelKeys.includes(SYS.unread)).map(refOf);
      if (unread.length === 0) return () => {};
      void actions.run("markRead", unread, { undo: false });
      return () => void actions.run("markUnread", unread, { undo: false });
    };

    /** Runs an action that takes conversations out of the run. */
    const away = async (
      name: ActionName,
      threads: readonly ThreadLike[],
      text: string,
      deed: Deed | null = "done",
    ): Promise<boolean> => {
      const back = leaveRun(
        threads.map((t) => t._id),
        deed,
      );
      const unreadAgain = read(threads);
      let refused: readonly string[] = [];
      const undo = await actions.run(name, threads.map(refOf), {
        quiet: true,
        onRefused: (ids) => {
          refused = ids;
        },
        onUndo: () => {
          back();
          unreadAgain();
        },
      });
      // Not possible in this mailbox (the reason is on screen): it stays where it was.
      if (!undo) {
        back();
        unreadAgain();
        return false;
      }
      if (refused.length > 0) {
        // One mailbox did it, another could not: those stay, and the line says how many went.
        session.set((s) => unhandle(s, refused));
        if (deed) uncount(refused);
        const again = threads.filter((t) => refused.includes(t._id) && t.labelKeys.includes(SYS.unread));
        if (again.length > 0) void actions.run("markUnread", again.map(refOf), { undo: false });
        dismissToast(`unavail:${name}`);
        say(partly(threads.length - refused.length, threads.length), undo);
      } else say(text, undo);
      return true;
    };

    return {
      undoLast: actions.undoLast,

      done: (t: ThreadLike, who: string) => away("archive", [t], `Done with ${who}`),
      trash: (t: ThreadLike) => away("trash", [t], "Moved to Trash"),
      spam: (t: ThreadLike) => away("spam", [t], "Reported as spam"),
      moveToInbox: (t: ThreadLike) => away("moveToInbox", [t], "Back in the inbox", null),

      archiveGroup: (g: AsideGroup<ThreadLike & AsideGroup["threads"][number]>) =>
        away("archive", g.threads, `Archived ${g.phrase}`, null),
      archiveAll: (threads: readonly ThreadLike[]) =>
        away("archive", threads, `Archived ${threads.length} conversations`, null),

      /** The same for what was picked in a list. */
      doneMany: (threads: readonly ThreadLike[]) =>
        away("archive", threads, `${howMany(threads.length)} archived`, null),
      trashMany: (threads: readonly ThreadLike[]) =>
        away("trash", threads, `${howMany(threads.length)} moved to Trash`, null),
      spamMany: (threads: readonly ThreadLike[]) =>
        away("spam", threads, `${howMany(threads.length)} reported as spam`, null),
      laterMany(threads: readonly ThreadLike[], until: number) {
        const back = leaveRun(
          threads.map((t) => t._id),
          null,
        );
        const undo = actions.snooze(threads.map(refOf), until, { quiet: true, onUndo: back });
        const words = `${howMany(threads.length)} ${threads.length === 1 ? "comes" : "come"} back`;
        say(`${words} ${onPhrase(until, Date.now(), timeZone)}`, undo);
      },
      /** Into the inbox again, from wherever it is. */
      async bringBack(
        threads: readonly (ThreadLike & { snoozedUntil?: number })[],
        from: "archive" | "trash" | "spam" | "snoozed",
      ) {
        if (from === "snoozed") return actions.unsnooze(threads);
        const name = from === "trash" ? "untrash" : from === "spam" ? "notSpam" : "moveToInbox";
        const undo = await actions.run(name, threads.map(refOf), { quiet: true });
        if (undo) say(`${howMany(threads.length)} back in the inbox`, undo);
      },
      async markMany(threads: readonly ThreadLike[], as: "star" | "unstar" | "markRead" | "markUnread") {
        const undo = await actions.run(as, threads.map(refOf), { quiet: true });
        const words = {
          star: "starred",
          unstar: "no longer starred",
          markRead: "read",
          markUnread: "unread",
        };
        if (undo) say(`${howMany(threads.length)} ${words[as]}`, undo);
      },
      labelMany: (threads: readonly ThreadLike[], labelId: string, accountId: string, add: boolean) =>
        actions.labelMany(threads.map(refOf), labelId, accountId, add),

      later(t: ThreadLike, who: string, until: number) {
        const back = leaveRun([t._id], "later");
        const undo = actions.snooze([refOf(t)], until, { quiet: true, onUndo: back });
        say(`${who} comes back ${onPhrase(until, Date.now(), timeZone)}`, undo);
      },

      remind(t: ThreadLike, who: string, at: number) {
        haptics.success();
        const threadId = t._id as Id<"threads">;
        setReminder({ threadId, at, condition: "if_no_reply" }).catch((e) =>
          complain(`remind:${t._id}`, errorText(e)),
        );
        say(`If ${who} has not replied, this comes back ${onPhrase(at, Date.now(), timeZone)}`, () => {
          haptics.tick();
          convex
            ?.query(api.mail.getThread, { threadId })
            .then((d) => {
              const timer = d?.timers.find((x) => x.kind === "reminder");
              return timer ? cancelReminder({ timerId: timer._id }) : null;
            })
            .then(() => say("No reminder"))
            .catch((e) => complain(`remind:${t._id}`, errorText(e)));
        });
      },

      async star(t: ThreadLike) {
        const on = t.labelKeys.includes(SYS.starred);
        const undo = await actions.run(on ? "unstar" : "star", [refOf(t)], { quiet: true });
        if (undo) say(on ? "Star removed" : "Starred", undo);
      },
      async unread(t: ThreadLike) {
        const undo = await actions.run("markUnread", [refOf(t)], { quiet: true });
        if (undo) say("Marked as unread", undo);
      },
      label: (t: ThreadLike, labelId: string, add: boolean) => actions.labelAction(refOf(t), labelId, add),

      unsubscribe(t: ThreadLike, method: "one_click_post" | "mailto") {
        actions.unsubscribe(refOf(t), method);
      },

      /** New mail from this address goes to Trash through a rule, which Settings shows and can delete. */
      async block(t: ThreadLike, sender: { email: string; name?: string }) {
        const email = sender.email.toLowerCase();
        const name = sender.name?.trim() || email;
        const back = leaveRun([t._id], "done");
        const unreadAgain = read([t]);
        const undoTrash = await actions.run("trash", [refOf(t)], { quiet: true });
        try {
          const saved = await saveRule({
            name: blockName(email),
            enabled: true,
            order: 0,
            rule: { match: "all", conds: [{ f: "from_email", eq: email }] },
            actions: [{ kind: "trash" }],
          });
          await setPref({ sender: email, blocked: true });
          say(`Mail from ${name} now goes to Trash`, () => {
            undoTrash?.();
            back();
            unreadAgain();
            Promise.all([
              saved?.ruleId ? removeRule({ ruleId: saved.ruleId }) : null,
              setPref({ sender: email, blocked: false }),
            ]).catch((e) => complain("block", errorText(e)));
          });
        } catch (e) {
          undoTrash?.();
          back();
          unreadAgain();
          complain("block", errorText(e));
        }
      },

      /**
       * Sends the letter for `key`; returns what holds it, or null when it is on its way. `t` is the conversation it
       * answers, which leaves the run at once and returns when the send is undone or fails.
       */
      send(
        key: string,
        opts: { thread?: ThreadLike; sendAt?: number; onGone?: () => void; onBack?: () => void } = {},
      ): Hold | null {
        const id = deviceId;
        if (!id) return { kind: "letter", sentence: "One moment, this device is still getting ready." };
        const letter = letters.complete(key);
        const who = letter ? (recipients([...letter.to, ...letter.cc]) ?? "nobody") : "";
        const line = `send:${newClientId()}`;
        const tell = (text: string, undo?: () => void, ms = 0) => {
          // Whatever was done since has the line, and its Undo is worth more than "Sent".
          if (shown === line) say(text, undo, { id: line, ms });
        };
        let back = () => {};
        let unreadAgain = () => {};
        let undo = () => {};
        const result = sendLetter(
          {
            replies,
            letters,
            start: (state, o) => startSend(state, { deviceId: id, undoSeconds, timeZone, quiet: true, ...o }),
          },
          key,
          {
            online,
            ...(opts.sendAt !== undefined && { sendAt: opts.sendAt }),
            onGone: () => {
              if (opts.thread) {
                back = leaveRun([opts.thread._id], "answered");
                unreadAgain = read([opts.thread]);
              }
              haptics.impact();
              opts.onGone?.();
            },
            onBack: () => {
              back();
              unreadAgain();
              opts.onBack?.();
            },
            onOpen: opts.onBack,
            onPhase: (p) => {
              if (p.kind === "sent") tell(`Sent to ${who}`, undefined, 3000);
              else if (p.kind === "queued") tell(`Sending to ${who}`, undefined, 4000);
              else if (p.kind === "scheduled" && p.later)
                tell(`Goes to ${who} ${untilPhrase(p.sendAt, Date.now(), timeZone)}`, () => undo(), UNDO_MS);
              else if (p.kind === "cancelled") tell("Not sent", undefined, 3000);
            },
          },
        );
        if (result.hold) {
          haptics.warning();
          return result.hold;
        }
        undo = result.undo;
        shown = line;
        say(opts.sendAt === undefined ? `Sending to ${who}` : `Scheduling for ${who}`, undo, {
          id: line,
          ms: 0,
        });
        return null;
      },

      openThread: (threadId: string) => router.push({ pathname: "/thread/[id]", params: { id: threadId } }),
    };
  }, [actions, online, timeZone, undoSeconds, setPref, saveRule, removeRule, setReminder, cancelReminder]);
}
export type FocusActions = ReturnType<typeof useFocusActions>;
