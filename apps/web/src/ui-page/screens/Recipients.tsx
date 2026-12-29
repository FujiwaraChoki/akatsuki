// People as part of a sentence: "Tomas Novak and Priya Nair". A name can be taken out, and more can be typed.
import { type Addr, listOf, nameOf } from "@akatsuki/pilot";
import { type KeyboardEvent, type Ref, useId, useImperativeHandle, useRef, useState } from "react";
import { useBackend } from "../../backend/context.tsx";
import { isEmail, parseAddressList } from "../../compose/text.ts";
import { cx } from "../kit/cx.ts";
import { Word } from "../kit/Word.tsx";

export function Recipients({
  label,
  people,
  onChange,
  autoFocus,
  ref,
}: {
  label: string;
  people: readonly Addr[];
  onChange: (people: Addr[]) => void;
  autoFocus?: boolean;
  /** For a word elsewhere that adds someone. */
  ref?: Ref<HTMLInputElement>;
}) {
  const [text, setText] = useState("");
  const [at, setAt] = useState(0);
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => input.current!);
  const id = useId();
  const q = text.trim();
  const contacts = useBackend().useContacts(open && q ? q : null);
  const have = new Set(people.map((p) => p.email.toLowerCase()));
  const hits = (q && open ? (contacts ?? []) : [])
    .filter((c) => !have.has(c.email.toLowerCase()))
    .slice(0, 6);
  const [bad, setBad] = useState(false);

  const add = (list: readonly Addr[]) => {
    const fresh = list.filter((a) => !have.has(a.email.toLowerCase()));
    onChange([
      ...people,
      ...fresh.map((a) => (a.name ? { name: a.name, email: a.email } : { email: a.email })),
    ]);
    setText("");
    setAt(0);
    setBad(false);
  };
  const commit = (): boolean => {
    if (!q) return true;
    if (hits[at] && !isEmail(q)) {
      add([hits[at]!]);
      return true;
    }
    const { valid, invalid } = parseAddressList(q);
    if (valid.length > 0) add(valid);
    setBad(invalid.length > 0);
    if (invalid.length > 0) setText(invalid.join(", "));
    return invalid.length === 0;
  };
  const remove = (email: string) => {
    onChange(people.filter((p) => p.email !== email));
    input.current?.focus();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown" && hits.length > 0) {
      e.preventDefault();
      setAt((at + 1) % hits.length);
    } else if (e.key === "ArrowUp" && hits.length > 0) {
      e.preventDefault();
      setAt((at - 1 + hits.length) % hits.length);
    } else if ((e.key === "Enter" || e.key === "," || (e.key === "Tab" && !e.shiftKey)) && q) {
      e.preventDefault();
      commit();
    } else if (e.key === "Backspace" && !text && people.length > 0) {
      e.preventDefault();
      remove(people[people.length - 1]!.email);
    } else if (e.key === "Escape" && q) {
      e.preventDefault();
      e.stopPropagation();
      setText("");
    }
  };

  return (
    <span className="pa-people">
      <span className="pa-hidden">{`${label}: ${listOf(people.map(nameOf)) || "nobody"}`}</span>
      {people.map((p, i) => (
        <span key={p.email} className="pa-people__one">
          {i > 0 && (i === people.length - 1 ? " and " : ", ")}
          <Word
            inline
            title={`Take out ${p.email}`}
            aria-label={`Take out ${nameOf(p)}, ${p.email}`}
            onClick={() => remove(p.email)}
          >
            {nameOf(p)}
          </Word>
        </span>
      ))}
      <span className="pa-people__add">
        <input
          ref={input}
          className={cx(
            "pa-field",
            people.length > 0 && "pa-field--more",
            people.length > 0 && !text && "pa-field--tucked",
          )}
          role="combobox"
          aria-label={people.length > 0 ? `${label}: add someone` : label}
          aria-expanded={hits.length > 0}
          aria-controls={id}
          aria-autocomplete="list"
          aria-activedescendant={hits[at] ? `${id}-${at}` : undefined}
          aria-invalid={bad || undefined}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          // biome-ignore lint/a11y/noAutofocus: the person just asked to change this
          autoFocus={autoFocus}
          placeholder={people.length > 0 ? "and someone else" : "someone"}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setAt(0);
            setOpen(true);
            setBad(false);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => {
            setOpen(false);
            if (q) commit();
          }}
          onPaste={(e) => {
            const { valid, invalid } = parseAddressList(e.clipboardData.getData("text"));
            if (valid.length > 0 && invalid.length === 0) {
              e.preventDefault();
              add(valid);
            }
          }}
          onKeyDown={onKeyDown}
        />
        {hits.length > 0 && (
          <span className="pa-menu pa-people__menu" id={id} role="listbox" aria-label="People">
            {hits.map((h, i) => (
              // biome-ignore lint/a11y/useFocusableInteractive: the input keeps the focus (aria-activedescendant)
              <span
                key={h.email}
                id={`${id}-${i}`}
                role="option"
                aria-selected={i === at}
                className="pa-people__hit"
                onPointerDown={(e) => {
                  e.preventDefault();
                  add([h]);
                }}
                onPointerEnter={() => setAt(i)}
              >
                {h.name ?? h.email}
                {h.name && <span className="pa-menu__hint">{h.email}</span>}
              </span>
            ))}
          </span>
        )}
      </span>
      {bad && (
        <span role="alert" className="pa-people__bad">
          That is not a complete address.
        </span>
      )}
    </span>
  );
}
