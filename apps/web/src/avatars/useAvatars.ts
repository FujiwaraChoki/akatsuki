// `useAvatars(emails)`: the avatar (contact photo or company logo) of each address, or `null` for initials
// (D-140). Addresses not answered yet are absent from the map; render initials until they arrive.
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { useBackend } from "../backend/context.tsx";
import { type Avatar, avatarCacheFor, avatarScope, normalizeEmail } from "./cache.ts";

const EMPTY_AVATARS = new Map<string, Avatar | null>();
const NO_UNSUB = () => {};

/** Single-email subscription: only re-renders when this address's avatar changes. */
export function useAvatar(email: string): Avatar | null | undefined {
  const backend = useBackend();
  const me = backend.useMe();
  const cache = avatarCacheFor(backend.worker);
  const scope = me ? avatarScope(me.userId, me.profile.prefs.contactPhotos === true) : null;
  const normalized = normalizeEmail(email);

  const subscribe = useCallback(
    (cb: () => void) => (scope && normalized ? cache.subscribeKey(scope, normalized, cb) : NO_UNSUB),
    [cache, scope, normalized],
  );
  const getSnapshot = useCallback(
    () => (scope && normalized ? cache.peek(scope, normalized) : null),
    [cache, scope, normalized],
  );
  const avatar = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  useEffect(() => {
    if (scope && normalized && avatar === undefined) cache.request(scope, [normalized]);
  }, [cache, scope, normalized, avatar]);

  return avatar;
}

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

  const subscribe = useCallback(
    (cb: () => void) => (scope && list.length > 0 ? cache.subscribeKeys(scope, list, cb) : NO_UNSUB),
    [cache, scope, list],
  );

  const snapRef = useRef<Map<string, Avatar | null>>(EMPTY_AVATARS);
  const getSnapshot = useCallback((): Map<string, Avatar | null> => {
    if (!scope || list.length === 0) return EMPTY_AVATARS;
    const prev = snapRef.current;
    let count = 0;
    let same = true;
    for (const e of list) {
      const v = cache.peek(scope, e);
      if (v !== undefined) {
        count++;
        if (same && (!prev.has(e) || prev.get(e) !== v)) same = false;
      }
    }
    if (same && prev.size === count) return prev;
    const next = new Map<string, Avatar | null>();
    for (const e of list) {
      const v = cache.peek(scope, e);
      if (v !== undefined) next.set(e, v);
    }
    snapRef.current = next;
    return next;
  }, [cache, scope, list]);

  const map = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  useEffect(() => {
    if (scope && list.length && map.size < list.length) cache.request(scope, list);
  }, [cache, scope, list, map]);

  return map;
}

/** The cache behind `useAvatars`, for settings (forget photos when they are turned off). */
export function useAvatarCache() {
  return avatarCacheFor(useBackend().worker);
}
