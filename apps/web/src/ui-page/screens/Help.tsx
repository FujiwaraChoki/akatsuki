// How to use the page without a mouse, in sentences.
import type { ShortcutId } from "@akatsuki/shortcuts";
import { Sheet } from "../kit/Sheet.tsx";
import { Word } from "../kit/Word.tsx";
import { useKeyHint } from "./Reply.tsx";

const KEYS: readonly { title: string; keys: readonly (readonly [ShortcutId, string])[] }[] = [
  {
    title: "On a sentence or an entry",
    keys: [
      ["thread.archive", "Archive"],
      ["thread.snooze", "Later"],
      ["thread.remind", "Remind me"],
      ["thread.reply", "Answer"],
      ["thread.replyAll", "Answer everyone"],
      ["thread.forward", "Forward"],
      ["thread.star", "Star"],
      ["thread.label", "Labels"],
      ["thread.toggleRead", "Mark as unread"],
      ["thread.trash", "Move to the trash"],
      ["thread.spam", "Report spam"],
      ["undo", "Undo"],
    ],
  },
  {
    title: "Several at once, in the index",
    keys: [
      ["select.toggle", "Choose"],
      ["select.extendDown", "Choose the next too"],
      ["select.extendUp", "Choose the last too"],
      ["select.all", "Choose all"],
    ],
  },
  {
    title: "In a letter",
    keys: [
      ["compose.send", "Send"],
      ["compose.sendLater", "Send later"],
      ["compose.rewrite", "Say it differently"],
      ["compose.dictate", "Dictate"],
      ["compose.attach", "Attach a file"],
      ["compose.snippet", "Snippet"],
    ],
  },
  {
    title: "To get around",
    keys: [
      ["compose.new", "Write"],
      ["go.home", "Today"],
      ["go.inbox", "Inbox"],
      ["go.starred", "Starred"],
      ["go.drafts", "Drafts"],
      ["go.sent", "Sent"],
      ["go.snoozed", "Later"],
      ["go.reminders", "Scheduled"],
      ["go.all", "Everything"],
      ["settings.open", "Settings"],
      ["help.shortcuts", "This page"],
    ],
  },
];

export function Help({ onClose }: { onClose: () => void }) {
  const hint = useKeyHint();
  return (
    <Sheet
      title="Without the mouse"
      wide
      onClose={onClose}
      foot={
        <Word full onClick={onClose}>
          Close
        </Word>
      }
    >
      <div className="pa-words">
        <p>
          Just type to talk to Akatsuki. The arrow keys move from sentence to sentence, Enter opens the one
          you are on and Escape folds it again. While you are on a sentence, single keys act on it.
        </p>
      </div>
      <div className="pa-keys">
        {KEYS.map(({ title, keys }) => (
          <section key={title} className="pa-keys__group">
            <h3 className="pa-keys__title">{title}</h3>
            <dl>
              {keys.map(([id, label]) => {
                const k = hint(id);
                return (
                  k && (
                    <div key={id}>
                      <dt>{label}</dt>
                      <dd>{k}</dd>
                    </div>
                  )
                );
              })}
            </dl>
          </section>
        ))}
      </div>
    </Sheet>
  );
}
