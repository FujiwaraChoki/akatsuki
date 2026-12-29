// Moving the keyboard into something that is only there after a change.
import { flushSync } from "react-dom";

/**
 * Makes the change, and puts the focus where it belongs before the next key arrives. Waiting for a frame would let a
 * fast typist's first letters reach the shortcuts: "He" would put the conversation off and archive it.
 */
export function thenFocus(change: () => void, focus: () => void): void {
  flushSync(change);
  focus();
}

/** The same for something that may take a few frames to be there (a letter that is still loading). */
export function whenThere<T>(find: () => T | null | undefined, use: (it: T) => void, frames = 30): void {
  const it = find();
  if (it) use(it);
  else if (frames > 0) requestAnimationFrame(() => whenThere(find, use, frames - 1));
}
