// A list with one line to type into: times, labels, templates, people to jump to. Focus stays in the field; the
// arrows move through the options and Enter takes one.
import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Icon } from "./Icon.tsx";
import { type Anchor, Layer } from "./Layer.tsx";

export interface PickOption {
  id: string;
  label: string;
  hint?: string;
  checked?: boolean;
  onPick: () => void;
}

export interface PickerProps {
  open: boolean;
  onClose: () => void;
  label: string;
  placeholder: string;
  anchor?: Anchor;
  align?: "start" | "end";
  /** The options for what is typed so far; the first one is chosen by Enter. */
  options: (query: string) => readonly PickOption[];
  /** Shown when there are no options. */
  empty?: (query: string) => ReactNode;
  /** Stays open after a pick (labels). */
  keepOpen?: boolean;
  foot?: ReactNode;
}

export function Picker(props: PickerProps) {
  return (
    <Layer
      open={props.open}
      onClose={props.onClose}
      label={props.label}
      anchor={props.anchor}
      align={props.align}
      className="fo-pick"
    >
      {props.open && <PickerBody {...props} />}
    </Layer>
  );
}

function PickerBody({ label, placeholder, options, empty, keepOpen, foot, onClose }: PickerProps) {
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const rows = options(query);
  const active = Math.min(at, rows.length - 1);
  useEffect(() => {
    list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active]);
  const pick = (o: PickOption | undefined) => {
    if (!o) return;
    if (!keepOpen) onClose();
    o.onPick();
    if (keepOpen) setQuery("");
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (rows.length) setAt((active + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      pick(rows[active]);
    }
  };
  return (
    <>
      <div className="fo-pick__field">
        <input
          data-autofocus
          className="fo-field"
          type="text"
          role="combobox"
          aria-label={label}
          aria-expanded="true"
          aria-controls={id}
          aria-activedescendant={rows[active] && `${id}-${active}`}
          autoComplete="off"
          spellCheck={false}
          placeholder={placeholder}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setAt(0);
          }}
          onKeyDown={onKeyDown}
        />
      </div>
      <div ref={list} id={id} role="listbox" aria-label={label}>
        {rows.map((o, i) => (
          // biome-ignore lint/a11y/useKeyWithClickEvents: the field above has the keyboard
          <div
            key={o.id}
            id={`${id}-${i}`}
            role="option"
            aria-selected={i === active}
            aria-checked={o.checked}
            tabIndex={-1}
            className="fo-menu__item"
            data-active={i === active || undefined}
            onPointerMove={() => i !== active && setAt(i)}
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => pick(o)}
          >
            <span className="fo-menu__label">{o.label}</span>
            {o.hint && <span className="fo-menu__hint">{o.hint}</span>}
            {o.checked && (
              <span className="fo-menu__tick">
                <Icon name="check" width={16} height={16} />
              </span>
            )}
          </div>
        ))}
      </div>
      {rows.length === 0 && empty && <p className="fo-pick__foot fo-small fo-faint">{empty(query)}</p>}
      {foot && <p className="fo-pick__foot fo-small fo-faint">{foot}</p>}
    </>
  );
}
