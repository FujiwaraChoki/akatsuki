// The two things that can be pressed: a plain word, and the one button that counts.
import type { ButtonHTMLAttributes, KeyboardEvent, Ref } from "react";
import { cx } from "./cx.ts";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & { ref?: Ref<HTMLButtonElement> };

/**
 * A word that does something. `full` ink for the ones that matter, `inline` inside a running sentence. Browsers lay
 * out a `<button>` as a box even when it is told to be inline, so a long one would tear the sentence apart: inside a
 * sentence it is a span with the behaviour of a button.
 */
export function Word({ full, inline, className, ...rest }: Props & { full?: boolean; inline?: boolean }) {
  const names = cx(inline ? "pa-inline" : "pa-word", full && "pa-word--full", className);
  if (!inline) return <button type="button" className={names} {...rest} />;
  const { disabled, type: _, ...span } = rest;
  return (
    // biome-ignore lint/a11y/useSemanticElements: see above
    <span
      {...(span as object)}
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled || undefined}
      className={names}
      onKeyDown={pressKeys}
    />
  );
}

/** Enter and Space press it, as they do a button. */
export const pressKeys = (e: KeyboardEvent<HTMLElement>): void => {
  // Ctrl+Enter is somebody else's.
  if ((e.key !== "Enter" && e.key !== " ") || e.ctrlKey || e.metaKey || e.altKey) return;
  e.preventDefault();
  if (!e.repeat) e.currentTarget.click();
};

/** One per view. Crimson (`send`) only sends mail. `held` keeps it focusable while something is missing. */
export function Button({ send, held, className, ...rest }: Props & { send?: boolean; held?: boolean }) {
  return (
    <button
      type="button"
      className={cx("pa-button", send && "pa-button--send", className)}
      aria-disabled={held || undefined}
      {...rest}
    />
  );
}
