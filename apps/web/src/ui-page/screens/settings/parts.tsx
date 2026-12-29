// What the pages of Settings are made of: a sentence in large type, a list set like the index, and a text that saves
// itself. Whoever changes something sees it change; nothing here has a Save button of its own unless it is a form.
import { errorMessage } from "@akatsuki/ui";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { DONE, notify } from "../../kit/notices.tsx";
import { Sheet } from "../../kit/Sheet.tsx";
import { Button, Word } from "../../kit/Word.tsx";

/** Does it, says what went wrong, and says `said` when it went well. */
export async function attempt(work: () => Promise<unknown>, said?: string): Promise<boolean> {
  try {
    await work();
    if (said) notify({ id: DONE, title: said });
    return true;
  } catch (e) {
    notify({ title: errorMessage(e), tone: "error" });
    return false;
  }
}

export const P = ({ children }: { children: ReactNode }) => <p className="pa-p pa-set__p">{children}</p>;
export const Note = ({ children }: { children: ReactNode }) => <p className="pa-set__note">{children}</p>;

export function Part({ title, children }: { title?: string | undefined; children: ReactNode }) {
  return (
    <section className="pa-set__part">
      {title && <h2 className="pa-pastday__title">{title}</h2>}
      {children}
    </section>
  );
}

/** A form that opens low on the page is brought above the command line. */
export const inView = (el: HTMLElement | null): void => el?.scrollIntoView?.({ block: "nearest" });

/** One line of a list: what it is, what is known about it, and what can be done. */
export function Line({ name, children, acts }: { name?: ReactNode; children?: ReactNode; acts?: ReactNode }) {
  return (
    <li className="pa-set__line">
      {name !== undefined && <div className="pa-set__name">{name}</div>}
      {children && <div className="pa-set__about">{children}</div>}
      {acts && <div className="pa-set__acts">{acts}</div>}
    </li>
  );
}

/** A text of several lines. It saves when the person leaves it; Escape puts the old words back. */
export function Text({
  value,
  save,
  label,
  placeholder,
  max,
}: {
  value: string;
  save: (next: string) => Promise<unknown>;
  label: string;
  placeholder?: string;
  max?: number;
}) {
  const [text, setText] = useState(value);
  const typing = useRef(false);
  const back = useRef(false);
  useEffect(() => {
    if (!typing.current) setText(value);
  }, [value]);
  return (
    <div className="pa-text" data-value={`${text || placeholder || ""}\u200b`}>
      <textarea
        aria-label={label}
        value={text}
        rows={1}
        maxLength={max}
        placeholder={placeholder}
        onFocus={() => {
          typing.current = true;
        }}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.stopPropagation();
          back.current = true;
          e.currentTarget.blur();
        }}
        onBlur={() => {
          typing.current = false;
          if (back.current || text === value) {
            back.current = false;
            return setText(value);
          }
          void save(text).catch(() => setText(value));
        }}
      />
    </div>
  );
}

/** Asks before something that cannot be taken back. */
export function Sure({
  title,
  button,
  onYes,
  onClose,
  children,
  held,
}: {
  title: string;
  button: string;
  onYes: () => unknown;
  onClose: () => void;
  children: ReactNode;
  held?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  return (
    <Sheet
      title={title}
      onClose={onClose}
      foot={
        <>
          <Button
            held={held || busy}
            onClick={async () => {
              if (held || busy) return;
              setBusy(true);
              await onYes();
              if (live.current) setBusy(false);
            }}
          >
            {busy ? "One moment" : button}
          </Button>
          <Word data-autofocus onClick={onClose}>
            Cancel
          </Word>
        </>
      }
    >
      <div className="pa-words">{children}</div>
    </Sheet>
  );
}
