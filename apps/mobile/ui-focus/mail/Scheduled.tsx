// A message that waits for its time: read it, move it, or keep it. One whose sending went wrong says so here.
import { api } from "@akatsuki/convex";
import { cleanSubject, onPhrase } from "@akatsuki/pilot";
import { useMutation } from "convex/react";
import { useState } from "react";
import { View } from "react-native";
import { convex } from "../../src/lib/clients";
import { errorText } from "../../src/lib/errors";
import * as haptics from "../../src/lib/haptics";
import { useMail } from "../../src/state/mail";
import type { ScheduledSendLike } from "../../src/vm/scheduled";
import { GoButton, Row } from "../kit/Button";
import { Sheet } from "../kit/Sheet";
import { TimeSheet } from "../kit/TimeSheet";
import { Txt } from "../kit/Txt";
import { namesOf } from "../logic/mail";
import { exactTime } from "../logic/words";
import { complain, say } from "../state/actions";
import { openDraft } from "../state/drafts";
import { SPACE } from "../theme";

export const sendWho = (s: ScheduledSendLike) =>
  s.preview.to.length ? `To ${namesOf(s.preview.to)}` : "To nobody yet";

/** What a row says instead of its time, when it is not simply waiting. */
export function sendTrouble(s: ScheduledSendLike): string | null {
  if (s.state === "failed") return "Not sent";
  if (s.state === "unknown") return "Not certain";
  return s.state === "scheduled" ? null : "Going out";
}

export function ScheduledSheet({ send, onClose }: { send: ScheduledSendLike | null; onClose: () => void }) {
  const { timeZone } = useMail();
  const cancel = useMutation(api.sends.cancel);
  const reschedule = useMutation(api.sends.reschedule);
  const resolve = useMutation(api.sends.resolveUnknown);
  const [last, setLast] = useState(send);
  const [moving, setMoving] = useState(false);
  if (send && send !== last) setLast(send);
  if (!last) return null;
  const s = last;
  const { clientSendId } = s;
  const who = namesOf(s.preview.to);

  /** Stops the sending; false when it had already begun. */
  const stop = async () => {
    const r = await cancel({ clientSendId });
    if (r.result === "too_late") {
      complain("scheduled", "It is already on its way. Look in Sent.");
      return false;
    }
    return true;
  };
  const open = async () => {
    onClose();
    try {
      if (s.state === "scheduled" && !(await stop())) return;
      const page = await convex?.query(api.drafts.list, { paginationOpts: { numItems: 100, cursor: null } });
      const meta = page?.page.find((d) => d._id === s.draftId);
      if (!meta) return complain("scheduled", "The message is in Drafts at your provider, but not here yet.");
      if (s.state === "scheduled") say("It no longer goes out by itself");
      await openDraft({
        _id: meta.clientDraftId,
        who: "",
        subject: "",
        text: "",
        at: 0,
        accountId: meta.accountId,
        meta,
      });
    } catch (e) {
      complain("scheduled", errorText(e));
    }
  };
  const keep = () => {
    onClose();
    stop()
      .then((ok) => ok && say("Not sent. It is in Drafts"))
      .catch((e) => complain("scheduled", errorText(e)));
  };
  const move = (sendAt: number) => {
    const before = s.sendAt;
    haptics.success();
    const to = (at: number) =>
      reschedule({ clientSendId, sendAt: at }).catch((e) => complain("scheduled", errorText(e)));
    void to(sendAt);
    say(`Goes to ${who} ${onPhrase(sendAt, Date.now(), timeZone)}`, () => void to(before));
  };
  const settle = (resolution: "was_sent" | "discard") => {
    onClose();
    resolve({ clientSendId, resolution })
      .then(() => say(resolution === "was_sent" ? "Noted as sent" : "Kept in Drafts"))
      .catch((e) => complain("scheduled", errorText(e)));
  };
  const text =
    s.state === "scheduled"
      ? `Goes to ${who}. ${exactTime(s.sendAt, Date.now(), timeZone)}.`
      : s.state === "unknown"
        ? `Your provider never said whether this reached ${who}. Look in Sent, then say what you found.`
        : s.state === "failed"
          ? s.error?.code === "stale_schedule"
            ? "It was more than a day late, so it was not sent. The text is still there."
            : "Your provider refused it. The text is still there."
          : `It is on its way to ${who}.`;
  return (
    <>
      <Sheet
        open={send !== null && !moving}
        onClose={onClose}
        title={cleanSubject(s.preview.subject) || "No subject"}
      >
        <Txt size="body" tone="soft" style={{ paddingHorizontal: SPACE.paper, paddingBottom: 12 }}>
          {text}
        </Txt>
        {s.state === "scheduled" ? (
          <>
            <Row
              testID="send-move"
              icon="clock"
              title="Send at another time"
              onPress={() => setMoving(true)}
            />
            <Row testID="send-keep" icon="close" title="Do not send it" onPress={keep} last />
            <View style={{ paddingHorizontal: 16, paddingTop: 12 }}>
              <GoButton testID="send-open" wide label="Read and change" onPress={() => void open()} />
            </View>
          </>
        ) : s.state === "unknown" ? (
          <>
            <Row title="It was sent" onPress={() => settle("was_sent")} />
            <Row title="It was not sent" onPress={() => settle("discard")} last />
          </>
        ) : s.state === "failed" ? (
          <View style={{ paddingHorizontal: 16, paddingTop: 12 }}>
            <GoButton wide label="Open it" onPress={() => void open()} />
          </View>
        ) : null}
      </Sheet>
      <TimeSheet
        use={moving ? "send" : null}
        who={who}
        onClose={() => {
          setMoving(false);
          onClose();
        }}
        onPick={move}
      />
    </>
  );
}
