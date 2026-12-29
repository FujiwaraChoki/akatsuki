// The hardware keyboard: which keys of the shared map this version answers, in its own words. Shell handles the ones
// that work everywhere; a conversation and the index handle the rest. The help lists exactly these.
export const KEYS: readonly { title: string; keys: readonly { id: string; does: string }[] }[] = [
  {
    title: "Everywhere",
    keys: [
      { id: "search.open", does: "Go to the line" },
      { id: "compose.new", does: "Write a new letter" },
      { id: "undo", does: "Take the last thing back" },
      { id: "nav.back", does: "Close, or go back" },
      { id: "settings.open", does: "Settings" },
      { id: "help.shortcuts", does: "This page" },
    ],
  },
  {
    title: "On a conversation",
    keys: [
      { id: "thread.reply", does: "Go into the letter" },
      { id: "thread.archive", does: "Archive it" },
      { id: "thread.snooze", does: "Later" },
      { id: "thread.remind", does: "Remind me if nobody answers" },
      { id: "thread.star", does: "Star it, or take the star away" },
      { id: "thread.toggleRead", does: "Mark it as unread" },
      { id: "thread.label", does: "Labels" },
      { id: "thread.move", does: "Move it to a folder" },
      { id: "thread.forward", does: "Forward it" },
      { id: "thread.trash", does: "Move it to the trash" },
      { id: "thread.spam", does: "Report it as spam" },
    ],
  },
  {
    title: "While you write",
    keys: [
      { id: "compose.send", does: "Send it" },
      { id: "compose.sendLater", does: "Send it later" },
      { id: "compose.discard", does: "Throw a new letter away" },
      { id: "compose.close", does: "Stop writing" },
    ],
  },
  {
    title: "Go to",
    keys: [
      { id: "go.home", does: "Today" },
      { id: "go.inbox", does: "Inbox" },
      { id: "go.starred", does: "Starred" },
      { id: "go.snoozed", does: "Later" },
      { id: "sends.scheduled", does: "Scheduled" },
      { id: "go.drafts", does: "Drafts" },
      { id: "go.sent", does: "Sent" },
      { id: "go.all", does: "All mail" },
      { id: "go.spam", does: "Spam" },
      { id: "go.trash", does: "Trash" },
    ],
  },
];

/** The place of the index a "go to" key opens. */
export const GO_PLACES: Readonly<Record<string, string>> = {
  "go.inbox": "inbox",
  "go.starred": "starred",
  "go.snoozed": "snoozed",
  "sends.scheduled": "scheduled",
  "go.drafts": "drafts",
  "go.sent": "sent",
  "go.all": "all",
  "go.spam": "spam",
  "go.trash": "trash",
};
