// Demo builds only: `?show=<name>` opens a screen with one thing already open, so that a state which needs a finger
// can be photographed (scripts/redesign/ios.sh shot). The names are in ui-focus/README.md.
import { useLocalSearchParams } from "expo-router";
import { useEffect, useRef } from "react";

export const DEMO = process.env.EXPO_PUBLIC_DEMO === "1";

/** What `show=changed` asks for. Empty in a real build. */
export const EXAMPLE_CHANGE = process.env.EXPO_PUBLIC_DEMO === "1" ? "add that I am away on Friday" : "";

export function useShow(): string | null {
  const { show } = useLocalSearchParams<{ show?: string }>();
  return DEMO && typeof show === "string" ? show : null;
}

/** Runs `then` once, after the screen has settled, when the link asked for `name`. */
export function useShown(name: string, ready: boolean, then: () => void, delay = 350): void {
  const show = useShow();
  const done = useRef(false);
  const run = useRef(then);
  run.current = then;
  const wanted = show === name && ready;
  useEffect(() => {
    if (!wanted || done.current) return;
    const id = setTimeout(() => {
      done.current = true;
      run.current();
    }, delay);
    return () => clearTimeout(id);
  }, [wanted, delay]);
}
