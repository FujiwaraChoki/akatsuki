// The labels you made, by account. What changes here changes at the provider too.
import { useState } from "react";
import type { AccountId, LabelView } from "../../backend/types.ts";
import { uuidv7 } from "../../lib/ids.ts";
import { ownLabels, useMailbox } from "../data/mailbox.tsx";
import { TextAction } from "../kit/controls.tsx";
import { Dialog } from "../kit/Layer.tsx";
import { RowField } from "../kit/Rows.tsx";
import { accountName } from "../list/places.ts";
import { Sure } from "./Memory.tsx";
import { Form, Part, useTell } from "./parts.tsx";

/** Folders and the provider's own labels cannot be renamed here. */
const editable = (l: LabelView) => !l.exclusive;

export function Labels() {
  const { accounts, labels, m } = useMailbox();
  const tell = useTell();
  const [open, setOpen] = useState<null | { label: LabelView } | { account: AccountId }>(null);
  const [removing, setRemoving] = useState<LabelView | null>(null);
  const live = accounts.filter((a) => a.status !== "removing");
  const close = () => setOpen(null);
  return (
    <Part id="labels" title="Labels" lead="Changes are made at your provider too.">
      {live.map((a) => {
        const mine = ownLabels(labels)
          .filter((l) => l.accountId === a._id && editable(l))
          .sort((x, y) => x.name.localeCompare(y.name));
        return (
          <section key={a._id} className="fo-labels" aria-label={`Labels of ${a.email}`}>
            {live.length > 1 && <span className="fo-labels__of fo-soft">{accountName(a)}</span>}
            <div className="fo-labels__all">
              {mine.map((l) => (
                <TextAction
                  key={l._id}
                  ink
                  underline
                  aria-haspopup="dialog"
                  onClick={() => setOpen({ label: l })}
                >
                  {l.name}
                </TextAction>
              ))}
              <TextAction
                aria-haspopup="dialog"
                aria-label={`Add a label to ${a.email}`}
                onClick={() => setOpen({ account: a._id })}
              >
                {mine.length === 0 ? "Add the first" : "Add"}
              </TextAction>
            </div>
          </section>
        );
      })}
      <Dialog
        open={open !== null}
        onClose={close}
        title={open && "label" in open ? open.label.name : "A new label"}
      >
        {open && (
          <LabelForm
            label={"label" in open ? open.label : undefined}
            taken={ownLabels(labels).filter(
              (l) => l.accountId === ("label" in open ? open.label.accountId : open.account),
            )}
            onClose={close}
            onRemove={(l) => {
              close();
              setRemoving(l);
            }}
            onSave={(name) =>
              "label" in open
                ? m.renameLabel({ clientOpId: uuidv7(), labelId: open.label._id, name })
                : m.createLabel({ clientOpId: uuidv7(), accountId: open.account, name })
            }
          />
        )}
      </Dialog>
      <Sure
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title={`Delete ${removing?.name ?? ""}?`}
        text="It is taken off every conversation, here and at your provider. The mail stays."
        go="Delete it"
        onGo={() =>
          removing &&
          tell(m.removeLabel({ clientOpId: uuidv7(), labelId: removing._id }), `Deleted ${removing.name}`)
        }
      />
    </Part>
  );
}

function LabelForm({
  label,
  taken,
  onSave,
  onRemove,
  onClose,
}: {
  label?: LabelView;
  taken: readonly LabelView[];
  onSave: (name: string) => Promise<unknown>;
  onRemove: (l: LabelView) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(label?.name ?? "");
  return (
    <Form
      save={label ? "Rename" : "Add"}
      onClose={onClose}
      onSave={async () => {
        const n = name.trim();
        if (!n) return "Give it a name.";
        if (n === label?.name) return;
        if (taken.some((l) => l._id !== label?._id && l.name.toLowerCase() === n.toLowerCase()))
          return `There is already a label called ${n}.`;
        await onSave(n);
      }}
      aside={label && <TextAction onClick={() => onRemove(label)}>Delete</TextAction>}
    >
      <div className="fo-rows">
        <RowField data-autofocus label="Name" maxLength={225} value={name} onText={setName} />
      </div>
    </Form>
  );
}
