// The morning: one person after another, then what was set aside, then what is worth reading.
import { useStore } from "@akatsuki/pilot/react";
import { useEffect } from "react";
import { useMailbox } from "../data/mailbox.tsx";
import { useRun } from "../data/run.ts";
import { TextAction } from "../kit/controls.tsx";
import { useKeys } from "../kit/keys.tsx";
import { leave } from "../stage/motion.ts";
import { Stage } from "../stage/Stage.tsx";
import { Finish } from "./Finish.tsx";
import { view } from "./view.ts";

export function Home() {
  const { run, loading, complete, done, skip } = useRun();
  const { offline } = useMailbox();
  const { rest, reading } = useStore(view);
  const note = run.fyi.find((f) => f.threadId === reading) ?? null;
  const current = rest || note ? null : run.current;

  const step = (by: 1 | -1) => {
    leave(by === 1 ? "next" : "back");
    skip(by);
  };
  const several = current !== null && run.decisions.length > 1;
  const turn = (by: 1 | -1) => {
    const i = run.fyi.findIndex((f) => f.threadId === reading);
    const next = run.fyi[(i + by + run.fyi.length) % run.fyi.length];
    if (!next || next.threadId === reading) return;
    leave(by === 1 ? "next" : "back");
    view.set((v) => ({ ...v, reading: next.threadId }));
  };
  const forth = several ? () => step(1) : note && run.fyi.length > 1 && (() => turn(1));
  const back = several ? () => step(-1) : note && run.fyi.length > 1 && (() => turn(-1));
  const close = () => {
    leave("back");
    view.set((v) => ({ ...v, reading: null }));
  };
  useKeys({
    "key:ArrowRight": forth,
    "key:ArrowLeft": back,
    "nav.next": forth,
    "nav.prev": back,
    "nav.back": note
      ? close
      : rest && run.current
        ? () => {
            leave("back");
            view.set({ rest: false, reading: null });
          }
        : undefined,
  });
  // Whoever writes while the rest is on screen waits their turn; when the run is empty there is nothing to go back to.
  useEffect(() => {
    if (rest && !run.current && complete) view.set((v) => ({ ...v, rest: false }));
  }, [rest, run.current, complete]);

  if (loading) return <Waiting offline={offline} />;
  if (note) {
    const i = run.fyi.indexOf(note);
    return (
      <Stage
        row={note.thread}
        reading
        stacked={run.fyi.length > 1}
        above={
          <p className="fo-above">
            <TextAction small onClick={close}>
              Back
            </TextAction>
            <span className="fo-small fo-faint">
              {i + 1} of {run.fyi.length} to read
            </span>
          </p>
        }
        onLeave={(deed) => {
          const next = run.fyi[i + 1] ?? run.fyi.find((f) => f !== note);
          done([note.threadId], deed);
          view.set((v) => ({ ...v, reading: next?.threadId ?? null }));
        }}
      />
    );
  }
  if (current)
    return (
      <Stage
        row={current.thread}
        decision={current}
        stacked={several}
        onLeave={(deed) => deed !== "answered" && deed !== "scheduled" && done([current.threadId], deed)}
      />
    );
  if (!complete) return <Waiting offline={offline} />;
  return <Finish />;
}

/** The shape of a conversation while the first one is on its way. */
export function Waiting({ offline }: { offline?: boolean }) {
  return (
    <div className="fo-stage fo-waiting" role="status" aria-label="Loading your mail">
      <span className="fo-bone" style={{ width: "38%" }} />
      <span className="fo-bone fo-bone--big" style={{ width: "82%" }} />
      <span className="fo-bone" style={{ width: "96%" }} />
      <span className="fo-bone" style={{ width: "91%" }} />
      <span className="fo-bone" style={{ width: "64%" }} />
      <div className="fo-sheet fo-sheet--blank" />
      {offline && <p className="fo-small fo-soft">You are offline. Your mail loads when you are back.</p>}
    </div>
  );
}
