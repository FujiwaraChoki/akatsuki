// `useAvatars(emails)`: the avatar (contact photo or company logo) of each address, or `null` for initials
// (D-140). Addresses not answered yet are absent from the map; render initials until they arrive.
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useBackend } from "../backend/context.tsx";
import { type Avatar, avatarCacheFor, avatarScope, normalizeEmail } from "./cache.ts";

export function useAvatars(emails: readonly string[]): Map<string, Avatar | null> {
  const backend = useBackend();
  const me = backend.useMe();
  const cache = avatarCacheFor(backend.worker);
  const scope = me ? avatarScope(me.userId, me.profile.prefs.contactPhotos === true) : null;
  const joined = emails.join("\n");
  const list = useMemo(() => {
    const set = new Set<string>();
    for (const e of joined.split("\n")) {
      const n = normalizeEmail(e);
      if (n) set.add(n);
    }
    return [...set];
  }, [joined]);
  const version = useSyncExternalStore(cache.subscribe, cache.getVersion, cache.getVersion);

  // biome-ignore lint/correctness/useExhaustiveDependencies: request missing addresses after cache invalidation
  useEffect(() => {
    if (scope && list.length) cache.request(scope, list);
  }, [cache, scope, list, version]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: version is the cache's change signal
  return useMemo(() => {
    const out = new Map<string, Avatar | null>();
    if (!scope) return out;
    for (const e of list) {
      const v = cache.peek(scope, e);
      if (v !== undefined) out.set(e, v);
    }
    return out;
  }, [cache, scope, list, version]);
}

/** The cache behind `useAvatars`, for settings (forget photos when they are turned off). */
export function useAvatarCache() {
  return avatarCacheFor(useBackend().worker);
}
