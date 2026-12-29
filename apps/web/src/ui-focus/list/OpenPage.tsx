// A conversation opened from anywhere but the run, on the same stage.
import { useEffect } from "react";
import { navigate } from "../../app/router.tsx";
import type { ThreadId } from "../../backend/types.ts";
import { adoptLetter } from "../data/letters.ts";
import { useMailbox } from "../data/mailbox.tsx";
import { useRun } from "../data/run.ts";
import { Waiting } from "../home/Home.tsx";
import { TextAction } from "../kit/controls.tsx";
import { useKeys } from "../kit/keys.tsx";
import { leave } from "../stage/motion.ts";
import { Stage } from "../stage/Stage.tsx";

export function OpenPage({
  threadId,
  back,
  backLabel,
}: {
  threadId: string;
  back: string;
  backLabel?: string;
}) {
  const mb = useMailbox();
  const { run, done } = useRun();
  const rows = mb.backend.useThreadRows([threadId as ThreadId]);
  const detail = mb.backend.useThread(threadId as ThreadId);
  const close = () => {
    leave("back");
    navigate(back);
  };
  useKeys({ "nav.back": close });
  // A draft with no conversation around it is a letter of its own.
  const letter = !!detail && detail.messages.length > 0 && detail.messages.every((x) => x.isDraft);
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per draft
  useEffect(() => {
    if (!letter || !detail) return;
    let alive = true;
    adoptLetter(mb, detail)
      .then((key) => alive && navigate(`/compose?letter=${key.replace(/^letter:/, "")}`, { replace: true }))
      .catch(() => mb.toast({ title: "This draft can’t be opened. Try again in a moment.", tone: "error" }));
    return () => {
      alive = false;
    };
  }, [letter, detail?.thread._id]);

  const row = rows?.[0] ?? detail?.thread;
  const above = (
    <p className="fo-above">
      <TextAction small onClick={close}>
        {backLabel ? `Back to ${backLabel}` : "Back"}
      </TextAction>
    </p>
  );
  if (letter || (!row && (rows === undefined || detail === undefined)))
    return <Waiting offline={mb.offline} />;
  if (!row)
    return (
      <article className="fo-stage">
        {above}
        <h1 className="fo-ask fo-title">This conversation is no longer in your mailbox.</h1>
      </article>
    );
  return (
    <Stage
      row={row}
      decision={run.decisions.find((d) => d.threadId === threadId) ?? null}
      above={above}
      onLeave={(deed) => {
        if (deed !== "answered" && deed !== "scheduled") done([threadId], deed);
        navigate(back);
      }}
    />
  );
}
