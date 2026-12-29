// Controls that stand inside a sentence: a place to type, and a word that can be swapped for another.
import { type ComponentProps, type ReactNode, useEffect, useRef, useState } from "react";
import { cx } from "./cx.ts";
import { Item, Menu, useMenu } from "./Menu.tsx";
import { Word } from "./Word.tsx";

/** A field in a sentence. `label` is what a screen reader hears; the sentence says it to everyone else. */
export function Field({ label, className, ...rest }: ComponentProps<"input"> & { label: string }) {
  return (
    <input
      aria-label={label}
      className={cx("pa-field", className)}
      spellCheck={false}
      autoCapitalize="off"
      {...rest}
    />
  );
}

/**
 * A field that saves when the person has finished: on Enter and when they leave it. Escape puts the old words back.
 * `save` may refuse by throwing; then the old words come back as well.
 */
export function Saved({
  value,
  save,
  label,
  empty = true,
  ...rest
}: Omit<ComponentProps<"input">, "value" | "onChange"> & {
  value: string;
  save: (next: string) => Promise<unknown>;
  label: string;
  /** False: it may not be left empty. */
  empty?: boolean;
}) {
  const [text, setText] = useState(value);
  const typing = useRef(false);
  const back = useRef(false);
  useEffect(() => {
    if (!typing.current) setText(value);
  }, [value]);
  const done = async () => {
    typing.current = false;
    const next = text.trim();
    if (back.current || next === value || (!next && !empty)) {
      back.current = false;
      return setText(value);
    }
    try {
      await save(next);
    } catch {
      setText(value);
    }
  };
  return (
    <Field
      label={label}
      value={text}
      onFocus={() => {
        typing.current = true;
      }}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => void done()}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur();
        if (e.key === "Escape") {
          e.stopPropagation();
          back.current = true;
          e.currentTarget.blur();
        }
      }}
      {...rest}
    />
  );
}

export interface Option<T> {
  value: T;
  /** How it reads in the sentence. */
  label: string;
  /** What it means, in the menu. */
  hint?: ReactNode;
}

/** One word of a sentence that can be another one. */
export function Choice<T extends string | number | boolean>({
  value,
  options,
  onChange,
  label,
  placeholder = "choose",
}: {
  value: T | undefined;
  options: readonly Option<T>[];
  onChange: (value: T) => void;
  label: string;
  placeholder?: string;
}) {
  const menu = useMenu();
  const now = options.find((o) => o.value === value);
  return (
    <>
      <Word
        inline
        ref={menu.anchor}
        aria-haspopup="menu"
        aria-expanded={menu.open}
        aria-label={`${label}: ${now?.label ?? placeholder}`}
        onClick={menu.toggle}
      >
        {now?.label ?? placeholder}
      </Word>
      {menu.open && (
        <Menu label={label} anchor={menu.anchor.current} onClose={menu.close}>
          <p className="pa-menu__title">{label}</p>
          {options.map((o) => (
            <Item
              key={String(o.value)}
              checked={o.value === value}
              autoFocus={o.value === value}
              hint={o.hint}
              onSelect={() => {
                menu.close();
                if (o.value !== value) onChange(o.value);
              }}
            >
              {o.label}
            </Item>
          ))}
        </Menu>
      )}
    </>
  );
}
