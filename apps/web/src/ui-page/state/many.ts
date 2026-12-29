// What can be done to conversations in a list, one or several, and how it is said afterwards.
import { SYS } from "@akatsuki/mail-model";
import { useMemo } from "react";
import type { ThreadRow } from "../../backend/types.ts";
import { useMail } from "./mail.tsx";

export type Verb = "archive" | "back" | "trash" | "spam" | "read" | "star";

const all = (rows: readonly ThreadRow[], key: string) => rows.every((r) => r.labelKeys.includes(key));

export function useMany() {
  const { act } = useMail();
  return useMemo(
    () =>
      (verb: Verb, rows: readonly ThreadRow[]): boolean => {
        if (rows.length === 0) return false;
        switch (verb) {
          case "archive":
            return act(rows, (a) => a.archive(), { kind: "archived" });
          case "trash":
            return act(rows, (a) => a.trash(), { kind: "trashed" });
          case "spam":
            return act(rows, (a) => a.spam(), { kind: "spam" });
          case "back":
            return act(
              rows,
              (a, row) =>
                row.labelKeys.includes(SYS.trash)
                  ? a.untrash()
                  : row.labelKeys.includes(SYS.spam)
                    ? a.notSpam()
                    : a.moveToInbox(),
              null,
              { say: all(rows, SYS.trash) ? "Taken out of the trash." : "Back in the inbox." },
            );
          case "read":
            return rows.some((r) => r.unreadCount > 0)
              ? act(rows, (a) => a.markRead(), { kind: "read" })
              : act(rows, (a) => a.markUnread(), { kind: "unread" });
          case "star":
            return all(rows, SYS.starred)
              ? act(rows, (a) => a.unstar(), { kind: "unstarred" })
              : act(rows, (a) => a.star(), { kind: "starred" });
        }
      },
    [act],
  );
}
