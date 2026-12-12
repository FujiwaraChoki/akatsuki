// One in-memory avatar cache per signed-in session and set of contact photo permissions. The signed URLs
// outlive the cache and never go to disk.
import { avatarColors } from "@akatsuki/tokens";
import type { Avatar } from "@akatsuki/wire";
import { avatarBatches } from "./home.ts";

const TTL_MS = 30 * 60_000;

/** Only the active grants affect the cache. Routine mailbox syncs must not discard it. */
export function avatarGrants(
  accounts: readonly { _id: string; status: string; grantedScopes?: readonly string[] }[],
): string {
  return accounts
    .filter((a) => a.status !== "removing" && a.grantedScopes?.length)
    .map((a) => `${a._id}:${[...a.grantedScopes!].sort().join(",")}`)
    .sort()
    .join(";");
}

type Lookup = (emails: string[]) => Promise<Record<string, Avatar | null>>;

export class AvatarCache {
  private readonly entries = new Map<string, { avatar: Avatar | null; at: number }>();
  private readonly inFlight = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private version = 0;

  constructor(private readonly photos: boolean) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getVersion = () => this.version;

  get(email: string) {
    const hit = this.entries.get(email);
    return hit && Date.now() - hit.at < TTL_MS ? hit.avatar : undefined;
  }

  async request(emails: readonly string[], lookup: Lookup) {
    const batches = avatarBatches(emails, (e) => this.get(e) !== undefined || this.inFlight.has(e));
    await Promise.all(
      batches.map(async (batch) => {
        for (const e of batch) this.inFlight.add(e);
        let answer: Record<string, Avatar | null> = {};
        try {
          answer = await lookup(batch);
        } catch {
          // An unavailable worker leaves these senders on initials until the next refresh.
        }
        const at = Date.now();
        for (const e of batch) {
          const value = answer[e] ?? null;
          const avatar = value?.kind === "photo" && !this.photos ? null : value;
          this.entries.set(e, { avatar, at });
          this.inFlight.delete(e);
        }
        this.version++;
        for (const listener of this.listeners) listener();
      }),
    );
  }
}

// Use the shared sender palette in the list, reader, composer and on other clients.
export function avatarTone(email: string, mode: "light" | "dark") {
  const { bg, fg } = avatarColors(mode, email.trim().toLowerCase());
  return { background: bg, foreground: fg };
}
