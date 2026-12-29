// Layout follows the width of the window in CSS; behaviour follows it here.
import { useSyncExternalStore } from "react";

const media = (query: string) => (typeof matchMedia === "function" ? matchMedia(query) : null);

export const useMedia = (query: string): boolean =>
  useSyncExternalStore(
    (cb) => {
      const mq = media(query);
      mq?.addEventListener?.("change", cb);
      return () => mq?.removeEventListener?.("change", cb);
    },
    () => media(query)?.matches ?? false,
    () => false,
  );

/** A phone is a narrow window. */
export const usePhone = (): boolean => useMedia("(max-width: 640px)");
