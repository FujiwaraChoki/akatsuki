// Rows of a form: a grey word on the left, and what you write on the right. A choice between words is a row too.
import { type InputHTMLAttributes, type ReactNode, type Ref, useId } from "react";
import { TextAction } from "./controls.tsx";

export function RowField({
  label,
  value,
  onText,
  after,
  ref,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value"> & {
  label: string;
  value: string;
  onText: (v: string) => void;
  after?: ReactNode;
  ref?: Ref<HTMLInputElement>;
}) {
  const id = useId();
  return (
    <div className="fo-row">
      <label className="fo-row__label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        ref={ref}
        className="fo-field"
        autoComplete="off"
        {...rest}
        value={value}
        onChange={(e) => onText(e.target.value)}
      />
      {after}
    </div>
  );
}

export interface Option<T extends string> {
  id: T;
  label: string;
}

/** Two to four words side by side; the one that holds is in full ink and underlined, as the stances are. */
export function Words<T extends string>({
  label,
  options,
  value,
  onPick,
  disabled,
}: {
  label: string;
  options: readonly Option<T>[];
  value: T | null;
  onPick: (id: T) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset className="fo-choice">
      <legend className="fo-sr">{label}</legend>
      {options.map((o) => (
        <TextAction
          key={o.id}
          className="fo-stance"
          aria-pressed={o.id === value}
          disabled={disabled}
          onClick={() => o.id !== value && onPick(o.id)}
        >
          {o.label}
        </TextAction>
      ))}
    </fieldset>
  );
}

export function RowChoice<T extends string>({
  label,
  ...rest
}: { label: string } & Omit<Parameters<typeof Words<T>>[0], "label">) {
  return (
    <div className="fo-row">
      <span className="fo-row__label">{label}</span>
      <Words label={label} {...rest} />
    </div>
  );
}
