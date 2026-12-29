// What every part of Settings is made of: a heading, questions with their answer on the right, and forms in a dialog.
import { errorMessage, useToast } from "@akatsuki/ui";
import { type FormEvent, type ReactNode, useCallback, useState } from "react";
import { Button, TextAction } from "../kit/controls.tsx";
import { Icon } from "../kit/Icon.tsx";
import { Menu } from "../kit/Layer.tsx";

export function Part({
  id,
  title,
  lead,
  children,
}: {
  id: string;
  title: string;
  lead?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={`set-${id}`} className="fo-part" aria-labelledby={`set-${id}-title`}>
      <h2 id={`set-${id}-title`} className="fo-title" tabIndex={-1}>
        {title}
      </h2>
      {lead && <p className="fo-part__lead fo-soft">{lead}</p>}
      {children}
    </section>
  );
}

/** A question on the left, its answer on the right, and what follows from the answer under both. */
export function Ask({ q, note, children }: { q: ReactNode; note?: ReactNode; children: ReactNode }) {
  return (
    <div className="fo-ask-row">
      <p className="fo-ask-row__q">{q}</p>
      <div className="fo-ask-row__a">{children}</div>
      {note && <p className="fo-ask-row__note fo-soft">{note}</p>}
    </div>
  );
}

export interface Answer<T extends string | number> {
  id: T;
  label: string;
  hint?: string;
}

/** The answer as a word; pressing it shows the others. It changes at once and goes back when saving fails. */
export function Choice<T extends string | number>({
  label,
  value,
  options,
  onPick,
  none = "Choose",
}: {
  label: string;
  value: T | null;
  options: readonly Answer<T>[];
  onPick: (id: T) => unknown;
  /** The word while nothing is chosen. */
  none?: string;
}) {
  const [picked, setPicked] = useState<T | null>(null);
  const now = picked ?? value;
  const says = options.find((o) => o.id === now)?.label ?? none;
  return (
    <Menu
      label={label}
      align="end"
      entries={options.map((o) => ({
        label: o.label,
        hint: o.hint,
        checked: o.id === now,
        onSelect: () => {
          if (o.id === now) return;
          setPicked(o.id);
          void Promise.resolve(onPick(o.id)).finally(() => setPicked(null));
        },
      }))}
      trigger={(p) => (
        <button type="button" className="fo-text fo-choose" data-ink aria-label={`${label}: ${says}`} {...p}>
          <span className="fo-text__label">{says}</span>
          <Icon name="down" width={16} height={16} />
        </button>
      )}
    />
  );
}

export type Tell = (work: Promise<unknown>, done?: string) => Promise<boolean>;

/** Waits for a change; says what was done, or why it was not. */
export function useTell(): Tell {
  const { toast } = useToast();
  return useCallback(
    async (work, done) => {
      try {
        await work;
        if (done) toast({ title: done });
        return true;
      } catch (e) {
        toast({ title: `That was not saved. ${errorMessage(e)}`, tone: "error" });
        return false;
      }
    },
    [toast],
  );
}

/** The inside of a dialog that is filled in. `onSave` returns what is wrong, or nothing when it is saved. */
export function Form({
  save = "Save",
  onSave,
  onClose,
  aside,
  children,
}: {
  save?: string;
  onSave: () => Promise<string | null | undefined> | string | null | undefined;
  onClose: () => void;
  /** Stands apart from Save: removing, pausing. */
  aside?: ReactNode;
  children: ReactNode;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (busy) return;
    setBusy(true);
    setProblem(null);
    const wrong = await Promise.resolve()
      .then(onSave)
      .catch((err) => errorMessage(err));
    setBusy(false);
    if (wrong) setProblem(wrong);
    else onClose();
  };
  return (
    <form className="fo-form" noValidate onSubmit={(e) => void submit(e)}>
      {children}
      <p className="fo-form__problem" role={problem ? "alert" : undefined}>
        {problem}
      </p>
      <div className="fo-form__foot">
        <div className="fo-form__aside">{aside}</div>
        <div className="fo-form__end">
          <TextAction onClick={onClose}>Cancel</TextAction>
          <Button submit quiet held={busy}>
            {save}
          </Button>
        </div>
      </div>
    </form>
  );
}

/** A paragraph to write, under its grey word. */
export function RowText({
  label,
  value,
  onText,
  rows = 4,
  ...rest
}: {
  label: string;
  value: string;
  onText: (v: string) => void;
  rows?: number;
  maxLength?: number;
  placeholder?: string;
}) {
  return (
    <label className="fo-form__text">
      <span className="fo-small fo-faint">{label}</span>
      <textarea
        className="fo-field"
        rows={rows}
        {...rest}
        value={value}
        onChange={(e) => onText(e.target.value)}
      />
    </label>
  );
}

/** A thing you set up: what it is called and one line about it. Pressing it opens the rest. */
export function Thing({
  title,
  line,
  side,
  onOpen,
}: {
  title: ReactNode;
  line?: ReactNode;
  side?: ReactNode;
  onOpen?: () => void;
}) {
  const inside = (
    <>
      <span className="fo-entry__title">{title}</span>
      {side && <span className="fo-entry__side">{side}</span>}
      {line && <span className="fo-entry__line">{line}</span>}
    </>
  );
  return (
    <li>
      {onOpen ? (
        <button type="button" className="fo-entry" aria-haspopup="dialog" onClick={onOpen}>
          {inside}
        </button>
      ) : (
        <div className="fo-entry fo-entry--still">{inside}</div>
      )}
    </li>
  );
}
