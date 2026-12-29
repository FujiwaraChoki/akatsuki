// Labels the person made. Typing over one renames it; the provider follows.
import { useState } from "react";
import type { AccountId, LabelView } from "../../../backend/types.ts";
import { uuidv7 } from "../../../lib/ids.ts";
import { editableLabels } from "../../../mail/labels.ts";
import { Choice, Field, Saved } from "../../kit/Inline.tsx";
import { Word } from "../../kit/Word.tsx";
import { useMail } from "../../state/mail.tsx";
import { attempt, Line, Note, P, Part, Sure } from "./parts.tsx";

export function LabelList() {
  const { accounts, labels, m } = useMail();
  const live = accounts.filter((a) => a.status !== "removing");
  const [box, setBox] = useState<AccountId | null>(null);
  const [name, setName] = useState("");
  const [leaving, setLeaving] = useState<LabelView | null>(null);
  const into = live.find((a) => a._id === box) ?? live[0];
  if (!into) return <P>Labels belong to a mailbox, and none is connected yet.</P>;
  const lists = live.map((a) => ({ a, list: editableLabels(labels.filter((l) => l.accountId === a._id)) }));
  return (
    <>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const n = name.trim();
          if (!n) return;
          void attempt(() => m.createLabel({ clientOpId: uuidv7(), accountId: into._id, name: n })).then(
            (ok) => ok && setName(""),
          );
        }}
      >
        <P>
          Make a label called{" "}
          <Field
            label="Name of the new label"
            autoCapitalize="sentences"
            maxLength={225}
            placeholder="anything"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          {live.length > 1 && (
            <>
              {" "}
              in{" "}
              <Choice
                label="Mailbox"
                value={into._id}
                options={live.map((a) => ({ value: a._id, label: a.email }))}
                onChange={setBox}
              />
            </>
          )}
          .
        </P>
        {name.trim() && (
          <div className="pa-acts pa-set__foot">
            <Word full type="submit">
              Make it
            </Word>
          </div>
        )}
      </form>
      {lists.map(({ a, list }) =>
        list.length === 0 ? null : (
          <Part key={a._id} {...(live.length > 1 && { title: a.email })}>
            <ul className="pa-set__list" aria-label={`Labels of ${a.email}`}>
              {list.map((l) => (
                <Line
                  key={l._id}
                  acts={
                    <Word aria-label={`Delete ${l.name}`} onClick={() => setLeaving(l)}>
                      Delete
                    </Word>
                  }
                >
                  <Saved
                    label={`Rename ${l.name}`}
                    className="pa-field--bare"
                    value={l.name}
                    empty={false}
                    maxLength={225}
                    save={async (next) => {
                      const ok = await attempt(() =>
                        m.renameLabel({ clientOpId: uuidv7(), labelId: l._id, name: next }),
                      );
                      if (!ok) throw new Error("refused");
                    }}
                  />
                </Line>
              ))}
            </ul>
          </Part>
        ),
      )}
      <Part>
        <Note>
          Click a name to change it. Your provider follows; Outlook calls them categories, other mailboxes
          keywords.
        </Note>
      </Part>
      {leaving && (
        <Sure
          title={`Delete ${leaving.name}?`}
          button="Delete it"
          onClose={() => setLeaving(null)}
          onYes={async () => {
            if (
              await attempt(
                () => m.removeLabel({ clientOpId: uuidv7(), labelId: leaving._id }),
                `${leaving.name} was deleted.`,
              )
            )
              setLeaving(null);
          }}
        >
          <p>It comes off every conversation, here and at your provider. The mail itself stays.</p>
        </Sure>
      )}
    </>
  );
}
