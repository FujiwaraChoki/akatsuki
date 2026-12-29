// What you can do with a conversation besides answering it. Every verb acts at once, says what it did in the undo
// line, and tells the screen when the conversation is dealt with (`onLeave`), so the next one can rise.
import { firstNameOf, onPhrase, personOf, untilPhrase } from "@akatsuki/pilot";
import { errorMessage } from "@akatsuki/ui";
import { type ReactNode, useRef, useState } from "react";
import { useSyncOrigin } from "../../backend/context.tsx";
import type { ThreadDetail, ThreadRow } from "../../backend/types.ts";
import { fullDate } from "../../lib/format.ts";
import { uuidv7 } from "../../lib/ids.ts";
import { openOriginalTab, originalPage } from "../../mail/original.ts";
import { blockSender } from "../../senders/block.ts";
import { unsubscribePlan } from "../../senders/extension.tsx";
import { ownLabels, useMailbox } from "../data/mailbox.tsx";
import type { Deed } from "../data/stores.ts";
import { Button, TextAction } from "../kit/controls.tsx";
import { type KeyHandlers, useKeys } from "../kit/keys.tsx";
import { type Anchor, Dialog, type MenuEntry } from "../kit/Layer.tsx";
import { Picker, type PickOption } from "../kit/Picker.tsx";
import { TimePicker } from "../kit/TimePicker.tsx";
import type { Way } from "./motion.ts";

export type Open = "later" | "remind" | "label" | "move" | "block" | "unsubscribe";

export interface Verbs {
  done: () => void;
  later: (anchor?: Anchor) => void;
  menu: () => MenuEntry[];
  /** Pickers and questions; render it once. */
  layers: ReactNode;
}

export function useVerbs({
  row,
  detail,
  onLeave,
  showImages,
  forward,
  anchor,
}: {
  row: ThreadRow;
  detail: ThreadDetail | null;
  /** The conversation left the inbox (or the place it was opened from). */
  onLeave: (way: Way, deed: Deed) => void;
  showImages: boolean;
  forward: () => void;
  /** Where a picker hangs: "Later" under its own word, everything from the menu under the menu. */
  anchor: (what: Open) => Element | null;
}): Verbs {
  const mb = useMailbox();
  const { actions, tz, labels, backend, m, toast, myEmails, prefs } = mb;
  const syncOrigin = useSyncOrigin();
  const rules = backend.useRules() ?? [];
  const latestRules = useRef(rules);
  latestRules.current = rules;
  const [open, setOpen] = useState<{ what: Open; at: Anchor } | null>(null);
  const close = () => setOpen(null);
  const ask = (what: Open, at: Anchor = anchor(what)) => setOpen({ what, at });
  const rows = [row];
  const has = (key: string) => row.labelKeys.includes(key);
  const inbox = has("sys:inbox");
  const starred = has("sys:starred");
  const unread = has("sys:unread");
  const trash = has("sys:trash");
  const spam = has("sys:spam");
  const last = detail?.messages.findLast((x) => !x.isDraft && !x.isOutbound);
  const person = personOf(row, myEmails);
  const name = firstNameOf(person);
  const sender = (last?.from ?? person)?.email.toLowerCase() ?? null;
  const conversation = `the conversation with ${name}`;
  /** It came through a list, so there is something to leave. */
  const listed = !!last && !!(last.listId || mb.loader.cache.peek(last._id)?.headers.listUnsubscribe);
  const reminder = detail?.timers.find((t) => t.kind === "reminder");

  /** Performs, and leaves only when something was performed. */
  const go = (result: unknown, way: Way, deed: Deed) => {
    if (result) onLeave(way, deed);
  };
  const done = () => {
    if (!inbox) return;
    if (!actions.available("archive", rows))
      return go(
        actions.perform(rows, (a) => a.archive(), null),
        "done",
        "archived",
      );
    // The copy of the page is taken before anything changes.
    onLeave("done", "archived");
    actions.perform(
      rows,
      (a) => a.archive(),
      () => `Archived ${conversation}`,
    );
  };
  const later = (at?: Anchor) => ask("later", at);
  const star = () =>
    actions.perform(
      rows,
      (a) => a.toggleStar(starred),
      () => (starred ? "Star removed" : "Starred"),
    );
  const remove = () => {
    onLeave("done", "removed");
    actions.perform(
      rows,
      (a) => a.trash(),
      () => `Moved ${conversation} to Trash`,
    );
  };
  const junk = () => {
    onLeave("done", "removed");
    actions.perform(
      rows,
      (a) => a.spam(),
      () => `Moved ${conversation} to Spam`,
    );
  };
  const toInbox = () => {
    onLeave("back", "read");
    actions.perform(
      rows,
      (a) => (trash ? a.untrash() : spam ? a.notSpam() : a.moveToInbox()),
      () => `${name} is back in your inbox`,
    );
  };
  const markUnread = () => {
    onLeave("next", "read");
    actions.perform(
      rows,
      (a) => a.markUnread(),
      () => "Marked as unread",
    );
  };
  const original = () => {
    const body = last && mb.loader.cache.peek(last._id);
    if (!last || !body) return toast({ title: "This message has not loaded yet" });
    openOriginalTab(
      originalPage({
        subject: last.subject,
        meta: last,
        body,
        date: fullDate(last.date, tz),
        showImages: showImages || prefs.remoteImages === "proxy",
        syncOrigin,
      }),
    );
  };

  const canArchive = inbox && !trash && !spam;
  const keys: KeyHandlers = {
    "thread.archive": canArchive && done,
    "thread.moveToInbox": !inbox && toInbox,
    "thread.snooze": !trash && !spam && (() => later()),
    "thread.remind": () => ask("remind"),
    "thread.trash": !trash && remove,
    "thread.spam": !spam && junk,
    "thread.star": star,
    "thread.toggleRead": () =>
      unread
        ? actions.perform(
            rows,
            (a) => a.markRead(),
            () => "Marked as read",
          )
        : markUnread(),
    "thread.label": () => ask("label"),
    "thread.move": actions.isFolder(row.accountId) && (() => ask("move")),
    "thread.unsubscribe": listed && (() => ask("unsubscribe")),
    "thread.openOriginal": original,
    "thread.forward": forward,
  };
  useKeys(keys);

  const own = ownLabels(labels).filter((l) => l.accountId === row.accountId);
  const folders = own.filter((l) => l.exclusive);
  const tags = own.filter((l) => !l.exclusive);
  const labelOptions = (q: string): PickOption[] => {
    const typed = q.trim();
    const near = tags
      .filter((l) => l.name.toLowerCase().includes(typed.toLowerCase()))
      .map((l) => {
        const on = has(l.labelKey);
        return {
          id: l._id,
          label: l.name,
          checked: on,
          onPick: () =>
            void actions.perform(
              rows,
              (a) => (on ? a.removeLabel(l._id) : a.addLabel(l._id)),
              () => (on ? `Removed the label ${l.name}` : `Labelled ${l.name}`),
            ),
        };
      });
    if (!typed || tags.some((l) => l.name.toLowerCase() === typed.toLowerCase())) return near;
    return [
      ...near,
      {
        id: "new",
        label: `Make a label “${typed}”`,
        onPick: () =>
          void m
            .createLabel({ clientOpId: uuidv7(), accountId: row.accountId, name: typed })
            .then(({ labelId }) =>
              actions.perform(
                rows,
                (a) => a.addLabel(labelId),
                () => `Labelled ${typed}`,
              ),
            )
            .catch((e) => toast({ title: errorMessage(e), tone: "error" })),
      },
    ];
  };

  const plan =
    open?.what === "unsubscribe"
      ? unsubscribePlan(last ? mb.loader.cache.peek(last._id) : undefined, {
          email: sender ?? undefined,
          listId: last?.listId,
        })
      : null;
  const from = last?.from?.name ?? sender ?? "this sender";
  const unsubscribe = (andArchive: boolean) => {
    close();
    if (!plan) return;
    if (plan.method === "link") window.open(plan.url, "_blank", "noopener,noreferrer");
    else
      void m
        .apply({
          clientOpId: uuidv7(),
          threadIds: [row._id],
          action: { kind: "unsubscribe", method: plan.method },
        })
        .then(() => toast({ title: `Asked ${from} to take you off the list` }))
        .catch((e) => toast({ title: errorMessage(e), tone: "error" }));
    if (andArchive && canArchive) done();
  };
  const block = (who: string) => {
    close();
    void blockSender(who, true, { m, rules }).then(
      () =>
        toast({
          title: `New mail from ${who.replace(/^@/, "")} goes to Trash`,
          durationMs: 10_000,
          action: {
            label: "Undo",
            shortcut: "undo",
            onAction: () => void blockSender(who, false, { m, rules: latestRules.current }),
          },
        }),
      (e) => toast({ title: errorMessage(e), tone: "error" }),
    );
  };

  const entries = (): MenuEntry[] => [
    { label: starred ? "Remove the star" : "Star", shortcut: "thread.star", onSelect: star },
    ...(tags.length > 0 || !actions.isFolder(row.accountId)
      ? [{ label: "Label", shortcut: "thread.label", onSelect: () => ask("label") }]
      : []),
    ...(folders.length > 0
      ? [{ label: "Move to a folder", shortcut: "thread.move", onSelect: () => ask("move") }]
      : []),
    reminder
      ? {
          label: "Remove the reminder",
          hint: untilPhrase(reminder.fireAt, Date.now(), tz),
          onSelect: () =>
            void m.cancelReminder({ timerId: reminder._id }).then(() => toast({ title: "Reminder removed" })),
        }
      : { label: "Remind me if nobody answers", shortcut: "thread.remind", onSelect: () => ask("remind") },
    { label: "Mark as unread", shortcut: "thread.toggleRead", onSelect: markUnread, disabled: unread },
    { label: "Forward", shortcut: "thread.forward", onSelect: forward },
    { label: "Open the original", shortcut: "thread.openOriginal", onSelect: original },
    "rule",
    ...(inbox ? [] : [{ label: "Move to the inbox", shortcut: "thread.moveToInbox", onSelect: toInbox }]),
    ...(listed
      ? [{ label: "Unsubscribe", shortcut: "thread.unsubscribe", onSelect: () => ask("unsubscribe") }]
      : []),
    ...(sender ? [{ label: `Block ${name}`, onSelect: () => ask("block") }] : []),
    ...(spam ? [] : [{ label: "Report as spam", shortcut: "thread.spam", onSelect: junk }]),
    ...(trash ? [] : [{ label: "Move to Trash", shortcut: "thread.trash", onSelect: remove }]),
  ];

  const domain = sender ? sender.slice(sender.indexOf("@")) : "";
  const layers = (
    <>
      <TimePicker
        open={open?.what === "later"}
        onClose={close}
        anchor={open?.at}
        align="end"
        label="When it comes back"
        tz={tz}
        onPick={(until) => {
          onLeave("later", "later");
          actions.snooze(rows, until, true, `${name} comes back ${onPhrase(until, Date.now(), tz)}`);
        }}
      />
      <TimePicker
        open={open?.what === "remind"}
        onClose={close}
        anchor={open?.at}
        align="end"
        label="When to remind you if nobody answers"
        tz={tz}
        onPick={(at) =>
          void m.setReminder({ threadId: row._id, at, condition: "if_no_reply" }).then(
            () => toast({ title: `Comes back ${onPhrase(at, Date.now(), tz)} if nobody answers` }),
            (e) => toast({ title: errorMessage(e), tone: "error" }),
          )
        }
      />
      <Picker
        open={open?.what === "label"}
        onClose={close}
        anchor={open?.at}
        align="end"
        label="Labels"
        placeholder="Find or make a label"
        keepOpen
        options={labelOptions}
        empty={() => "Type a name to make your first label."}
      />
      <Picker
        open={open?.what === "move"}
        onClose={close}
        anchor={open?.at}
        align="end"
        label="Move to a folder"
        placeholder="Find a folder"
        options={(q) =>
          folders
            .filter((f) => f.name.toLowerCase().includes(q.trim().toLowerCase()))
            .map((f) => ({
              id: f._id,
              label: f.name,
              onPick: () => {
                onLeave("done", "removed");
                actions.perform(
                  rows,
                  (a) => a.moveTo(f.labelKey),
                  () => `Moved ${conversation} to ${f.name}`,
                );
              },
            }))
        }
        empty={() => "No folder has that name."}
      />
      <Dialog
        open={open?.what === "block"}
        onClose={close}
        title={`Block ${from}?`}
        actions={
          <>
            <TextAction onClick={close}>Cancel</TextAction>
            {!COMMON.has(domain) && (
              <TextAction onClick={() => block(domain)}>Block all of {domain}</TextAction>
            )}
            <Button quiet data-autofocus onClick={() => sender && block(sender)}>
              Block
            </Button>
          </>
        }
      >
        <p className="fo-dialog__text">New mail from {sender} goes straight to Trash. Nobody is told.</p>
      </Dialog>
      <Dialog
        open={open?.what === "unsubscribe"}
        onClose={close}
        title={`Unsubscribe from ${from}?`}
        actions={
          <>
            <TextAction onClick={close}>Cancel</TextAction>
            {plan ? (
              <>
                {canArchive && <TextAction onClick={() => unsubscribe(false)}>Only unsubscribe</TextAction>}
                <Button quiet data-autofocus onClick={() => unsubscribe(true)}>
                  {canArchive ? "Unsubscribe and archive" : "Unsubscribe"}
                </Button>
              </>
            ) : (
              <Button quiet data-autofocus onClick={() => ask("block", null)}>
                Block the sender
              </Button>
            )}
          </>
        }
      >
        <p className="fo-dialog__text">
          {plan
            ? plan.label
            : "This message has no way to unsubscribe. You can block the sender: new mail then goes to Trash."}
        </p>
      </Dialog>
    </>
  );
  return { done, later, menu: entries, layers };
}

/** Mail providers: nobody means to block everyone there. */
const COMMON = new Set([
  "@gmail.com",
  "@outlook.com",
  "@hotmail.com",
  "@icloud.com",
  "@yahoo.com",
  "@proton.me",
  "@gmx.ch",
  "@bluewin.ch",
]);
