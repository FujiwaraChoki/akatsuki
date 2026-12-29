// The places of the index: what each is called, where it is, which rows are in it, and what is said when none are.
import type { MailboxView } from "../../app/routes.ts";
import { formatRoute, labelKeyOfView } from "../../app/routes.ts";
import type { LabelView } from "../../backend/types.ts";

export interface Place {
  id: string;
  name: string;
  view: MailboxView;
  /** Rows by label, by search, or the two lists of what comes by itself. */
  rows: { labelKey: string } | { q: string } | "timed";
  empty: string;
}

const sys = (name: Extract<MailboxView, { kind: "sys" }>["name"], title: string, empty: string): Place => {
  const view: MailboxView = { kind: "sys", name };
  return { id: name, name: title, view, rows: { labelKey: labelKeyOfView(view)! }, empty };
};

export const PLACES: readonly Place[] = [
  {
    id: "inbox",
    name: "Inbox",
    view: { kind: "inbox" },
    rows: { labelKey: "sys:inbox" },
    empty: "Your inbox is empty.",
  },
  sys("starred", "Starred", "Nothing is starred. Press S on a conversation to find it here."),
  sys("snoozed", "Later", "Nothing is waiting. What you put off with Later stands here until it comes back."),
  {
    id: "scheduled",
    name: "Scheduled",
    view: { kind: "reminders" },
    rows: "timed",
    empty: "Nothing is on its way. Letters you send later and reminders stand here.",
  },
  sys("drafts", "Drafts", "No drafts. A letter you begin and leave stands here."),
  sys("sent", "Sent", "You have not sent anything yet."),
  {
    // The archive is everything that is nowhere else; the shared routes have no address of its own for it.
    id: "archive",
    name: "Archive",
    view: { kind: "sys", name: "all" },
    rows: { q: "in:archive" },
    empty: "Nothing is archived yet. What you are done with goes here.",
  },
  sys("all", "Everything", "No mail has arrived yet."),
  sys("spam", "Spam", "No spam."),
  sys("trash", "Trash", "The trash is empty."),
];

export const labelPlace = (l: Pick<LabelView, "_id" | "name" | "labelKey">): Place => ({
  id: `label:${l._id}`,
  name: l.name,
  view: { kind: "label", labelId: l._id },
  rows: { labelKey: l.labelKey },
  empty: `Nothing is labelled ${l.name} yet.`,
});

/** Where a view with its query (`?place=archive`) is. */
export function placeOf(view: MailboxView, search: string, labels: readonly LabelView[] | undefined): Place {
  if (view.kind === "label") {
    const l = labels?.find((x) => x._id === view.labelId);
    return labelPlace(
      l ?? { _id: view.labelId as LabelView["_id"], name: "Label", labelKey: `l:${view.labelId}` },
    );
  }
  if (view.kind === "sys" && view.name === "all" && new URLSearchParams(search).get("place") === "archive")
    return PLACES.find((p) => p.id === "archive")!;
  const id = view.kind === "sys" ? view.name : view.kind === "reminders" ? "scheduled" : "inbox";
  return PLACES.find((p) => p.id === id)!;
}

export function pathOf(place: Place, at: { accountId?: string | undefined; threadId?: string } = {}): string {
  const path = formatRoute({
    name: "mail",
    view: place.view,
    ...(at.threadId && { threadId: at.threadId }),
    ...(at.accountId && { accountId: at.accountId }),
  });
  if (place.id !== "archive") return path;
  return `${path}${path.includes("?") ? "&" : "?"}place=archive`;
}
