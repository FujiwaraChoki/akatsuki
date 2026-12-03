// What Akatsuki remembers about the user, on the web (ARCHITECTURE §12.8). The memory lives in Convex as
// ciphertext (`vault.*`); this module holds the device's side: its hybrid post-quantum key pair (kept like BYO
// keys, in IndexedDB under a non-extractable WebCrypto key, deleted on sign-out), the vault status, the
// decrypted memory, saving, and learning from the user's own sent mail in the background.
import type { Correspondent, Memory, Person, SentSample } from "@akatsuki/ai";
import { recoveryCode } from "@akatsuki/vault";
import {
  announce,
  approveDevice,
  createVault,
  type DeviceIdentity,
  joinWithRecoveryCode,
  loadOrCreateDeviceKeys,
  readMemory,
  type VaultBackend,
  vaultStatus,
  waitingDevices,
  writeMemory,
} from "@akatsuki/vault/sync";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useBackend, useBodies } from "../backend/context.tsx";
import type { Backend, Mutations, ThreadId } from "../backend/types.ts";
import { deviceId, deviceName } from "../lib/ids.ts";
import { onLocalWipe } from "../lib/kv.ts";
import type { BodyLoader } from "../mail/bodyCache.ts";
import { keyStore } from "./keyStore.ts";
import { type AiModule, loadAi } from "./module.ts";
import { visibleText } from "./thread.ts";
import type { UseAi } from "./useAi.ts";
import { localVoice } from "./voice.ts";

/** The key-store entry of this device's vault key pair (never a provider profile id: those are UUIDs). */
const DEVICE_KEYS_ID = "vault-device-keys";

let identity: DeviceIdentity | null = null;
let identityLoading: Promise<DeviceIdentity> | null = null;
const identityListeners = new Set<() => void>();

/** This device's vault identity, created on first use. */
export function deviceIdentity(): Promise<DeviceIdentity> {
  if (identity) return Promise.resolve(identity);
  if (!identityLoading) {
    const keys = keyStore();
    identityLoading = (async () => {
      await keys.load();
      const pair = await loadOrCreateDeviceKeys({
        load: async () => keys.get(DEVICE_KEYS_ID) ?? null,
        save: (value) => keys.set(DEVICE_KEYS_ID, value, true),
      });
      identity = { deviceId: deviceId(), name: deviceName(), keys: pair };
      for (const l of [...identityListeners]) l();
      return identity;
    })().catch((e) => {
      identityLoading = null;
      throw e;
    });
  }
  return identityLoading;
}

/** Sign-out and tests: the next use reads (or creates) the key pair again. */
export function resetDeviceIdentity(): void {
  identity = null;
  identityLoading = null;
  learnedThisSession = false;
  for (const l of [...identityListeners]) l();
}

// Sign-out: the key database is deleted (`wipeLocalData`); drop what this tab still holds of it.
onLocalWipe(() => {
  keyStore().clearMemory();
  resetDeviceIdentity();
});

const subscribeIdentity = (cb: () => void) => {
  identityListeners.add(cb);
  return () => {
    identityListeners.delete(cb);
  };
};

function vaultBackend(m: Mutations): VaultBackend {
  return { enroll: m.vaultEnroll, approve: m.vaultApprove, saveMemory: m.vaultSaveMemory };
}

const todayIn = (tz: string, now: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);

/** Up to 12 of the user's own sent messages newer than `after`, newest first. */
export async function collectSentSamples(
  backend: Pick<Backend, "fetchThread" | "worker">,
  loader: BodyLoader,
  sentIds: readonly ThreadId[],
  after: number,
): Promise<SentSample[]> {
  const samples: SentSample[] = [];
  for (const id of sentIds.slice(0, 12)) {
    const t = await backend.fetchThread(id);
    const mine = t && [...t.messages].reverse().find((x) => x.isOutbound && !x.isDraft);
    if (!mine || mine.date <= after) continue;
    const body =
      loader.cache.peek(mine._id) ?? (await backend.worker.getMessage(mine._id).catch(() => undefined));
    const text = visibleText(body, mine).trim();
    if (text) samples.push({ to: [...mine.to, ...mine.cc].map((a) => a.email), date: mine.date, text });
  }
  return samples;
}

/** One background learning run per session (the vault's `learnedAt` paces it across sessions). */
let learnedThisSession = false;

export type MemoryStatus = "loading" | "none" | "ready" | "waiting";

export function useMemory(ai: UseAi) {
  const backend = useBackend();
  const m = backend.useMutations();
  const me = backend.useMe();
  const loader = useBodies();
  const state = backend.useVaultState(deviceId());
  const id = useSyncExternalStore(
    subscribeIdentity,
    () => identity,
    () => identity,
  );
  useEffect(() => {
    if (!id) void deviceIdentity().catch(() => undefined);
  }, [id]);

  const vault = useMemo(() => (state && id ? vaultStatus(state, id) : null), [state, id]);
  const mod = ai.ai;
  const memory: Memory | null = useMemo(() => {
    if (!mod || !state || vault?.kind !== "ready") return null;
    const text = readMemory(state, vault.vaultKey);
    if (!text) return null;
    try {
      return mod.normalizeMemory(JSON.parse(text));
    } catch {
      return null;
    }
  }, [mod, state, vault]);
  const rev = state?.memory?.rev ?? 0;
  const status: MemoryStatus = !vault ? "loading" : vault.kind;

  // A device without the key publishes its public key so another device can approve it.
  const announced = useRef(false);
  useEffect(() => {
    if (!id || vault?.kind !== "waiting" || vault.enrolled || announced.current) return;
    announced.current = true;
    void announce(vaultBackend(m), id).catch(() => {
      announced.current = false;
    });
  }, [id, vault, m]);

  /** Encrypts and saves; creates the vault when the account has none. One reload-and-retry on a stale write. */
  const save = useCallback(
    async (next: Memory): Promise<boolean> => {
      const who = id ?? (await deviceIdentity());
      const api = vaultBackend(m);
      const text = JSON.stringify(next);
      let key: Uint8Array;
      let base = rev;
      if (vault?.kind === "ready") key = vault.vaultKey;
      else if (!vault || vault.kind === "none") {
        key = (await createVault(api, who)).vaultKey;
        base = 0;
      } else return false;
      const first = await writeMemory(api, who, key, text, base);
      if (first.ok) return true;
      return (await writeMemory(api, who, key, text, first.rev)).ok;
    },
    [id, m, vault, rev],
  );

  const sent = backend.useThreadList(ai.settings.consent.grantedAt ? { labelKey: "sys:sent" } : null);
  const sentIds = useMemo(() => sent.rows.slice(0, 12).map((r) => r._id), [sent.rows]);
  const newestSentAt = sent.rows[0]?.lastMessageAt ?? 0;
  const [learning, setLearning] = useState(false);
  const tz = me?.profile.timezone ?? "UTC";
  const userName = me?.name ?? me?.email ?? "";

  /** Reads new sent mail and updates the memory. Returns what happened, for the settings button. */
  const learnNow = useCallback(
    async (force = false): Promise<"updated" | "nothing" | "unavailable"> => {
      if (ai.status("learn") !== "ready" || vault?.kind === "waiting" || !vault) return "unavailable";
      const lib: AiModule = mod ?? (await loadAi());
      setLearning(true);
      try {
        // A writing style the user already saved (before there was a memory) is kept as the starting point.
        const legacy = ai.settings.voiceProfile ?? localVoice();
        const base: Memory | null =
          memory ??
          (legacy ? { ...lib.EMPTY_MEMORY, voice: legacy.slice(0, lib.MEMORY_LIMITS.voice) } : null);
        const samples = await collectSentSamples(
          backend,
          loader,
          sentIds,
          force ? 0 : (base?.seenUntil ?? 0),
        );
        if (samples.length === 0) return "nothing";
        const now = new Date();
        const vars = {
          userName,
          today: todayIn(tz, now),
          memory: lib.renderMemory(base),
          evidence: lib.renderEvidence(samples),
        };
        const out = (await lib.collectFeature(ai.run("learn", vars))).object;
        const seenUntil = samples.reduce((a, s) => Math.max(a, s.date), base?.seenUntil ?? 0);
        const next: Memory = {
          ...lib.normalizeMemory(out, base ?? undefined),
          learnedAt: now.getTime(),
          seenUntil,
        };
        return (await save(next)) ? "updated" : "unavailable";
      } finally {
        setLearning(false);
      }
    },
    [ai, vault, mod, memory, backend, loader, sentIds, userName, tz, save],
  );

  // In the background, once per session: after consent, when there is new sent mail and the last run is old.
  useEffect(() => {
    if (learnedThisSession || !mod || !state || !vault || vault.kind === "waiting") return;
    if (!ai.settings.consent.grantedAt || ai.status("learn") !== "ready") return;
    if (sentIds.length === 0 || !mod.shouldLearn(memory, newestSentAt, Date.now())) return;
    learnedThisSession = true;
    void learnNow().catch(() => undefined);
  }, [mod, state, vault, ai, sentIds, newestSentAt, memory, learnNow]);

  // Every address the user sends from: the sign-in address, each mailbox and its send-as identities.
  const accounts = backend.useAccounts();
  const identities = backend.useIdentities();
  const person: Person = useMemo(() => {
    const all = [
      me?.email,
      ...(accounts ?? []).map((a) => a.email),
      ...(identities ?? []).map((i) => i.email),
    ];
    const addresses = [...new Set(all.filter((a): a is string => !!a).map((a) => a.toLowerCase()))];
    return { name: userName, addresses };
  }, [userName, me?.email, accounts, identities]);

  return {
    status,
    memory,
    learning,
    person,
    save,
    learnNow,
    /** The code shown on this device while it waits for approval. */
    fingerprint: vault?.kind === "waiting" ? vault.fingerprint : null,
    /** Other devices waiting for the key (only a device that holds it can approve). */
    waiting: useMemo(
      () => (state && vault?.kind === "ready" ? waitingDevices(state, deviceId()) : []),
      [state, vault],
    ),
    recoveryCode: () => (vault?.kind === "ready" ? recoveryCode(vault.vaultKey) : null),
    approve: async (target: { deviceId: string; publicKey: string }) => {
      if (vault?.kind !== "ready" || !id) return;
      await approveDevice(vaultBackend(m), id, vault.vaultKey, target);
    },
    join: async (code: string) => {
      await joinWithRecoveryCode(vaultBackend(m), id ?? (await deviceIdentity()), code);
    },
    startOver: async () => {
      await createVault(vaultBackend(m), id ?? (await deviceIdentity()), { reset: true });
    },
    forget: () => m.vaultForget(),
    dismissDevice: (target: string) => m.vaultRemoveDevice({ deviceId: target }),
  };
}

export type UseMemory = ReturnType<typeof useMemory>;

/** The other people of a conversation, for the `<about_user>` block (at most 12). */
export function otherAddresses(
  addrs: readonly { email: string; name?: string | null }[],
  own: readonly string[],
): { email: string; name?: string | null }[] {
  const mine = new Set(own.map((a) => a.toLowerCase()));
  const seen = new Set<string>();
  const out: { email: string; name?: string | null }[] = [];
  for (const a of addrs) {
    const email = a.email.trim().toLowerCase();
    if (!email || mine.has(email) || seen.has(email)) continue;
    seen.add(email);
    out.push({ email, name: a.name ?? null });
    if (out.length === 12) break;
  }
  return out;
}

/** Joins the people of a conversation with what the account knows about them (`vault.correspondents`). */
export function correspondentsFor(
  people: readonly { email: string; name?: string | null }[],
  known:
    | readonly { email: string; name?: string; sentCount: number; receivedCount: number; vip: boolean }[]
    | undefined,
): Correspondent[] {
  const by = new Map((known ?? []).map((k) => [k.email, k]));
  return people.map((p) => {
    const k = by.get(p.email);
    return {
      email: p.email,
      name: p.name ?? k?.name ?? null,
      ...(k ? { sentCount: k.sentCount, receivedCount: k.receivedCount, vip: k.vip } : {}),
    };
  });
}
