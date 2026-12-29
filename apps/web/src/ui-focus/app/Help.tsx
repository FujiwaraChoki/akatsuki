// Every key that does something right now, and nothing else.
import { useState } from "react";
import { activeKeys, Key, useKeys } from "../kit/keys.tsx";
import { Dialog } from "../kit/Layer.tsx";

const GROUPS: { title: string; keys: [id: string, says: string][] }[] = [
  {
    title: "Moving on",
    keys: [
      ["compose.send", "Send"],
      ["thread.snooze", "Later"],
      ["thread.archive", "Done, without an answer"],
      ["key:ArrowRight", "Next person"],
      ["key:ArrowLeft", "Person before"],
      ["undo", "Undo"],
    ],
  },
  {
    title: "The list",
    keys: [
      ["nav.next", "Next line"],
      ["nav.prev", "Line before"],
      ["nav.open", "Open it"],
      ["select.toggle", "Pick it"],
      ["select.extendDown", "Pick the next one too"],
      ["select.all", "Pick all"],
      ["thread.moveToInbox", "Back to the inbox"],
    ],
  },
  {
    title: "The answer",
    keys: [
      ["key:1", "First answer"],
      ["key:2", "Second answer"],
      ["key:3", "Third answer"],
      ["compose.aiWrite", "Say what to change"],
      ["compose.dictate", "Say it aloud"],
      ["thread.reply", "Into the text"],
      ["thread.replyAll", "Answer everyone"],
      ["compose.sendLater", "Send later"],
      ["compose.attach", "Attach a file"],
      ["compose.snippet", "Use a template"],
      ["compose.discard", "Throw it away"],
    ],
  },
  {
    title: "The conversation",
    keys: [
      ["thread.expandAll", "Earlier messages"],
      ["thread.showImages", "Show pictures"],
      ["thread.star", "Star"],
      ["thread.label", "Label"],
      ["thread.move", "Move to a folder"],
      ["thread.remind", "Remind me if nobody answers"],
      ["thread.toggleRead", "Mark as unread"],
      ["thread.forward", "Forward"],
      ["thread.unsubscribe", "Unsubscribe"],
      ["thread.spam", "Report as spam"],
      ["thread.trash", "Move to Trash"],
    ],
  },
  {
    title: "Anywhere",
    keys: [
      ["compose.new", "New message"],
      ["search.open", "Search"],
      ["go.home", "Your run"],
      ["go.all", "All mail"],
      ["go.inbox", "Inbox"],
      ["go.starred", "Starred"],
      ["go.drafts", "Drafts"],
      ["go.sent", "Sent"],
      ["go.snoozed", "What is put off"],
      ["nav.back", "Back"],
      ["settings.open", "Settings"],
      ["help.shortcuts", "These keys"],
    ],
  },
];

export function Help() {
  const [open, setOpen] = useState<ReadonlySet<string> | null>(null);
  useKeys({ "help.shortcuts": () => setOpen(activeKeys()) });
  return (
    <Dialog open={open !== null} onClose={() => setOpen(null)} title="Keys" wide>
      <div className="fo-keys">
        {GROUPS.map((g) => {
          // J and K also move between people in the run; there they are the arrows' second name.
          if (g.title === "The list" && !open?.has("select.extendDown")) return null;
          const keys = g.keys.filter(([id]) => open?.has(id));
          return keys.length === 0 ? null : (
            <section key={g.title} aria-label={g.title}>
              <h3 className="fo-small fo-soft">{g.title}</h3>
              <dl>
                {keys.map(([id, says]) => (
                  <div key={id}>
                    <dt>{says}</dt>
                    <dd>
                      <Key id={id} />
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          );
        })}
      </div>
    </Dialog>
  );
}
