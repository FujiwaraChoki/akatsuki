// Conversations as entries: one line each, like the index of a book. Used for what stands behind "six newsletters",
// for search results and for the index itself. An entry opens where it stands, or is chosen while several are.
import { cleanSubject, nameOf, personOf } from "@akatsuki/pilot";
import type { ReactNode } from "react";
import type { ThreadRow } from "../../backend/types.ts";
import { cx } from "../kit/cx.ts";
import { entryDate } from "../kit/text.ts";
import { Word } from "../kit/Word.tsx";
import { useMail } from "../state/mail.tsx";

export function Entries({
  rows,
  open,
  onOpen,
  unfolded,
  kept,
  onKeep,
  label,
  chosen,
  onChoose,
  choosing,
  when,
  once,
}: {
  rows: readonly ThreadRow[];
  open: string | null;
  onOpen: (threadId: string) => void;
  /** What stands under an entry that is open. */
  unfolded: (threadId: string) => ReactNode;
  /** Entries left out of what is about to be done to the list. */
  kept?: ReadonlySet<string>;
  onKeep?: (threadId: string) => void;
  label: string;
  /** Several at once: pressing an entry takes it in or out. */
  choosing?: boolean;
  chosen?: ReadonlySet<string> | null;
  onChoose?: (threadId: string, range: boolean) => void;
  /** Another time than the last message, for what comes back or leaves later. */
  when?: (row: ThreadRow) => string;
  /** A person's name stands beside their first conversation only. */
  once?: boolean;
}) {
  const { myEmails, now, tz } = useMail();
  let before = "";
  return (
    <ul className="pa-entries" aria-label={label}>
      {rows.map((row) => {
        const out = kept?.has(row._id);
        const is = !!chosen?.has(row._id);
        const who = nameOf(personOf(row, myEmails));
        const again = once && who === before;
        before = who;
        return (
          <li key={row._id} className={cx("pa-entry", out && "pa-entry--kept")}>
            <div
              className="pa-entry__line pa-dims"
              data-open={open === row._id || undefined}
              data-chosen={is || undefined}
              data-read={(onChoose && row.unreadCount === 0) || undefined}
            >
              <a
                className="pa-entry__link"
                href={`/home/t/${encodeURIComponent(row._id)}`}
                data-pa-nav
                data-pa-stop
                data-thread={row._id}
                {...(choosing
                  ? { role: "checkbox", "aria-checked": is }
                  : { "aria-expanded": open === row._id })}
                // A range is chosen, not text.
                onMouseDown={(e) => choosing && e.shiftKey && e.preventDefault()}
                onKeyDown={(e) => {
                  if (!choosing || e.key !== " ") return;
                  e.preventDefault();
                  onChoose?.(row._id, e.shiftKey);
                }}
                onClick={(e) => {
                  if (choosing) {
                    e.preventDefault();
                    return onChoose?.(row._id, e.shiftKey);
                  }
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                  e.preventDefault();
                  onOpen(row._id);
                }}
              >
                <span className={cx("pa-entry__who", again && "pa-entry__who--again")}>{who}</span>
                <span className="pa-entry__what">
                  {cleanSubject(row.subject) || row.snippet || "No subject"}
                </span>
              </a>
              <span className="pa-entry__end">
                {onKeep && (
                  <Word aria-pressed={out} onClick={() => onKeep(row._id)}>
                    {out ? "Kept" : "Keep"}
                  </Word>
                )}
                {onChoose && !choosing && (
                  <Word
                    className="pa-entry__choose"
                    aria-label={`Choose ${who}, ${cleanSubject(row.subject) || "no subject"}`}
                    onClick={() => onChoose(row._id, false)}
                  >
                    Choose
                  </Word>
                )}
                <time className="pa-entry__date">
                  {when ? when(row) : entryDate(row.lastMessageAt, now, tz)}
                </time>
              </span>
            </div>
            {unfolded(row._id)}
          </li>
        );
      })}
    </ul>
  );
}
