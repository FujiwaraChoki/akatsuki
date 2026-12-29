// Messages that leave later. Each can be read and changed (which takes it back), moved, or sent now; what went wrong
// says so and offers the way out.
import { listSome, nameOf, onPhrase } from "@akatsuki/pilot";
import { errorMessage } from "@akatsuki/ui";
import { useState } from "react";
import { navigate } from "../../app/router.tsx";
import type { ScheduledSendView } from "../../backend/types.ts";
import { fetchedDraft, openLetterPage } from "../data/letters.ts";
import { useMailbox } from "../data/mailbox.tsx";
import { TextAction } from "../kit/controls.tsx";
import type { Anchor } from "../kit/Layer.tsx";
import { shortWhen, TimePicker } from "../kit/TimePicker.tsx";
import { leave } from "../stage/motion.ts";
import { Lines, Nothing } from "./MailPage.tsx";
import type { Place } from "./places.ts";

const STATES = ["scheduled", "due", "sending", "failed", "unknown"] as const;

export function Scheduled({ place }: { place: Place }) {
  const mb = useMailbox();
  const { backend, m, toast, tz } = mb;
  const sends = backend.useSends([...STATES]);
  const metas = backend.useDrafts();
  const drafts = backend.useThreadList({ labelKey: "sys:drafts" });
  const [moving, setMoving] = useState<{ send: ScheduledSendView; at: Anchor } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  if (sends === undefined) return <Lines />;
  const rows = sends.filter((s) => s.draftId && s.kind === "later").sort((a, b) => a.sendAt - b.sendAt);
  if (rows.length === 0) return <Nothing text={place.empty} />;
  const now = Date.now();
  const fail = (e: unknown) => toast({ title: errorMessage(e), tone: "error" });

  const move = async (s: ScheduledSendView, sendAt: number) => {
    const before = s.sendAt;
    try {
      await m.rescheduleSend({ clientSendId: s.clientSendId, sendAt });
      toast({
        title: `Goes ${onPhrase(sendAt, Date.now(), tz)}`,
        action: {
          label: "Undo",
          shortcut: "undo",
          onAction: () => void m.rescheduleSend({ clientSendId: s.clientSendId, sendAt: before }).catch(fail),
        },
      });
    } catch (e) {
      fail(e);
    }
  };
  /** Taken back from the queue, and open for writing again. */
  const change = async (s: ScheduledSendView) => {
    const meta = metas?.find((d) => d._id === s.draftId);
    if (!meta) return toast({ title: "This message is in Drafts at your provider, but not here yet" });
    setBusy(s._id);
    try {
      const { result } = await m.cancelSend({ clientSendId: s.clientSendId });
      if (result !== "cancelled") return toast({ title: "Too late, it is on its way" });
      const key = await fetchedDraft(mb, meta, drafts.rows).catch(() => null);
      if (!key)
        return toast({
          title: "Not scheduled any more. Its text did not load; it is in Drafts",
          tone: "error",
        });
      leave("next");
      if (meta.threadId && key === meta.threadId) navigate(`/all/t/${meta.threadId}`);
      else openLetterPage(key);
      toast({ title: "Not scheduled any more. Send it when it is right" });
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };
  const settle = (s: ScheduledSendView, resolution: "was_sent" | "discard") =>
    m
      .resolveUnknownSend({ clientSendId: s.clientSendId, resolution })
      .then(() => toast({ title: resolution === "was_sent" ? "Marked as sent" : "Kept as a draft" }), fail);

  return (
    <ul className="fo-list fo-queue">
      {rows.map((s) => {
        const who = listSome(s.preview.to.map(nameOf), 2) || "nobody";
        const waiting = s.state === "scheduled";
        return (
          <li key={s._id} className="fo-queue__one">
            <p className="fo-queue__top">
              <span className="fo-mail__who">{who}</span>
              <span className="fo-mail__when">
                {waiting
                  ? shortWhen(s.sendAt, now, tz)
                  : s.state === "failed" || s.state === "unknown"
                    ? "Not sent"
                    : "On its way"}
              </span>
            </p>
            <p className="fo-queue__subject">{s.preview.subject || "No subject"}</p>
            {s.state === "failed" && (
              <p className="fo-soft">
                {s.error?.code === "stale_schedule"
                  ? "Its time passed by more than a day while nothing could be sent."
                  : "Your provider refused it."}{" "}
                It is still in Drafts.
              </p>
            )}
            {s.state === "unknown" && (
              <p className="fo-soft">
                Nobody confirmed that this left. Look in Sent before you send it again.
              </p>
            )}
            <p className="fo-queue__acts">
              {waiting && (
                <>
                  <TextAction disabled={busy === s._id} onClick={() => void change(s)}>
                    {busy === s._id ? "Opening" : "Open and change"}
                  </TextAction>
                  <TextAction onClick={(e) => setMoving({ send: s, at: e.currentTarget })}>
                    Another time
                  </TextAction>
                  <TextAction onClick={() => void move(s, Date.now())}>Send now</TextAction>
                </>
              )}
              {s.state === "unknown" && (
                <>
                  <TextAction ink underline onClick={() => void settle(s, "was_sent")}>
                    It was sent
                  </TextAction>
                  <TextAction onClick={() => void settle(s, "discard")}>It was not</TextAction>
                </>
              )}
            </p>
          </li>
        );
      })}
      <TimePicker
        open={moving !== null}
        onClose={() => setMoving(null)}
        onPick={(at) => moving && void move(moving.send, at)}
        label="When to send"
        tz={tz}
        anchor={moving?.at}
      />
    </ul>
  );
}
