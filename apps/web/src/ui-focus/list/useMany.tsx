// What can be done with several conversations at once, or with the one under the keyboard. Every verb acts at once,
// says what it did, and comes back with Undo (mail/useMailActions).
import { capitalize, countOf, nameOf, onPhrase, personOf } from "@akatsuki/pilot";
import { type ReactNode, useState } from "react";
import type { ThreadRow } from "../../backend/types.ts";
import type { BuildAction } from "../../mail/useMailActions.ts";
import { ownLabels, useMailbox } from "../data/mailbox.tsx";
import { useRun } from "../data/run.ts";
import type { Deed } from "../data/stores.ts";
import type { KeyHandlers } from "../kit/keys.tsx";
import type { Anchor, MenuEntry } from "../kit/Layer.tsx";
import { Picker, type PickOption } from "../kit/Picker.tsx";
import { TimePicker } from "../kit/TimePicker.tsx";

type Asking = "later" | "label" | "move";

export interface Many {
  keys: KeyHandlers;
  archive: (() => void) | null;
  /** Archives these, whatever the verbs act on. */
  done: (rows: readonly ThreadRow[]) => void;
  toInbox: (() => void) | null;
  ask: (what: Asking, at: Anchor, rows?: readonly ThreadRow[]) => void;
  read: () => void;
  menu: (at: () => Anchor) => MenuEntry[];
  layers: ReactNode;
}

/** `rows`: what the verbs act on now. `onLeft`: they were dealt with, so the selection ends. */
export function useMany(rows: readonly ThreadRow[], anchor: () => Anchor, onLeft: () => void): Many {
  const { actions, tz, labels, myEmails, toast } = useMailbox();
  const run = useRun();
  const [asked, setAsked] = useState<{ what: Asking; at: Anchor; rows: readonly ThreadRow[] } | null>(null);
  const has = (key: string) => (r: ThreadRow) => r.labelKeys.includes(key);
  const what = (some: readonly ThreadRow[]) =>
    some.length === 1
      ? `the conversation with ${nameOf(personOf(some[0]!, myEmails))}`
      : countOf(some.length, "conversation", "conversations");
  const unread = rows.some(has("sys:unread"));
  const starred = rows.length > 0 && rows.every(has("sys:starred"));
  const inTrash = rows.length > 0 && rows.every(has("sys:trash"));
  const inSpam = rows.length > 0 && rows.every(has("sys:spam"));
  const inbox = rows.some(has("sys:inbox"));

  const go = (some: readonly ThreadRow[], build: BuildAction, says: string, deed?: Deed) => {
    if (some.length === 0) return;
    if (!actions.perform(some, build, () => says)) return;
    if (!deed) return;
    run.done(
      some.map((r) => r._id),
      deed,
    );
    onLeft();
  };
  const done = (some: readonly ThreadRow[]) => {
    const here = some.filter(has("sys:inbox"));
    if (here.length === 0) return toast({ title: "This is archived already", durationMs: 2500 });
    go(here, (a) => a.archive(), `Archived ${what(here)}`, "archived");
  };
  const toInbox = () =>
    go(
      rows,
      (a) => (inTrash ? a.untrash() : inSpam ? a.notSpam() : a.moveToInbox()),
      `Moved ${what(rows)} to the inbox`,
      "read",
    );
  const read = () =>
    go(rows, (a) => (unread ? a.markRead() : a.markUnread()), unread ? "Marked as read" : "Marked as unread");
  const star = () => go(rows, (a) => a.toggleStar(starred), starred ? "Star removed" : "Starred");
  const trash = () => go(rows, (a) => a.trash(), `Moved ${what(rows)} to Trash`, "removed");
  const spam = () => go(rows, (a) => a.spam(), `Moved ${what(rows)} to Spam`, "removed");
  const ask = (which: Asking, at: Anchor, some: readonly ThreadRow[] = rows) =>
    some.length > 0 && setAsked({ what: which, at, rows: some });

  const some = rows.length > 0;
  const accounts = new Set((asked?.rows ?? rows).map((r) => r.accountId));
  const only = accounts.size === 1 ? [...accounts][0] : null;
  const own = ownLabels(labels).filter((l) => l.accountId === only);
  const folders = own.filter((l) => l.exclusive);
  const canLabel = own.some((l) => !l.exclusive);
  const canArchive = inbox && !inTrash && !inSpam;

  const keys: KeyHandlers = {
    "thread.archive": some && canArchive && (() => done(rows)),
    "thread.moveToInbox": some && !inbox && toInbox,
    "thread.snooze": some && !inTrash && !inSpam && (() => ask("later", anchor())),
    "thread.star": some && star,
    "thread.toggleRead": some && read,
    "thread.label": some && canLabel && (() => ask("label", anchor())),
    "thread.move": some && folders.length > 0 && (() => ask("move", anchor())),
    "thread.trash": some && !inTrash && trash,
    "thread.spam": some && !inSpam && spam,
  };

  const labelOptions = (q: string): PickOption[] =>
    own
      .filter((l) => !l.exclusive && l.name.toLowerCase().includes(q.trim().toLowerCase()))
      .map((l) => {
        const at = asked?.rows ?? [];
        const on = at.length > 0 && at.every(has(l.labelKey));
        return {
          id: l._id,
          label: l.name,
          checked: on,
          onPick: () =>
            go(
              at,
              (a) => (on ? a.removeLabel(l._id) : a.addLabel(l._id)),
              on ? `Removed the label ${l.name}` : `Labelled ${what(at)} ${l.name}`,
            ),
        };
      });

  const layers = (
    <>
      <TimePicker
        open={asked?.what === "later"}
        onClose={() => setAsked(null)}
        anchor={asked?.at}
        label="When it comes back"
        tz={tz}
        onPick={(until) => {
          const at = asked?.rows ?? [];
          const when = onPhrase(until, Date.now(), tz);
          actions.snooze(
            at,
            until,
            true,
            `${capitalize(what(at))} ${at.length === 1 ? "comes" : "come"} back ${when}`,
          );
          run.done(
            at.map((r) => r._id),
            "later",
          );
          onLeft();
        }}
      />
      <Picker
        open={asked?.what === "label"}
        onClose={() => setAsked(null)}
        anchor={asked?.at}
        label="Label"
        placeholder="Find a label"
        options={labelOptions}
        empty={() => "No label has that name."}
      />
      <Picker
        open={asked?.what === "move"}
        onClose={() => setAsked(null)}
        anchor={asked?.at}
        label="Move to a folder"
        placeholder="Find a folder"
        options={(q) =>
          folders
            .filter((f) => f.name.toLowerCase().includes(q.trim().toLowerCase()))
            .map((f) => ({
              id: f._id,
              label: f.name,
              onPick: () => {
                const at = asked?.rows ?? [];
                go(at, (a) => a.moveTo(f.labelKey), `Moved ${what(at)} to ${f.name}`, "removed");
              },
            }))
        }
        empty={() => "No folder has that name."}
      />
    </>
  );
  const menu = (at: () => Anchor): MenuEntry[] => [
    { label: unread ? "Mark as read" : "Mark as unread", shortcut: "thread.toggleRead", onSelect: read },
    { label: starred ? "Remove the star" : "Star", shortcut: "thread.star", onSelect: star },
    ...(canLabel ? [{ label: "Label", shortcut: "thread.label", onSelect: () => ask("label", at()) }] : []),
    ...(folders.length > 0
      ? [{ label: "Move to a folder", shortcut: "thread.move", onSelect: () => ask("move", at()) }]
      : []),
    "rule",
    ...(inSpam ? [] : [{ label: "Report as spam", shortcut: "thread.spam", onSelect: spam }]),
    ...(inTrash ? [] : [{ label: "Move to Trash", shortcut: "thread.trash", onSelect: trash }]),
  ];
  return {
    keys,
    archive: canArchive ? () => done(rows) : null,
    done,
    toInbox: inbox ? null : toInbox,
    ask,
    read,
    menu,
    layers,
  };
}
