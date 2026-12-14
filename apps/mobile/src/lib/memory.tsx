// What Akatsuki remembers about the user, on this phone (ARCHITECTURE §12.8). The memory lives in Convex as
// ciphertext; this provider holds the device's hybrid post-quantum key pair (SecureStore), works out whether the
// device can read the vault, decrypts the memory, saves edits, and keeps the memory current by learning from the
// user's own sent mail in the background. Every packages/vault call gets expo-crypto's random source: Hermes
// is not guaranteed to have `crypto.getRandomValues`.
import { type FeatureContext, learn, type Memory, shouldLearn } from "@akatsuki/ai";
import type { Id } from "@akatsuki/convex";
import { api } from "@akatsuki/convex";
import { SYS } from "@akatsuki/mail-model";
import { type RandomBytes, recoveryCode as recoveryCodeOf } from "@akatsuki/vault";
import {
  announce,
  approveDevice,
  createVault,
  type DeviceIdentity,
  joinWithRecoveryCode,
  loadOrCreateDeviceKeys,
  readMemory,
  type VaultBackend,
  type VaultStateView,
  vaultStatus,
  waitingDevices,
  writeMemory,
} from "@akatsuki/vault/sync";
import { useMutation, useQuery } from "convex/react";
import { getRandomBytes } from "expo-crypto";
import * as Network from "expo-network";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useMail } from "../state/mail";
import {
  joinDeviceRecord,
  mergeMemory,
  parseMemory,
  type SentCandidate,
  seedMemory,
  sentSamples,
  splitDeviceRecord,
  VAULT_PUBLIC_KEY,
  VAULT_SECRET_KEY,
} from "../vm/assistant";
import { visibleText } from "../vm/threadAi";
import { type AiEnv, aiStatusText, useAiEnv } from "./ai";
import { cachedBody, rememberBody } from "./bodies";
import { convex, worker } from "./clients";
import { deviceName, getDeviceId } from "./device";
import { errorText } from "./errors";
import { secureGet, secureSet } from "./secure";

const random: RandomBytes = (n) => getRandomBytes(n);

const deviceKeyStorage = {
  async load() {
    return joinDeviceRecord(await secureGet(VAULT_SECRET_KEY), await secureGet(VAULT_PUBLIC_KEY));
  },
  async save(value: string) {
    const parts = splitDeviceRecord(value);
    if (!parts) throw new Error("bad device key record");
    await secureSet(VAULT_PUBLIC_KEY, parts.public);
    await secureSet(VAULT_SECRET_KEY, parts.secret);
  },
};

export interface WaitingDevice {
  deviceId: string;
  name: string;
  publicKey: string;
  fingerprint: string;
}

export interface MemoryApi {
  /** `loading` until the vault state and this device's key are known. */
  status: "loading" | "none" | "ready" | "waiting";
  /** The code of this device's key, compared by the user when another device approves it. */
  fingerprint: string | null;
  /** The decrypted memory (null when there is none, or this device cannot read it). */
  memory: Memory | null;
  /** Other devices waiting for the key. */
  waiting: WaitingDevice[];
  learning: boolean;
  save(memory: Memory): Promise<void>;
  /** Learns from sent mail now. Resolves to a sentence when it could not, else null. */
  learnNow(): Promise<string | null>;
  forget(): Promise<void>;
  recoveryCode(): string | null;
  approve(device: WaitingDevice): Promise<void>;
  joinWithCode(code: string): Promise<void>;
  /** A new key on this device: the old memory is dropped and the other devices wait again. */
  startOver(): Promise<void>;
}

const NOT_MOUNTED: MemoryApi = {
  status: "loading",
  fingerprint: null,
  memory: null,
  waiting: [],
  learning: false,
  save: async () => {},
  learnNow: async () => null,
  forget: async () => {},
  recoveryCode: () => null,
  approve: async () => {},
  joinWithCode: async () => {},
  startOver: async () => {},
};

const Ctx = createContext<MemoryApi>(NOT_MOUNTED);

export function useMemory(): MemoryApi {
  return useContext(Ctx);
}

const SENT_THREADS = 20;

/** The user's own recent messages, newest threads first: the last outbound message of each Sent thread. */
async function collectSent(
  seenUntil: number,
  persist: boolean,
  wanted: number,
): Promise<{ candidates: SentCandidate[]; newest: number }> {
  if (!convex) return { candidates: [], newest: 0 };
  const page = await convex.query(api.mail.listThreads, {
    view: { labelKey: SYS.sent },
    paginationOpts: { numItems: SENT_THREADS, cursor: null },
  });
  const candidates: SentCandidate[] = [];
  let newest = 0;
  const CONCURRENCY = 5;
  for (let i = 0; i < page.page.length && candidates.length < wanted; i += CONCURRENCY) {
    const chunk = page.page.slice(i, i + CONCURRENCY);
    const results = await Promise.all(
      chunk.map(async (row) => {
        const detail = await convex!
          .query(api.mail.getThread, { threadId: row._id as Id<"threads"> })
          .catch(() => null);
        const mine = detail?.messages.filter((m) => m.isOutbound && !m.isDraft).at(-1);
        if (!mine) return null;
        if (mine.date <= seenUntil) return { date: mine.date, candidate: null };
        const id = mine._id as string;
        let body = await cachedBody(id, persist).catch(() => null);
        if (!body && worker) {
          body = await worker.getMessage(mine._id as never).catch(() => null);
          if (body) await rememberBody(body, persist).catch(() => {});
        }
        return {
          date: mine.date,
          candidate: { to: mine.to, cc: mine.cc, date: mine.date, text: visibleText(body, mine.snippet) },
        };
      }),
    );
    for (const r of results) {
      if (!r) continue;
      newest = Math.max(newest, r.date);
      if (r.candidate && candidates.length < wanted) candidates.push(r.candidate);
    }
  }
  return { candidates, newest };
}

async function onWifi(): Promise<boolean> {
  try {
    const net = await Network.getNetworkStateAsync();
    return net.type === Network.NetworkStateType.WIFI && net.isInternetReachable !== false;
  } catch {
    return false;
  }
}

export function MemoryProvider({ children }: { children: ReactNode }) {
  const mail = useMail();
  const ai = useAiEnv();
  const consented = ai.settings.consent.grantedAt !== undefined;
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [identity, setIdentity] = useState<DeviceIdentity | null>(null);
  const [learning, setLearning] = useState(false);
  const state = useQuery(api.vault.state, deviceId ? { deviceId } : "skip") as VaultStateView | undefined;
  const enrollMut = useMutation(api.vault.enroll);
  const approveMut = useMutation(api.vault.approve);
  const saveMut = useMutation(api.vault.saveMemory);
  const forgetMut = useMutation(api.vault.forget);

  const backend = useMemo<VaultBackend>(
    () => ({
      enroll: (args) => enrollMut(args),
      approve: (args) => approveMut(args),
      saveMemory: (args) => saveMut(args),
    }),
    [enrollMut, approveMut, saveMut],
  );

  useEffect(() => {
    getDeviceId()
      .then(setDeviceId)
      .catch(() => {});
  }, []);

  // The key pair is made only once it is needed: AI is on, or the account already has a vault.
  const needKeys = !!deviceId && !identity && (consented || (state?.keyId ?? null) !== null);
  useEffect(() => {
    if (!needKeys || !deviceId) return;
    let alive = true;
    loadOrCreateDeviceKeys(deviceKeyStorage, random)
      .then((keys) => {
        if (alive) setIdentity({ deviceId, name: deviceName(), keys });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [needKeys, deviceId]);

  const vault = useMemo(() => (state && identity ? vaultStatus(state, identity) : null), [state, identity]);

  // Waiting and not yet listed: publish the public key so another device can approve this one.
  const announced = useRef<string | null>(null);
  useEffect(() => {
    if (!identity || vault?.kind !== "waiting" || vault.enrolled) return;
    if (announced.current === vault.fingerprint) return;
    announced.current = vault.fingerprint;
    announce(backend, identity).catch(() => {
      announced.current = null;
    });
  }, [vault, identity, backend]);

  const stored = useMemo(
    () => (state && vault?.kind === "ready" ? parseMemory(readMemory(state, vault.vaultKey)) : null),
    [state, vault],
  );
  const voiceProfile = ai.settings.voiceProfile;
  const memory = useMemo(() => {
    if (vault?.kind === "waiting") return null;
    const seeded = seedMemory(stored, voiceProfile);
    return stored === null && seeded.voice === "" ? null : seeded;
  }, [stored, voiceProfile, vault?.kind]);

  // The latest values for the async flows below.
  const live = useRef({ state, vault, identity, memory, stored });
  live.current = { state, vault, identity, memory, stored };

  const save = useCallback(
    async (next: Memory) => {
      const { identity: me, vault: v, state: s } = live.current;
      if (!me || !v || !s) throw new Error("Your memory is still loading.");
      if (v.kind === "waiting") throw new Error("This device cannot read your memory yet.");
      const key = v.kind === "ready" ? v.vaultKey : (await createVault(backend, me, { random })).vaultKey;
      const baseRev = v.kind === "ready" ? (s.memory?.rev ?? 0) : 0;
      const first = await writeMemory(backend, me, key, JSON.stringify(next), baseRev, random);
      if (first.ok) return;
      // Another device saved in between: read what it stored, lay this edit over it, save on its revision.
      const fresh = (await convex?.query(api.vault.state, { deviceId: me.deviceId })) as
        | VaultStateView
        | undefined;
      const remote = fresh ? parseMemory(readMemory(fresh, key)) : null;
      const again = await writeMemory(
        backend,
        me,
        key,
        JSON.stringify(mergeMemory(remote, next)),
        fresh?.memory?.rev ?? first.rev,
        random,
      );
      if (!again.ok) throw new Error("Your memory changed on another device. Try again.");
    },
    [backend],
  );

  const aiRef = useRef<AiEnv>(ai);
  aiRef.current = ai;
  const persist = mail.prefs?.cacheBodiesOnDevice ?? true;
  const timeZone = mail.timeZone;
  const running = useRef(false);

  /** `auto`: the background run, which is silent, daily at most, and only reads newer mail. */
  const runLearn = useCallback(
    async (auto: boolean): Promise<string | null> => {
      if (running.current) return null;
      const env = aiRef.current;
      const { vault: v, memory: current } = live.current;
      if (!v || v.kind === "waiting") return "This device cannot read your memory yet.";
      let status: Awaited<ReturnType<AiEnv["check"]>>;
      try {
        status = await env.check("learn");
      } catch (e) {
        return errorText(e);
      }
      if (status !== "ready") return aiStatusText(status);
      running.current = true;
      setLearning(true);
      try {
        const seenUntil = current?.seenUntil ?? 0;
        const { candidates, newest } = await collectSent(seenUntil, persist, 12);
        if (auto && !shouldLearn(current, newest, Date.now())) return null;
        const samples = sentSamples(candidates, seenUntil);
        if (samples.length === 0) return "There is no new sent mail to learn from.";
        const ctx: FeatureContext = await env.context();
        const next = await learn(
          { userName: env.userName, timezone: timeZone, memory: current, samples },
          ctx,
        );
        await save(next);
        return null;
      } catch (e) {
        return errorText(e);
      } finally {
        running.current = false;
        setLearning(false);
      }
    },
    [persist, timeZone, save],
  );

  // Background learning: once per session, on Wi-Fi, never while this device waits for the key.
  const autoRan = useRef(false);
  const learnReady = ai.loaded && consented && ai.quickStatus("learn") === "ready";
  const vaultKind = vault?.kind ?? null;
  const learnedAt = memory?.learnedAt ?? 0;
  useEffect(() => {
    if (autoRan.current || !learnReady || !mail.entitled) return;
    if (vaultKind !== "none" && vaultKind !== "ready") return;
    // Cheap precheck: a memory that learned today is not looked at again.
    if (learnedAt > 0 && Date.now() - learnedAt < 24 * 60 * 60 * 1000) return;
    autoRan.current = true;
    const id = setTimeout(() => {
      void onWifi().then((ok) => {
        if (ok) void runLearn(true);
      });
    }, 4000);
    return () => clearTimeout(id);
  }, [learnReady, mail.entitled, vaultKind, learnedAt, runLearn]);

  const value = useMemo<MemoryApi>(() => {
    const status: MemoryApi["status"] =
      state === undefined || (state.keyId !== null && !vault) ? "loading" : (vault?.kind ?? "none");
    return {
      status,
      fingerprint: vault?.kind === "waiting" ? vault.fingerprint : null,
      memory,
      waiting: state && deviceId && vault?.kind === "ready" ? waitingDevices(state, deviceId) : [],
      learning,
      save,
      learnNow: () => runLearn(false),
      forget: async () => {
        await forgetMut({});
      },
      recoveryCode: () => {
        const v = live.current.vault;
        return v?.kind === "ready" ? recoveryCodeOf(v.vaultKey) : null;
      },
      approve: async (device) => {
        const { identity: me, vault: v } = live.current;
        if (!me || v?.kind !== "ready") throw new Error("This device does not hold the memory key.");
        await approveDevice(backend, me, v.vaultKey, device, random);
      },
      joinWithCode: async (code) => {
        const me = live.current.identity;
        if (!me) throw new Error("This device is still getting ready.");
        await joinWithRecoveryCode(backend, me, code, random);
      },
      startOver: async () => {
        const me = live.current.identity;
        if (!me) throw new Error("This device is still getting ready.");
        await createVault(backend, me, { reset: true, random });
      },
    };
  }, [state, vault, memory, deviceId, learning, save, runLearn, forgetMut, backend]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
