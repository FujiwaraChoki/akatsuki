// The places mail can be in. Two of them have no address of their own in the shared routes (app/routes.ts), so they
// live at the search that means them: `in:archive`, which every interface understands, and `in:scheduled`.
import { untilPhrase } from "@akatsuki/pilot";
import type { MailboxView, SysViewName } from "../../app/routes.ts";
import { formatRoute, labelKeyOfView } from "../../app/routes.ts";
import type { LabelView } from "../../backend/types.ts";
import { ownLabels } from "../data/mailbox.tsx";

export type Source =
  | { kind: "list"; labelKey: string }
  | { kind: "search"; q: string }
  | { kind: "reminders" }
  | { kind: "scheduled" };

export interface Place {
  id: string;
  name: string;
  path: string;
  source: Source;
  /** Said when there is nothing in it. */
  empty: string;
}

const NAMES: Record<SysViewName | "home" | "inbox" | "reminders", string> = {
  home: "Your run",
  inbox: "Inbox",
  starred: "Starred",
  snoozed: "Later",
  reminders: "Reminders",
  drafts: "Drafts",
  sent: "Sent",
  all: "All mail",
  spam: "Spam",
  trash: "Trash",
};
const EMPTY: Record<SysViewName | "inbox" | "reminders", string> = {
  inbox: "Your inbox is empty.",
  starred: "Nothing is starred. Press S on a conversation to keep it here.",
  snoozed: "Nothing is put off. What you do later waits here until its time.",
  reminders: "No reminders. Ask for one when an answer matters, and it comes back if nobody writes.",
  drafts: "No drafts. What you start and leave is kept here.",
  sent: "You have not sent anything yet.",
  all: "There is no mail yet. The newest comes first while your mailbox is read.",
  spam: "No spam.",
  trash: "The trash is empty.",
};

const viewPlace = (view: MailboxView): Place => {
  const id = view.kind === "sys" ? view.name : (view.kind as "inbox" | "reminders");
  const labelKey = labelKeyOfView(view);
  return {
    id,
    name: NAMES[id],
    path: formatRoute({ name: "mail", view }),
    source: labelKey ? { kind: "list", labelKey } : { kind: "reminders" },
    empty: EMPTY[id],
  };
};
const at = (q: string) => `/search?q=${encodeURIComponent(q)}`;
const sys = (name: SysViewName) => viewPlace({ kind: "sys", name });

export const ARCHIVE: Place = {
  id: "archive",
  name: "Archive",
  path: at("in:archive"),
  source: { kind: "search", q: "in:archive" },
  empty: "Nothing is archived yet. What is done goes here.",
};
export const SCHEDULED: Place = {
  id: "scheduled",
  name: "Scheduled",
  path: at("in:scheduled"),
  source: { kind: "scheduled" },
  empty: "Nothing is scheduled. Choose Send later beside Send.",
};
export const PLACES: readonly Place[] = [
  viewPlace({ kind: "inbox" }),
  sys("starred"),
  sys("snoozed"),
  viewPlace({ kind: "reminders" }),
  sys("drafts"),
  SCHEDULED,
  sys("sent"),
  ARCHIVE,
  sys("all"),
  sys("spam"),
  sys("trash"),
];

export function labelPlace(l: Pick<LabelView, "_id" | "name" | "labelKey">): Place {
  return {
    id: l._id,
    name: l.name,
    path: formatRoute({ name: "mail", view: { kind: "label", labelId: l._id } }),
    source: { kind: "list", labelKey: l.labelKey },
    empty: `Nothing is labelled ${l.name}.`,
  };
}

export function placeOf(view: MailboxView, labels: readonly LabelView[]): Place {
  if (view.kind !== "label") return viewPlace(view);
  const l = labels.find((x) => x._id === view.labelId);
  return labelPlace(l ?? { _id: view.labelId as never, name: "Label", labelKey: `l:${view.labelId}` });
}

/** What the page is called; labels carry their own names. */
export function placeName(view: MailboxView, labels: readonly LabelView[]): string {
  return view.kind === "home" ? NAMES.home : placeOf(view, labels).name;
}

export const labelPlaces = (labels: readonly LabelView[]): Place[] => ownLabels(labels).map(labelPlace);

/** "Comes back on Monday." */
export const comesBack = (until: number, now: number, tz: string) => untilPhrase(until, now, tz);

/** Whose mail: the word for the account a person gave, else what stands before the @. */
export const accountName = (a: { displayName?: string; email: string }) =>
  a.displayName?.trim() || a.email.split("@")[1] || a.email;
