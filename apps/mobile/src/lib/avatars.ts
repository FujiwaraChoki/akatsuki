// Sender avatars (D-140): contact photos and domain logos from the sync worker (`POST /v1/avatars`, at most 50
// addresses a call). Answers are kept in memory for this app session (the URLs are signed and expire, so they are
// not written to disk) and asked for in batches; any failure leaves those senders on initials and is not retried
// until the cache entry ages out.
import type { Avatar } from "@akatsuki/wire";
import { useEffect, useMemo, useState } from "react";
import { avatarBatches } from "../vm/home";
import { worker } from "./clients";

/** How long an answer (a URL or "no picture") is trusted; the signed URLs outlive this. */
const TTL_MS = 30 * 60_000;

const cache = new Map<string, { avatar: Avatar | null; at: number }>();
const inFlight = new Set<string>();
const listeners = new Set<() => void>();

const fresh = (email: string) => {
  const hit = cache.get(email);
  return !!hit && Date.now() - hit.at < TTL_MS;
};

function store(emails: readonly string[], answer: Record<string, Avatar | null>) {
  const at = Date.now();
  for (const e of emails) cache.set(e, { avatar: answer[e] ?? null, at });
  for (const l of listeners) l();
}

async function fetchBatch(emails: string[]) {
  for (const e of emails) inFlight.add(e);
  try {
    if (!worker) throw new Error("no worker");
    const res = await worker.avatars({ emails });
    store(emails, res.avatars ?? {});
  } catch {
    // The endpoint may be missing or down: initials it is.
    store(emails, {});
  } finally {
    for (const e of emails) inFlight.delete(e);
  }
}

/** The known avatar per lowercased address (`null` = initials; absent = not known yet, also initials). */
export function useAvatars(
  emails: readonly (string | null | undefined)[],
): ReadonlyMap<string, Avatar | null> {
  const [version, setVersion] = useState(0);
  const key = [...new Set(emails.flatMap((e) => (e ? [e.toLowerCase()] : [])))].sort().join(",");

  useEffect(() => {
    const l = () => setVersion((v) => v + 1);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);

  useEffect(() => {
    if (!key) return;
    const batches = avatarBatches(key.split(","), (e) => fresh(e) || inFlight.has(e));
    for (const b of batches) fetchBatch(b).catch(() => {});
  }, [key]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` is the trigger (the cache changed)
  return useMemo(() => {
    const out = new Map<string, Avatar | null>();
    if (!key) return out;
    for (const e of key.split(",")) {
      const hit = cache.get(e);
      if (hit) out.set(e, hit.avatar);
    }
    return out;
  }, [key, version]);
}
