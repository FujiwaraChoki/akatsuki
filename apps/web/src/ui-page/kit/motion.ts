import { useSyncExternalStore } from "react";

const query = (q: string): MediaQueryList | null => (typeof matchMedia === "function" ? matchMedia(q) : null);

export const reducedMotion = (): boolean => query("(prefers-reduced-motion: reduce)")?.matches ?? false;

/** A media query, live. */
export function useMedia(q: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mq = query(q);
      mq?.addEventListener?.("change", cb);
      return () => mq?.removeEventListener?.("change", cb);
    },
    () => query(q)?.matches ?? false,
    () => false,
  );
}

/** Below this the conversation is a sheet of its own (PAGE.md, iOS). */
export const usePhone = (): boolean => useMedia("(max-width: 720px)");
/** No margins beside the column: notes stand in the text. */
export const useNarrow = (): boolean => useMedia("(max-width: 1019px)");
