// The three things you can press: a word (`TextAction`), an icon (`IconAction`) and the one filled `Button`.
import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { Icon, type IconName } from "./Icon.tsx";
import { Key, useAriaKeys } from "./keys.tsx";

type Native = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type">;

export interface TextActionProps extends Native {
  children: ReactNode;
  /** Shortcut id shown after the word. The app binds it with `useKeys`. */
  shortcut?: string;
  /** Full ink instead of grey. */
  ink?: boolean;
  /** Underlined at rest: an action inside a sentence. */
  underline?: boolean;
  small?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

export function TextAction({
  children,
  shortcut,
  ink,
  underline,
  small,
  className = "",
  ...rest
}: TextActionProps) {
  const aria = useAriaKeys(shortcut);
  const key = shortcut ? <Key id={shortcut} /> : null;
  return (
    <button
      type="button"
      className={`fo-text ${className}`}
      data-ink={ink || undefined}
      data-underline={underline || undefined}
      data-small={small || undefined}
      aria-keyshortcuts={aria}
      {...rest}
    >
      <span className="fo-text__label">{children}</span>
      {key}
    </button>
  );
}

export interface ButtonProps extends Native {
  children: ReactNode;
  shortcut?: string;
  /** The grey sibling, for the second choice in a dialog. */
  quiet?: boolean;
  /** Looks and reads as held, and still takes the press (it says what is missing). */
  held?: boolean;
  /** Sends the form it is in. */
  submit?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

export function Button({ children, shortcut, quiet, held, submit, className = "", ...rest }: ButtonProps) {
  const aria = useAriaKeys(shortcut);
  return (
    <button
      type={submit ? "submit" : "button"}
      className={`fo-button ${className}`}
      data-quiet={quiet || undefined}
      aria-disabled={held || undefined}
      aria-keyshortcuts={aria}
      {...rest}
    >
      {children}
      {shortcut && <Key id={shortcut} />}
    </button>
  );
}

export interface IconActionProps extends Native {
  icon: IconName;
  label: string;
  shortcut?: string;
  pressed?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

export function IconAction({ icon, label, shortcut, pressed, className = "", ...rest }: IconActionProps) {
  const aria = useAriaKeys(shortcut);
  return (
    <button
      type="button"
      className={`fo-icon ${className}`}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      aria-keyshortcuts={aria}
      {...rest}
    >
      <Icon name={icon} />
    </button>
  );
}
