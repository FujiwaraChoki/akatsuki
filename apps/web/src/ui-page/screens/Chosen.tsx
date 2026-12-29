// What can be done to the chosen conversations. It grows out of the command line, which can do the same in words.
import { SYS } from "@akatsuki/mail-model";
import { capitalize, numberWord } from "@akatsuki/pilot";
import { useStore } from "@akatsuki/pilot/react";
import { useRef, useState } from "react";
import { Word } from "../kit/Word.tsx";
import { chooseAll, chooseNone, chosen, listed } from "../state/chosen.ts";
import { useMail } from "../state/mail.tsx";
import { useMany, type Verb } from "../state/many.ts";
import { Labels } from "./Labels.tsx";
import { When } from "./When.tsx";

export function Chosen() {
  const { snooze } = useMail();
  const many = useMany();
  const ids = useStore(chosen);
  const { rows: list, complete } = useStore(listed);
  const later = useRef<HTMLButtonElement>(null);
  const labels = useRef<HTMLButtonElement>(null);
  const [asking, setAsking] = useState<"later" | "labels" | null>(null);
  const rows = list.filter((r) => ids?.has(r._id));
  const all = rows.length === list.length;
  if (rows.length === 0)
    return (
      <div className="pa-line__says">
        <p role="status">Press the conversations you mean. Shift takes everything in between.</p>
        <span className="pa-line__do">
          <Word full disabled={list.length === 0} onClick={chooseAll}>
            {complete ? "All of them" : `All ${list.length} shown`}
          </Word>
          <Word onClick={chooseNone}>Cancel</Word>
        </span>
      </div>
    );
  const has = (key: string) => rows.every((r) => r.labelKeys.includes(key));
  const away = has(SYS.trash) || has(SYS.spam);
  const inInbox = rows.some((r) => r.labelKeys.includes(SYS.inbox));
  const act = (verb: Verb) => {
    if (many(verb, rows)) chooseNone();
  };
  const verb = (v: Verb, name: string) => (
    <Word key={v} full onClick={() => act(v)}>
      {name}
    </Word>
  );
  return (
    <div className="pa-line__says pa-chosen">
      <p role="status">
        {all && complete && rows.length > 1
          ? `All ${numberWord(rows.length)} chosen.`
          : `${capitalize(numberWord(rows.length))} chosen.`}{" "}
        {!all && (
          <Word inline onClick={chooseAll}>
            {complete ? "Choose all" : `Choose all ${list.length} shown`}
          </Word>
        )}
      </p>
      <span className="pa-line__do">
        {away ? (
          verb("back", has(SYS.spam) ? "Not spam" : "Take out")
        ) : (
          <>
            {inInbox ? verb("archive", "Archive") : verb("back", "To the inbox")}
            <Word full ref={later} aria-haspopup="menu" onClick={() => setAsking("later")}>
              Later
            </Word>
            {verb("read", rows.some((r) => r.unreadCount > 0) ? "Mark as read" : "Mark as unread")}
            {verb("star", has(SYS.starred) ? "Unstar" : "Star")}
            <Word full ref={labels} aria-haspopup="menu" onClick={() => setAsking("labels")}>
              Label
            </Word>
          </>
        )}
        {!has(SYS.trash) && verb("trash", "Trash")}
        <Word onClick={chooseNone}>Cancel</Word>
      </span>
      {asking === "later" && (
        <When
          title="Bring them back when?"
          anchor={later.current}
          onClose={() => setAsking(null)}
          onPick={(until) => {
            snooze(rows, until);
            chooseNone();
          }}
        />
      )}
      {asking === "labels" && (
        <Labels rows={rows} anchor={labels.current} onClose={() => setAsking(null)} onDone={chooseNone} />
      )}
    </div>
  );
}
