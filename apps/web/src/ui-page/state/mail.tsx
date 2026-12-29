// Everything the screens share: who is signed in, their accounts, Akatsuki's settings and memory, and what can be done
// to a conversation. One provider, so the live queries behind it run once.

import { markdownToHtml } from "@akatsuki/mail-model";
import {
  type Addr,
  type CommandLabel,
  firstNameOf,
  nameOf,
  type PastEvent,
  pastObject,
  pastTense,
} from "@akatsuki/pilot";
import { errorMessage, useToast } from "@akatsuki/ui";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef } from "react";
import { type UseMemory, useMemory } from "../../ai/memory.ts";
import { type UseAi, useAi } from "../../ai/useAi.ts";
import { useBackend } from "../../backend/context.tsx";
import type {
  IdentityView,
  LabelView,
  MailAccountView,
  MeView,
  Mutations,
  ThreadId,
  ThreadRow,
} from "../../backend/types.ts";
import type { LocalDraft } from "../../compose/model.ts";
import { type SendDeps, sendDraft, undoSend } from "../../compose/sendFlow.ts";
import { composer } from "../../compose/store.ts";
import { deviceId, uuidv7 } from "../../lib/ids.ts";
import { type BuildAction, type MailActions, useMailActions } from "../../mail/useMailActions.ts";
import { blockSender } from "../../senders/block.ts";
import { DONE } from "../kit/notices.tsx";
import { addEvent, type DayEvent, day, type PlaceOnPage, patchEvent, removeEvent, takeOut } from "./day.ts";
import { connectDesk, localDrafts, putBack, replies, takeDraft } from "./desk.ts";
import { useNow } from "./useNow.ts";

type Simple = "archived" | "trashed" | "spam" | "read" | "unread" | "starred" | "unstarred";
/** What was done, without the conversations it was done to. */
export type Did =
  | { kind: Simple }
  | { kind: "labelled"; label: string }
  | { kind: "blocked" }
  | { kind: "snoozed"; until: number }
  | { kind: "reminded"; at: number };

/** These leave the page as they are: a star does not deal with a letter. */
const STAYS: ReadonlySet<PastEvent["kind"]> = new Set([
  "read",
  "unread",
  "starred",
  "unstarred",
  "labelled",
  "reminded",
]);

export interface Mail {
  me: MeView;
  tz: string;
  now: number;
  accounts: readonly MailAccountView[];
  identities: readonly IdentityView[];
  labels: readonly LabelView[];
  /** Labels the person made, as the command line names them. */
  ownLabels: readonly CommandLabel[];
  myEmails: ReadonlySet<string>;
  ai: UseAi;
  mem: UseMemory;
  m: Mutations;
  actions: MailActions;
  /**
   * Does it, writes it on the page, and offers Undo there. Returns false when nothing could be done. A change the
   * page has no sentence for (`did` null) is said in a notice instead.
   */
  act(rows: readonly ThreadRow[], build: BuildAction, did: Did | null, options?: { say?: string }): boolean;
  snooze(rows: readonly ThreadRow[], until: number): void;
  /** Blocks each sender and moves the conversation to the trash. Undo takes back both. */
  block(list: readonly { row: ThreadRow; sender: Addr }[]): Promise<boolean>;
  /** The live block rules and preferences for one sender. */
  setBlocked(sender: string, blocked: boolean): Promise<void>;
  remind(row: ThreadRow, at: number, options?: { always?: boolean; note?: string }): void;
  /** Puts a label on by its name; a mailbox that does not have it yet gets it. */
  label(rows: readonly ThreadRow[], name: string): Promise<void>;
  /** Sends what is on the desk under `key`. */
  send(key: string, options: { row: ThreadRow | null; sendAt?: number }): Promise<void>;
  undoEvent(e: DayEvent): Promise<void>;
  /** Takes back the last thing done. False when there is nothing left to take back. */
  undoLast(): Promise<boolean>;
}

const Ctx = createContext<Mail | null>(null);
export function useMail(): Mail {
  const v = useContext(Ctx);
  if (!v) throw new Error("MailProvider is missing.");
  return v;
}

/** On the page the sentence itself says what was done. Everywhere else a notice does. */
const onPage = () => /^\/(home(\/|$)|$)/.test(window.location.pathname);

/** The page tells `useMail` where a conversation stands, so its sentence is rewritten there. */
export const standing: { current: (threadIds: readonly string[]) => PlaceOnPage } = { current: () => "also" };
/** Opens what came back (undo send, "Open draft"). Set by the shell. */
export const reopen: { current: (key: string, draft: LocalDraft) => void } = { current: () => {} };

/** Which reply a draft is: its conversation, or itself. */
export const keyOfDraft = (d: LocalDraft): string =>
  d.mode !== "new" && d.threadId ? d.threadId : `letter:${d.clientDraftId}`;

export function MailProvider({ me, children }: { me: MeView; children: ReactNode }) {
  const backend = useBackend();
  const m = backend.useMutations();
  const { toast, dismiss } = useToast();
  const accounts = backend.useAccounts();
  const identities = backend.useIdentities();
  const labels = backend.useLabels();
  const ai = useAi();
  const mem = useMemory(ai);
  const now = useNow();
  const tz = me.profile.timezone;
  const list = accounts ?? NONE_A;
  const actions = useMailActions({ accounts: list, labels: labels ?? NONE_L, onUndone: () => {} });

  useEffect(() => connectDesk(backend.worker), [backend.worker]);

  const myEmails = useMemo(
    () =>
      new Set([
        ...list.map((a) => a.email.toLowerCase()),
        ...(identities ?? []).map((i) => i.email.toLowerCase()),
      ]),
    [list, identities],
  );
  const ownLabels = useMemo(() => {
    const seen = new Map<string, CommandLabel>();
    for (const l of labels ?? [])
      if (l.kind !== "system" && !l.role && !seen.has(l.name.toLowerCase()))
        seen.set(l.name.toLowerCase(), { _id: l._id, name: l.name });
    return [...seen.values()];
  }, [labels]);

  const fail = useCallback((e: unknown) => toast({ title: errorMessage(e), tone: "error" }), [toast]);

  const record = useCallback(
    (rows: readonly ThreadRow[], did: Did, undo: DayEvent["undo"]) => {
      const object = pastObject(rows, myEmails);
      const e: DayEvent = {
        id: uuidv7(),
        at: Date.now(),
        event: { ...did, ...object } as PastEvent,
        place: standing.current(object.threadIds),
        seen: Object.fromEntries(rows.map((r) => [r._id, r.lastMessageAt])),
        undo,
        state: "done",
      };
      addEvent(e);
      return e;
    },
    [myEmails],
  );

  const undoEvent = useRef<(e: DayEvent) => Promise<void>>(async () => {});

  const tell = useCallback(
    (e: DayEvent, ms = 10_000) => {
      if (onPage()) return;
      toast({
        id: DONE,
        title: pastTense(e.event, { now: Date.now(), timeZone: tz }),
        durationMs: ms,
        action: { label: "Undo", onAction: () => void undoEvent.current(e) },
      });
    },
    [toast, tz],
  );

  const act = useCallback<Mail["act"]>(
    (rows, build, did, options = {}) => {
      if (rows.length === 0) return false;
      const gesture = actions.perform(rows, build, null);
      if (!gesture) return false;
      if (!did) {
        const undo = () => {
          for (const id of gesture.clientOpIds)
            m.undo({ clientOpId: uuidv7(), undoClientOpId: id }).catch(fail);
        };
        if (options.say)
          toast({
            id: DONE,
            title: options.say,
            durationMs: 8000,
            action: { label: "Undo", onAction: undo },
          });
        return true;
      }
      const e = record(rows, did, { kind: "ops", clientOpIds: gesture.clientOpIds });
      if (STAYS.has(did.kind)) toast(stayed(did, rows, () => void undoEvent.current(e)));
      else tell(e);
      return true;
    },
    [actions, record, toast, tell, m, fail],
  );

  const rules = backend.useRules();
  const rulesNow = useRef(rules ?? []);
  rulesNow.current = rules ?? [];
  const setBlocked = useCallback<Mail["setBlocked"]>(
    (sender, blocked) => blockSender(sender, blocked, { m, rules: rulesNow.current }),
    [m],
  );
  const block = useCallback<Mail["block"]>(
    async (list) => {
      const senders = [...new Set(list.map((x) => x.sender.email.toLowerCase()))];
      try {
        for (const s of senders) await setBlocked(s, true);
      } catch (e) {
        fail(e);
        return false;
      }
      const rows = list.map((x) => x.row);
      const gesture = actions.perform(rows, (a) => a.trash(), null);
      const e = record(
        rows,
        { kind: "blocked" },
        { kind: "block", senders, clientOpIds: gesture?.clientOpIds ?? [] },
      );
      // Who was blocked, not who wrote last in the conversation.
      const event: PastEvent = {
        kind: "blocked",
        threadIds: rows.map((r) => r._id),
        names: [...new Set(list.map((x) => nameOf(x.sender)))],
      };
      patchEvent(e.id, { event });
      tell({ ...e, event });
      return true;
    },
    [actions, record, setBlocked, tell, fail],
  );

  const snooze = useCallback<Mail["snooze"]>(
    (rows, until) => {
      // Its own toast has the id "undo", which the page leaves out: the sentence says it.
      const gesture = actions.snooze(rows, until, true, "");
      if (gesture)
        tell(record(rows, { kind: "snoozed", until }, { kind: "snooze", threadIds: gesture.threadIds }));
    },
    [actions, record, tell],
  );

  const label = useCallback<Mail["label"]>(
    async (rows, name) => {
      try {
        // One name, one label per mailbox.
        const ids = new Map<string, string>();
        for (const row of rows) {
          if (ids.has(row.accountId)) continue;
          const own = (labels ?? []).find(
            (l) => l.accountId === row.accountId && l.name.toLowerCase() === name.toLowerCase(),
          );
          ids.set(
            row.accountId,
            own?._id ??
              (await m.createLabel({ clientOpId: uuidv7(), accountId: row.accountId, name })).labelId,
          );
        }
        act(rows, (a, row) => a.addLabel(ids.get(row.accountId)!), { kind: "labelled", label: name });
      } catch (e) {
        fail(e);
      }
    },
    [labels, m, act, fail],
  );

  const remind = useCallback<Mail["remind"]>(
    (row, at, options = {}) => {
      m.setReminder({
        threadId: row._id,
        at,
        condition: options.always ? "always" : "if_no_reply",
        ...(options.note && { note: options.note }),
      }).then(() => {
        const did: Did = { kind: "reminded", at };
        const e = record([row], did, { kind: "reminder", threadIds: [row._id] });
        toast(stayed(did, [row], () => void undoEvent.current(e)));
      }, fail);
    },
    [m, record, toast, fail],
  );

  // ───────────── sending ─────────────

  const deps: SendDeps = {
    worker: backend.worker,
    mutations: m,
    fetchDraft: backend.fetchDraft,
    sendOutcome: backend.sendOutcome,
    toast,
    dismiss,
    local: localDrafts(),
    deviceId: deviceId(),
    html: markdownToHtml,
    reopen: (d) => {
      const key = keyOfDraft(d);
      if (!replies.restore(key)) replies.load(key, { text: d.body, author: "you" });
      putBack(key, d);
      reopen.current(key, d);
    },
    timezone: tz,
  };
  const depsRef = useRef(deps);
  depsRef.current = deps;
  const undoSeconds = me.profile.prefs.undoSendSeconds;

  const send = useCallback<Mail["send"]>(
    async (key, { row, sendAt }) => {
      const r = replies.get(key);
      const stance = r.stance;
      const id = uuidv7();
      // Said at once; the words leave when the last save has settled.
      const draftNow = takeDraft(key);
      replies.sent(key);
      const draft = await draftNow;
      if (!draft) return;
      const names = [...new Set([...draft.to, ...draft.cc, ...draft.bcc].map((a: Addr) => firstNameOf(a)))];
      const to = names.slice(0, 3);
      const base = { threadIds: row ? [row._id] : [], names: to };
      const event: PastEvent =
        sendAt !== undefined
          ? { ...base, kind: "scheduled", at: sendAt }
          : row && draft.mode !== "forward"
            ? { ...base, kind: "replied", stance }
            : { ...base, kind: "wrote", subject: draft.subject };
      const pending = sendDraft(
        draft,
        { undoSeconds, ...(sendAt !== undefined && { sendAt }) },
        depsRef.current,
      );
      const e: DayEvent = {
        id,
        at: Date.now(),
        event,
        place: row ? standing.current([row._id]) : "also",
        seen: row ? { [row._id]: row.lastMessageAt } : {},
        undo: { kind: "send", clientSendId: pending.clientSendId },
        state: sendAt !== undefined ? "scheduled" : "sending",
      };
      addEvent(e);
      // A new letter leads back to the page, which says it.
      if (row) tell(e, sendAt === undefined ? Math.max(4, undoSeconds) * 1000 : undefined);
      // Reading it was part of answering it.
      if (row && row.unreadCount > 0) actions.perform([row], (a) => a.markRead(), null);
    },
    [undoSeconds, actions, tell],
  );

  // What became of a send. It leaves the composer's list when it is over; only a confirmed one happened.
  const undoing = useRef(new Set<string>());
  useEffect(() => {
    const confirmed = new Set<string>();
    const eventOf = (clientSendId: string) =>
      day.get().find((e) => e.undo?.kind === "send" && e.undo.clientSendId === clientSendId);
    const offConfirm = composer.onSendConfirmed((s, state) => {
      confirmed.add(s.clientSendId);
      const e = eventOf(s.clientSendId);
      if (e && state === "sent") patchEvent(e.id, { state: "done", undo: null });
    });
    let before = new Set(composer.get().sends.map((s) => s.clientSendId));
    const off = composer.subscribe(() => {
      const after = new Set(composer.get().sends.map((s) => s.clientSendId));
      for (const id of before) {
        if (after.has(id) || undoing.current.has(id)) continue;
        const e = eventOf(id);
        if (!e) continue;
        if (confirmed.has(id)) patchEvent(e.id, { undo: null });
        else {
          // It did not go out. sendFlow says why; the reply is back where it was.
          removeEvent(e.id);
          const key = e.event.threadIds[0];
          if (key) replies.restore(key);
        }
      }
      before = after;
    });
    return () => {
      offConfirm();
      off();
    };
  }, []);

  undoEvent.current = async (e) => {
    const u = e.undo;
    if (!u) return;
    dismiss(DONE);
    if (u.kind === "send") {
      undoing.current.add(u.clientSendId);
      patchEvent(e.id, { undo: null });
      const stopped = await undoSend(u.clientSendId, depsRef.current);
      undoing.current.delete(u.clientSendId);
      if (stopped) removeEvent(e.id);
      else patchEvent(e.id, { state: "done" });
      return;
    }
    removeEvent(e.id);
    try {
      if (u.kind === "snooze")
        await m.unsnooze({ clientOpId: uuidv7(), threadIds: u.threadIds as ThreadId[] });
      else if (u.kind === "reminder") {
        const detail = await backend.fetchThread(u.threadIds[0] as ThreadId);
        await Promise.all(
          (detail?.timers ?? [])
            .filter((t) => t.kind === "reminder")
            .map((t) => m.cancelReminder({ timerId: t._id })),
        );
      } else if (u.kind === "block") {
        for (const s of u.senders) await setBlocked(s, false);
        await Promise.all(u.clientOpIds.map((id) => m.undo({ clientOpId: uuidv7(), undoClientOpId: id })));
      } else
        await Promise.all(u.clientOpIds.map((id) => m.undo({ clientOpId: uuidv7(), undoClientOpId: id })));
    } catch (err) {
      addEvent(e);
      fail(err);
    }
  };

  // A change the provider refused has already been rolled back; the page must not say that it happened.
  const failures = backend.useOpFailures();
  useEffect(() => {
    for (const f of failures ?? []) if (f.threadId) day.set((l) => takeOut(l, f.threadId as string));
  }, [failures]);

  const value = useMemo<Mail>(
    () => ({
      me,
      tz,
      now,
      accounts: list,
      identities: identities ?? NONE_I,
      labels: labels ?? NONE_L,
      ownLabels,
      myEmails,
      ai,
      mem,
      m,
      actions,
      act,
      snooze,
      block,
      setBlocked,
      remind,
      label,
      send,
      undoEvent: (e) => undoEvent.current(e),
      undoLast: async () => {
        const e = day.get().findLast((x) => x.undo !== null);
        if (!e) return false;
        await undoEvent.current(e);
        return true;
      },
    }),
    [
      me,
      tz,
      now,
      list,
      identities,
      labels,
      ownLabels,
      myEmails,
      ai,
      mem,
      m,
      actions,
      act,
      snooze,
      block,
      setBlocked,
      remind,
      label,
      send,
    ],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

const NONE_A: readonly MailAccountView[] = [];
const NONE_L: readonly LabelView[] = [];
const NONE_I: readonly IdentityView[] = [];

/** What is said about a change that leaves the sentence where it is. */
function stayed(did: Did, rows: readonly ThreadRow[], undo: () => void) {
  const what = rows.length === 1 ? "" : ` ${rows.length} conversations`;
  const title =
    did.kind === "labelled"
      ? `Labelled${what} ${did.label}.`
      : did.kind === "reminded"
        ? "It comes back if nobody answers."
        : did.kind === "starred"
          ? `Starred${what}.`
          : did.kind === "unstarred"
            ? `Star removed${what && ` from${what}`}.`
            : did.kind === "unread"
              ? `Marked${what} as unread.`
              : `Marked${what} as read.`;
  return { id: DONE, title, durationMs: 8000, action: { label: "Undo", onAction: undo } };
}
