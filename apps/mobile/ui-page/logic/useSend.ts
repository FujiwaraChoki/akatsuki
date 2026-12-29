// Send: the letter leaves the screen at once and the page says that it is leaving, with Undo. It says "You told Ravi
// yes" only when the provider has it. Undo and every failure bring the words back.
import { router } from "expo-router";
import { useCallback } from "react";
import { getDeviceId } from "../../src/lib/device";
import { errorText } from "../../src/lib/errors";
import * as haptics from "../../src/lib/haptics";
import { useMail } from "../../src/state/mail";
import { startSend } from "../../src/state/sendQueue";
import { showToast } from "../../src/state/toasts";
import { settled } from "./journal";
import type { Row } from "./PageProvider";
import { cleanSubject, firstNameOf, type PastEvent } from "./pilot";
import { keepScheduled } from "./scheduledCopy";
import { journal, letters, replies, undoOf } from "./state";
import type { Acts } from "./useActs";

export function useSend(acts: Pick<Acts, "record" | "takeBack">) {
  const mail = useMail();
  const undoSeconds = mail.prefs?.undoSendSeconds ?? 10;
  const timeZone = mail.timeZone;

  return useCallback(
    /** The sentence that holds it, or null when it is on its way. */
    (key: string, options: { row?: Row | null; at?: number } = {}): string | null => {
      const problem = letters.problem(key);
      if (problem) return problem;
      const stance = replies.get(key).stance;
      const left = letters.leave(key);
      if (!left) return "This letter is still loading.";
      const { letter } = left;
      const row = options.row ?? null;
      const names = [...new Set((letter.to.length > 0 ? letter.to : letter.cc).map(firstNameOf))];
      const about = { threadIds: [row?._id ?? key], names, category: null };
      const event: PastEvent =
        options.at !== undefined
          ? { kind: "scheduled", at: options.at, ...about }
          : letter.kind === "new" || letter.kind === "forward"
            ? { kind: "wrote", subject: cleanSubject(letter.subject), ...about }
            : { kind: "replied", stance, ...about };
      const id = acts.record(row ? [row] : [], event, "leaving");
      let over = false;
      const back = () => {
        if (over) return;
        over = true;
        acts.takeBack(id);
        left.settle("back");
      };
      const open = () => {
        back();
        if (letter.threadId && letter.kind !== "forward")
          router.navigate({ pathname: "/thread/[threadId]", params: { threadId: letter.threadId } });
        else router.navigate({ pathname: "/compose", params: { letter: key } });
      };
      haptics.impact();
      void Promise.all([getDeviceId(), left.ready()])
        .then(([deviceId, ready]) => {
          let sendId: string | null = null;
          const handle = startSend(ready, {
            deviceId,
            undoSeconds,
            timeZone,
            quiet: true,
            ...(options.at !== undefined ? { sendAt: options.at } : {}),
            onReopen: () => {
              // From the page the sentence comes back with its reply; a new letter has only its own sheet.
              if (over || letter.kind === "new" || letter.kind === "forward") open();
              else back();
            },
            onPhase(phase) {
              if (phase.kind === "scheduled" && phase.later) {
                if (sendId) void keepScheduled(sendId, letter);
                journal.set((list) => settled(list, id));
                left.settle("sent");
              } else if (phase.kind === "queued" || phase.kind === "too_late") undoOf.delete(id);
              else if (phase.kind === "sent") {
                over = true;
                undoOf.delete(id);
                journal.set((list) => settled(list, id));
                left.settle("sent");
              } else if (phase.kind === "failed" || phase.kind === "unknown") back();
            },
          });
          sendId = handle.clientSendId;
          undoOf.set(id, handle.undo);
          journal.set((list) => [...list]);
        })
        .catch((e) => {
          back();
          showToast({ id: "send", text: `Not sent. ${errorText(e)}`, tone: "error" });
        });
      return null;
    },
    [acts, undoSeconds, timeZone],
  );
}
