// Who it goes to, as words with commas between them: type a name or an address, Enter or comma takes it, Backspace on
// an empty field takes the last one back.

import { nameOf } from "@akatsuki/pilot";
import { type KeyboardEvent, type Ref, useId, useState } from "react";
import { type Addr, isEmail, parseAddressList } from "../../compose/text.ts";
import { useMailbox } from "../data/mailbox.tsx";
import { Icon } from "../kit/Icon.tsx";

export function Recipients({
  label,
  value,
  onChange,
  inputRef,
  exclude,
}: {
  label: string;
  value: readonly Addr[];
  onChange: (next: Addr[]) => void;
  inputRef?: Ref<HTMLInputElement>;
  /** Addresses that are in another field already. */
  exclude: readonly Addr[];
}) {
  const { backend } = useMailbox();
  const id = useId();
  const [text, setText] = useState("");
  const [at, setAt] = useState(0);
  const [open, setOpen] = useState(false);
  const typed = text.trim();
  const found = backend.useContacts(open && typed ? typed : null);
  const have = new Set([...value, ...exclude].map((a) => a.email.toLowerCase()));
  const choices =
    open && typed ? (found ?? []).filter((c) => !have.has(c.email.toLowerCase())).slice(0, 6) : [];
  const active = Math.min(at, choices.length - 1);
  const wrong = !open && typed !== "" && !isEmail(typed);

  const add = (more: readonly Addr[]) => {
    onChange([...value, ...more.filter((a) => !have.has(a.email.toLowerCase()))]);
    setText("");
    setAt(0);
  };
  const take = () => {
    const { valid } = parseAddressList(typed);
    if (valid.length > 0) add(valid);
    return valid.length > 0;
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && choices.length) {
      e.preventDefault();
      setAt((active + (e.key === "ArrowDown" ? 1 : -1) + choices.length) % choices.length);
    } else if (e.key === "Enter" || e.key === "," || (e.key === "Tab" && typed)) {
      if (!typed) {
        if (e.key === ",") e.preventDefault();
        return;
      }
      if (e.key !== "Tab") e.preventDefault();
      const c = choices[active];
      if (c) add([c]);
      else take();
    } else if (e.key === "Backspace" && !text && value.length) onChange(value.slice(0, -1));
    else if (e.key === "Escape" && choices.length) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    }
  };

  return (
    <div className="fo-row fo-people">
      <label className="fo-row__label" htmlFor={id}>
        {label}
      </label>
      <div className="fo-people__list">
        {value.map((a) => (
          <span key={a.email} className="fo-person">
            <span className="fo-person__name" title={a.email}>
              {nameOf(a)}
            </span>
            <button
              type="button"
              className="fo-person__drop"
              aria-label={`Remove ${nameOf(a)}`}
              onClick={() => onChange(value.filter((x) => x !== a))}
            >
              <Icon name="close" width={14} height={14} />
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          id={id}
          className="fo-field"
          type="text"
          role="combobox"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-expanded={choices.length > 0}
          aria-controls={`${id}-list`}
          aria-activedescendant={choices[active] && `${id}-${active}`}
          aria-invalid={wrong || undefined}
          placeholder={value.length === 0 ? "Name or address" : undefined}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
            setAt(0);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => {
            take();
            setOpen(false);
          }}
          onKeyDown={onKeyDown}
        />
        {wrong && <span className="fo-small fo-soft">This is not an address yet.</span>}
      </div>
      {choices.length > 0 && (
        <div id={`${id}-list`} className="fo-pop fo-people__choices" role="listbox" aria-label="People">
          {choices.map((c, i) => (
            // biome-ignore lint/a11y/useKeyWithClickEvents: the field has the keyboard
            <div
              key={c.email}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === active}
              tabIndex={-1}
              className="fo-menu__item"
              data-active={i === active || undefined}
              onPointerMove={() => setAt(i)}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => add([c])}
            >
              <span className="fo-menu__label">{nameOf(c)}</span>
              {c.name && <span className="fo-menu__hint">{c.email}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
