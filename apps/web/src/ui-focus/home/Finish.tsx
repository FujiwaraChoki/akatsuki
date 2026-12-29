// The end of the run. It says that you are finished, what you did, and lays out what was set aside.
import {
  type AsideGroup,
  asideGroup,
  capitalize,
  cleanSubject,
  countOf,
  listOf,
  nameOf,
  numberWord,
  personOf,
} from "@akatsuki/pilot";
import { useStore } from "@akatsuki/pilot/react";
import { useEffect, useRef, useState } from "react";
import { navigate } from "../../app/router.tsx";
import type { ThreadRow } from "../../backend/types.ts";
import { useMailbox } from "../data/mailbox.tsx";
import { type FocusRun, useRun } from "../data/run.ts";
import { briefs, type LogEntry, log } from "../data/stores.ts";
import { sentWhen } from "../data/when.ts";
import { Button, TextAction } from "../kit/controls.tsx";
import { useKeys } from "../kit/keys.tsx";
import { leave, useRise } from "../stage/motion.ts";
import { view } from "./view.ts";

type Group = AsideGroup<ThreadRow>;

/** "You answered four people, put one off and archived 11 messages." Only what happened here. */
export function deedsOf(entries: readonly LogEntry[]): string | null {
  const n = (deed: LogEntry["deed"]) =>
    new Set(entries.filter((e) => e.deed === deed).flatMap((e) => e.threadIds)).size;
  const people = (x: number) => countOf(x, "person", "people");
  const parts = [
    n("answered") && `answered ${people(n("answered"))}`,
    n("scheduled") && `scheduled ${countOf(n("scheduled"), "reply", "replies")}`,
    n("later") && `put ${numberWord(n("later"))} off`,
    n("archived") && `archived ${countOf(n("archived"), "message", "messages")}`,
  ].filter((x): x is string => !!x);
  return parts.length ? `You ${listOf(parts)}.` : null;
}

export function Finish() {
  const { run, done } = useRun();
  const mb = useMailbox();
  const deeds = deedsOf(useStore(log));
  const root = useRef<HTMLElement>(null);
  useRise(root, "finish");
  const waiting = run.decisions.length;
  const nothing = run.fyi.length === 0 && run.setAside.length === 0;
  const all = run.setAside.reduce((n, g) => n + g.count, 0);

  // Archiving takes the pressed button away with its row: the keyboard goes back to the top of the page, not to nowhere.
  const before = useRef(all);
  useEffect(() => {
    if (all < before.current && document.activeElement === document.body)
      root.current?.querySelector("h1")?.focus({ preventScroll: true });
    before.current = all;
  }, [all]);

  const archive = (rows: readonly ThreadRow[], title: string) => {
    done(
      rows.map((r) => r._id),
      "archived",
    );
    mb.actions.perform(
      rows,
      (a) => a.archive(),
      () => title,
    );
  };
  const read = (threadId: string) => {
    leave("next");
    view.set((v) => ({ ...v, reading: threadId }));
  };
  const first = run.fyi[0];
  useKeys({ "key:ArrowRight": first && (() => read(first.threadId)) });

  return (
    <article ref={root} className="fo-stage fo-finish" aria-labelledby="fo-finish">
      <h1 id="fo-finish" className="fo-display" tabIndex={-1}>
        {waiting > 0
          ? "Everything else"
          : deeds || !nothing
            ? "That’s everyone."
            : "Nothing is waiting for you."}
      </h1>
      <p className="fo-lead fo-soft">
        {waiting > 0 ? (
          <>
            {capitalize(countOf(waiting, "person is", "people are"))} still waiting for you.{" "}
            <TextAction
              className="fo-inline"
              ink
              underline
              onClick={() => {
                leave("back");
                view.set({ rest: false, reading: null });
              }}
            >
              Go back to {run.current?.person.firstName}
            </TextAction>
          </>
        ) : (
          (deeds ?? (nothing ? "New mail that needs you will be here." : "Nobody needs an answer from you."))
        )}
      </p>

      {run.setAside.length > 0 && (
        <section className="fo-rest" aria-label="Set aside">
          <div className="fo-rest__head">
            <h2 className="fo-small fo-soft">Set aside</h2>
            {run.setAside.length > 1 && (
              <TextAction
                onClick={() =>
                  archive(
                    run.setAside.flatMap((g) => g.threads),
                    `Archived ${all} messages`,
                  )
                }
              >
                Archive all {all}
              </TextAction>
            )}
          </div>
          {run.setAside.map((g) => (
            <Aside key={g.kind} group={g} onArchive={archive} />
          ))}
        </section>
      )}

      {run.fyi.length > 0 && first && (
        <section className="fo-rest" aria-label="Worth reading">
          <div className="fo-rest__head">
            <h2 className="fo-small fo-soft">Worth reading</h2>
          </div>
          <ul>
            {run.fyi.map((f) => (
              <Note key={f.threadId} item={f} onOpen={() => read(f.threadId)} />
            ))}
          </ul>
          <Button className="fo-rest__go" shortcut="key:ArrowRight" onClick={() => read(first.threadId)}>
            {run.fyi.length === 1
              ? `Read what ${first.person.firstName} wrote`
              : `Read ${run.fyi.length} notes`}
          </Button>
        </section>
      )}
    </article>
  );
}

function Note({ item, onOpen }: { item: FocusRun["fyi"][number]; onOpen: () => void }) {
  const { tz } = useMailbox();
  const said = useStore(briefs).get(item.threadId)?.state;
  const line =
    said?.status === "done" && said.brief.tldr ? said.brief.tldr : cleanSubject(item.thread.subject);
  return (
    <li>
      <button type="button" className="fo-entry" onClick={onOpen}>
        <span className="fo-entry__title">{item.person.name}</span>
        <span className="fo-entry__line">{line}</span>
        <span className="fo-entry__side">{sentWhen(item.thread.lastMessageAt, Date.now(), tz)}</span>
      </button>
    </li>
  );
}

/** One kind of mail: a line, and behind it every conversation, so that one can be kept out before the rest goes. */
function Aside({
  group,
  onArchive,
}: {
  group: Group;
  onArchive: (rows: readonly ThreadRow[], title: string) => void;
}) {
  const mb = useMailbox();
  const [open, setOpen] = useState(false);
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
  const rows = group.threads.filter((t) => !kept.has(t._id));
  const g = asideGroup(group.kind, rows, mb.myEmails);
  const now = Date.now();
  return (
    <div className="fo-aside" data-open={open || undefined}>
      <div className="fo-aside__row">
        <button type="button" className="fo-entry" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <span className="fo-entry__title">{group.title}</span>
          <span className="fo-entry__line">{rows.length > 0 ? g.line : "All kept"}</span>
        </button>
        <Button
          quiet
          disabled={rows.length === 0}
          aria-label={`Archive ${rows.length > 0 ? g.phrase : "nothing"}`}
          onClick={() => onArchive(rows, `Archived ${g.phrase}`)}
        >
          {g.button}
        </Button>
      </div>
      {open && (
        <ul className="fo-aside__list">
          {group.threads.map((t) => {
            const out = kept.has(t._id);
            return (
              <li key={t._id} className="fo-aside__one" data-kept={out || undefined}>
                <a
                  className="fo-aside__link"
                  href={`/home/t/${encodeURIComponent(t._id)}`}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
                    e.preventDefault();
                    leave("next");
                    openThread(t._id);
                  }}
                >
                  <span className="fo-aside__who">{nameOf(personOf(t, mb.myEmails))}</span>
                  <span className="fo-aside__what">{cleanSubject(t.subject)}</span>
                </a>
                <span className="fo-small fo-faint">{sentWhen(t.lastMessageAt, now, mb.tz)}</span>
                <TextAction
                  small
                  aria-pressed={out}
                  onClick={() =>
                    setKept((k) => {
                      const n = new Set(k);
                      if (!n.delete(t._id)) n.add(t._id);
                      return n;
                    })
                  }
                >
                  {out ? "Kept" : "Keep"}
                </TextAction>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

const openThread = (id: string) => navigate(`/home/t/${encodeURIComponent(id)}`);
