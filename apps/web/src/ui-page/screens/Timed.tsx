// What happens by itself: letters that leave later, and conversations that come back when nobody has answered.
import {
  capitalize,
  firstNameOf,
  nameOf,
  numberWord,
  onPhrase,
  personOf,
  untilPhrase,
} from "@akatsuki/pilot";
import { errorMessage } from "@akatsuki/ui";
import { useMemo, useRef, useState } from "react";
import { navigate } from "../../app/router.tsx";
import { useBackend } from "../../backend/context.tsx";
import type { ScheduledSendView, ThreadRow, TimerView } from "../../backend/types.ts";
import { DONE, notify } from "../kit/notices.tsx";
import { moment } from "../kit/text.ts";
import { Unfold } from "../kit/Unfold.tsx";
import { Word } from "../kit/Word.tsx";
import { reopenScheduled } from "../state/drafts.ts";
import { useMail } from "../state/mail.tsx";
import { Conversation } from "./Conversation.tsx";
import { When } from "./When.tsx";

const fail = (e: unknown) => notify({ title: errorMessage(e), tone: "error" });

export function Timed({
  open,
  onOpen,
  fold,
  empty,
}: {
  open: string | null;
  onOpen: (threadId: string) => void;
  fold: () => void;
  empty: string;
}) {
  const { myEmails, now, tz, m } = useMail();
  const backend = useBackend();
  const sends = backend.useSends(["scheduled", "due", "sending", "failed", "unknown"]);
  const timers = backend.useTimers("reminder");
  const rows = backend.useThreadRows(useMemo(() => (timers ?? []).map((t) => t.threadId), [timers]));
  // The seconds in which a send can be undone are not a schedule.
  const letters = (sends ?? [])
    .filter((s) => s.draftId && (s.kind === "later" || s.state === "failed" || s.state === "unknown"))
    .sort((a, b) => a.sendAt - b.sendAt);
  const back = (timers ?? [])
    .flatMap((t) => {
      const row = rows?.find((r) => r._id === t.threadId);
      return row ? [{ t, row }] : [];
    })
    .sort((a, b) => a.t.fireAt - b.t.fireAt);
  if (sends === undefined || timers === undefined || rows === undefined)
    return (
      <p className="pa-quiet pa-index__wait" role="status">
        Opening
      </p>
    );
  if (letters.length === 0 && back.length === 0) return <p className="pa-p pa-ink--faint">{empty}</p>;

  const takeOff = async (t: TimerView, row: ThreadRow) => {
    try {
      await m.cancelReminder({ timerId: t._id });
      notify({
        id: DONE,
        title: `No reminder for ${nameOf(personOf(row, myEmails))} any more.`,
        durationMs: 10_000,
        action: {
          label: "Undo",
          onAction: () =>
            void m
              .setReminder({
                threadId: t.threadId,
                at: t.fireAt,
                condition: t.condition,
                ...(t.note && { note: t.note }),
              })
              .catch(fail),
        },
      });
    } catch (e) {
      fail(e);
    }
  };
  return (
    <div className="pa-index__list">
      {letters.length > 0 && (
        <section className="pa-group">
          <h2 className="pa-pastday__title pa-dims">Letters</h2>
          <ul className="pa-entries" aria-label="Letters">
            {letters.map((s) => (
              <Letter key={s._id} s={s} />
            ))}
          </ul>
        </section>
      )}
      {back.length > 0 && (
        <section className="pa-group">
          <h2 className="pa-pastday__title pa-dims">Reminders</h2>
          <ul className="pa-entries" aria-label="Reminders">
            {back.map(({ t, row }) => (
              <li key={t._id} className="pa-entry">
                <div className="pa-entry__line pa-dims" data-open={open === row._id || undefined}>
                  <a
                    className="pa-entry__link"
                    href={`/home/t/${encodeURIComponent(row._id)}`}
                    data-pa-nav
                    data-pa-stop
                    data-thread={row._id}
                    aria-expanded={open === row._id}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                      e.preventDefault();
                      onOpen(row._id);
                    }}
                  >
                    <span className="pa-entry__who">{nameOf(personOf(row, myEmails))}</span>
                    <span className="pa-entry__what">{t.note || row.subject || "No subject"}</span>
                  </a>
                  <span className="pa-entry__end">
                    <Word className="pa-entry__choose" onClick={() => void takeOff(t, row)}>
                      Take off
                    </Word>
                    <time
                      className="pa-entry__date"
                      title={
                        t.condition === "if_no_reply"
                          ? "Comes back if nobody answers"
                          : `Comes back ${untilPhrase(t.fireAt, now, tz)}`
                      }
                    >
                      {moment(t.fireAt, now, tz)}
                    </time>
                  </span>
                </div>
                <Unfold open={open === row._id}>
                  <Conversation threadId={row._id} onDone={fold} named />
                </Unfold>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

const WHY: Record<string, string> = {
  stale_schedule: "Its time passed while nothing could be sent.",
  draft_deleted: "Its draft was deleted, so there was nothing to send.",
};

function Letter({ s }: { s: ScheduledSendView }) {
  const { now, tz, m, accounts, identities, myEmails } = useMail();
  const backend = useBackend();
  const metas = backend.useDrafts();
  const drafts = backend.useThreadList(useMemo(() => ({ labelKey: "sys:drafts" }), []));
  const [open, setOpen] = useState(s.state === "failed" || s.state === "unknown");
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const another = useRef<HTMLButtonElement>(null);
  const waiting = s.state === "scheduled";

  const move = async (sendAt: number) => {
    const before = s.sendAt;
    try {
      await m.rescheduleSend({ clientSendId: s.clientSendId, sendAt });
      notify({
        id: DONE,
        title: `It goes ${onPhrase(sendAt, Date.now(), tz)}.`,
        durationMs: 10_000,
        action: {
          label: "Undo",
          onAction: () => void m.rescheduleSend({ clientSendId: s.clientSendId, sendAt: before }).catch(fail),
        },
      });
    } catch (e) {
      fail(e);
    }
  };
  /** Off the schedule, and back in the person's hands. */
  const change = async () => {
    const meta = metas?.find((d) => d._id === s.draftId);
    if (!meta || busy) return;
    setBusy(true);
    try {
      const { result } = await m.cancelSend({ clientSendId: s.clientSendId });
      if (result !== "cancelled") return notify({ title: "Too late, it is on its way." });
      const threadId = await reopenScheduled(meta, drafts.rows, { accounts, identities, myEmails, backend });
      notify({ title: "It is not scheduled any more. Send it when it is right." });
      navigate(threadId ? `/home/t/${encodeURIComponent(threadId)}` : "/compose");
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const stop = async () => {
    try {
      const { result } = await m.cancelSend({ clientSendId: s.clientSendId });
      notify({
        title:
          result === "cancelled" ? "It will not be sent. It is in Drafts." : "Too late, it is on its way.",
      });
    } catch (e) {
      fail(e);
    }
  };
  const settle = (resolution: "was_sent" | "discard") =>
    void m
      .resolveUnknownSend({ clientSendId: s.clientSendId, resolution })
      .then(
        () => notify({ title: resolution === "was_sent" ? "Then it is sent." : "It is kept in Drafts." }),
        fail,
      );
  const { to } = s.preview;
  const first = (a: (typeof to)[number]) => firstNameOf(a) || nameOf(a);
  const [one, two] = to;
  const who = !one
    ? "Nobody yet"
    : !two
      ? nameOf(one)
      : `${first(one)} and ${to.length === 2 ? first(two) : `${numberWord(to.length - 1)} more`}`;
  return (
    <li className="pa-entry">
      <div className="pa-entry__line pa-dims" data-open={open || undefined}>
        <button
          type="button"
          className="pa-entry__link"
          data-pa-nav
          data-pa-stop
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          <span className="pa-entry__who">{who}</span>
          <span className="pa-entry__what">{s.preview.subject || "No subject"}</span>
        </button>
        <span className="pa-entry__end">
          <time className="pa-entry__date">
            {waiting
              ? moment(s.sendAt, now, tz)
              : s.state === "failed" || s.state === "unknown"
                ? "Not sent"
                : "On its way"}
          </time>
        </span>
      </div>
      <Unfold open={open}>
        <div className="pa-timed">
          <p className="pa-quiet">
            {waiting
              ? `${capitalize(`it leaves ${onPhrase(s.sendAt, now, tz)}`)}, also when this device is off.`
              : s.state === "failed"
                ? `${WHY[s.error?.code ?? ""] ?? "The provider of your mailbox refused it."} The letter is still in Drafts.`
                : s.state === "unknown"
                  ? "Nobody confirmed that this letter left. Look in Sent before you send it again."
                  : "It is being handed over right now."}
          </p>
          <p className="pa-acts">
            {waiting && (
              <>
                <Word full disabled={busy} onClick={() => void change()}>
                  {busy ? "Opening" : "Open it"}
                </Word>
                <Word ref={another} aria-haspopup="menu" onClick={() => setAsking(true)}>
                  Another time
                </Word>
                <Word onClick={() => void move(Date.now())}>Send now</Word>
                <Word onClick={() => void stop()}>Do not send</Word>
              </>
            )}
            {s.state === "unknown" && (
              <>
                <Word full onClick={() => settle("was_sent")}>
                  It was sent
                </Word>
                <Word onClick={() => settle("discard")}>It was not</Word>
              </>
            )}
            {s.state === "failed" && (
              <Word full onClick={() => navigate("/drafts")}>
                Go to Drafts
              </Word>
            )}
          </p>
        </div>
      </Unfold>
      {asking && (
        <When
          title="Send it when?"
          anchor={another.current}
          onClose={() => setAsking(false)}
          onPick={(at) => void move(at)}
        />
      )}
    </li>
  );
}
