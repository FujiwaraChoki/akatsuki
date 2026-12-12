// Short feedback for actions without an undo toast, such as copying a verification code.
import { useSyncExternalStore } from "react";

export const ECHO_MS = 4000;

let current: string | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const emit = () => {
  for (const l of listeners) l();
};

/** Shows `text` in the status pill for four seconds. */
export function echo(text: string): void {
  current = text;
  clearTimeout(timer);
  timer = setTimeout(() => {
    current = null;
    emit();
  }, ECHO_MS);
  emit();
}

export function useEcho(): string | null {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
    () => null,
  );
}
