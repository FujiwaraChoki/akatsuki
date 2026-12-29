// To, Cc, Bcc, From and Subject, when they are worth showing: always on a new message, on demand on a reply.
import { type Ref, useImperativeHandle, useRef } from "react";
import type { DeskDraft } from "../data/desk.ts";
import { desk, useMailbox } from "../data/mailbox.tsx";
import { TextAction } from "../kit/controls.tsx";
import { thenFocus } from "../kit/focus.ts";
import { Menu } from "../kit/Layer.tsx";
import { Recipients } from "./Recipients.tsx";

export function Fields({
  ref,
  id,
  draft: d,
  onDone,
}: {
  ref?: Ref<{ focus: (which: "to" | "cc" | "bcc") => void }>;
  id: string;
  draft: DeskDraft;
  /** Folds them away again. */
  onDone?: () => void;
}) {
  const { accounts, identities } = useMailbox();
  const to = useRef<HTMLInputElement>(null);
  const cc = useRef<HTMLInputElement>(null);
  const bcc = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => ({ focus: (w) => ({ to, cc, bcc })[w].current?.focus() }));
  // A reply stays with the mailbox it came to; a new message can go from any of them.
  const from = accounts
    .filter((a) => d.mode === "new" || a._id === d.accountId)
    .flatMap((a) => {
      const own = identities.filter((i) => i.accountId === a._id);
      return (own.length ? own.map((i) => i.email) : [a.email]).map((email) => ({ accountId: a._id, email }));
    });
  return (
    <div className="fo-fields">
      <Recipients
        label="To"
        inputRef={to}
        value={d.to}
        exclude={[...d.cc, ...d.bcc]}
        onChange={(next) => desk.patch(id, { to: next })}
      />
      {(d.showCc || d.cc.length > 0) && (
        <Recipients
          label="Cc"
          inputRef={cc}
          value={d.cc}
          exclude={[...d.to, ...d.bcc]}
          onChange={(next) => desk.patch(id, { cc: next })}
        />
      )}
      {(d.showBcc || d.bcc.length > 0) && (
        <Recipients
          label="Bcc"
          inputRef={bcc}
          value={d.bcc}
          exclude={[...d.to, ...d.cc]}
          onChange={(next) => desk.patch(id, { bcc: next })}
        />
      )}
      <div className="fo-row">
        <label className="fo-row__label" htmlFor={`${id}-subject`}>
          Subject
        </label>
        <input
          id={`${id}-subject`}
          className="fo-field"
          type="text"
          value={d.subject}
          onChange={(e) => desk.patch(id, { subject: e.target.value, ownSubject: true })}
        />
      </div>
      <div className="fo-row fo-row--quiet">
        <span className="fo-row__label">From</span>
        {from.length > 1 ? (
          <Menu
            label="Send from"
            entries={from.map((f) => ({
              label: f.email,
              checked: f.accountId === d.accountId && f.email === d.identityEmail,
              onSelect: () => desk.patch(id, { accountId: f.accountId, identityEmail: f.email }),
            }))}
            trigger={(p) => (
              <TextAction {...p} aria-label={`From ${d.identityEmail}. Change`}>
                {d.identityEmail}
              </TextAction>
            )}
          />
        ) : (
          <span className="fo-soft">{d.identityEmail}</span>
        )}
        <span className="fo-row__more">
          {!d.showCc && d.cc.length === 0 && (
            <TextAction
              small
              onClick={() =>
                thenFocus(
                  () => desk.patch(id, { showCc: true }, { system: true }),
                  () => cc.current?.focus(),
                )
              }
            >
              Cc
            </TextAction>
          )}
          {!d.showBcc && d.bcc.length === 0 && (
            <TextAction
              small
              onClick={() =>
                thenFocus(
                  () => desk.patch(id, { showBcc: true }, { system: true }),
                  () => bcc.current?.focus(),
                )
              }
            >
              Bcc
            </TextAction>
          )}
          {onDone && (
            <TextAction small onClick={onDone}>
              Hide
            </TextAction>
          )}
        </span>
      </div>
    </div>
  );
}
