// Sender avatars (D-140). The signed-in mail provider owns the cache, including pending requests, so a late
// response can never land in another session or overwrite the result of a change in photo permissions.
import type { Avatar } from "@akatsuki/wire";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useMail } from "../state/mail";
import { requireWorker } from "./clients";

async function lookup(emails: string[]) {
  return (await requireWorker().avatars({ emails })).avatars;
}

/** The known avatar per lowercased address (`null` = initials; absent = not known yet, also initials). */
export function useAvatars(
  emails: readonly (string | null | undefined)[],
): ReadonlyMap<string, Avatar | null> {
  const { avatarCache: cache, entitled } = useMail();
  const version = useSyncExternalStore(cache.subscribe, cache.getVersion, cache.getVersion);
  const key = [...new Set(emails.flatMap((e) => (e ? [e.trim().toLowerCase()] : [])))].sort().join("\n");
  const list = useMemo(() => (key && entitled ? key.split("\n") : []), [key, entitled]);

  useEffect(() => {
    void cache.request(list, lookup);
  }, [cache, list]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: version signals a new batch of answers
  return useMemo(() => {
    const out = new Map<string, Avatar | null>();
    for (const e of list) {
      const avatar = cache.get(e);
      if (avatar !== undefined) out.set(e, avatar);
    }
    return out;
  }, [cache, list, version]);
}
