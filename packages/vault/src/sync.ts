// How a device takes part in the vault (ARCHITECTURE §12.8), shared by web and mobile. Pure functions over the
// `vault.state` query result and the three `vault.*` mutations; storage and transport are the client's.
import {
  type DeviceKeys,
  fingerprint,
  fromBase64,
  generateDeviceKeys,
  generateVaultKey,
  keyId,
  open,
  parseRecoveryCode,
  type RandomBytes,
  seal,
  toBase64,
  unwrapKey,
  wrapKey,
} from "./index.ts";

/** `vault.state` (convex/vault.ts). */
export interface VaultStateView {
  keyId: string | null;
  devices: {
    deviceId: string;
    name: string;
    publicKey: string;
    approved: boolean;
    wrappedKey?: string;
    createdAt: number;
  }[];
  memory: { blob: string; rev: number; updatedAt: number } | null;
}

/** The `vault.*` mutations. */
export interface VaultBackend {
  enroll(args: {
    deviceId: string;
    name: string;
    publicKey: string;
    keyId?: string;
    wrappedKey?: string;
    reset?: boolean;
  }): Promise<unknown>;
  approve(args: {
    fromDeviceId: string;
    deviceId: string;
    publicKey: string;
    keyId: string;
    wrappedKey: string;
  }): Promise<unknown>;
  saveMemory(args: {
    deviceId: string;
    keyId: string;
    blob: string;
    baseRev: number;
  }): Promise<{ ok: boolean; rev: number }>;
}

/** Where this device keeps its private key: the keychain / SecureStore / an encrypted IndexedDB record. */
export interface DeviceKeyStorage {
  load(): Promise<string | null>;
  save(value: string): Promise<void>;
}

export interface DeviceIdentity {
  deviceId: string;
  name: string;
  keys: DeviceKeys;
}

export async function loadOrCreateDeviceKeys(
  storage: DeviceKeyStorage,
  random?: RandomBytes,
): Promise<DeviceKeys> {
  const saved = await storage.load();
  if (saved) {
    try {
      const o = JSON.parse(saved) as { publicKey: string; secretKey: string };
      return { publicKey: fromBase64(o.publicKey), secretKey: fromBase64(o.secretKey) };
    } catch {
      // An unreadable record is replaced: the device enrolls again and waits for approval.
    }
  }
  const keys = generateDeviceKeys(random);
  await storage.save(
    JSON.stringify({ publicKey: toBase64(keys.publicKey), secretKey: toBase64(keys.secretKey) }),
  );
  return keys;
}

export type VaultStatus =
  /** The account has no memory key yet: the first device to learn creates one. */
  | { kind: "none" }
  /** This device holds the key. */
  | { kind: "ready"; vaultKey: Uint8Array; keyId: string }
  /**
   * The account has a key and this device does not: another device must approve it (the user compares
   * `fingerprint` on both), or the user types the recovery code here.
   */
  | { kind: "waiting"; fingerprint: string; enrolled: boolean };

export function vaultStatus(state: VaultStateView, me: DeviceIdentity): VaultStatus {
  const mine = state.devices.find((d) => d.deviceId === me.deviceId);
  const publicKey = toBase64(me.keys.publicKey);
  if (state.keyId === null) return { kind: "none" };
  if (mine?.approved && mine.wrappedKey && mine.publicKey === publicKey) {
    try {
      const vaultKey = unwrapKey(mine.wrappedKey, me.keys);
      if (keyId(vaultKey) === state.keyId) return { kind: "ready", vaultKey, keyId: state.keyId };
    } catch {
      // fall through: wrapped for a key this device no longer has
    }
  }
  return {
    kind: "waiting",
    fingerprint: fingerprint(me.keys.publicKey),
    enrolled: mine?.publicKey === publicKey,
  };
}

/** Publishes this device's public key so another device can approve it. Idempotent. */
export async function announce(backend: VaultBackend, me: DeviceIdentity): Promise<void> {
  await backend.enroll({ deviceId: me.deviceId, name: me.name, publicKey: toBase64(me.keys.publicKey) });
}

/** Devices waiting for the key, with the code the user compares before approving. */
export function waitingDevices(
  state: VaultStateView,
  myDeviceId: string,
): { deviceId: string; name: string; publicKey: string; fingerprint: string; createdAt: number }[] {
  return state.devices
    .filter((d) => !d.approved && d.deviceId !== myDeviceId)
    .map((d) => {
      let code = "";
      try {
        code = fingerprint(fromBase64(d.publicKey));
      } catch {
        // a malformed key gets no code and cannot be approved
      }
      return {
        deviceId: d.deviceId,
        name: d.name,
        publicKey: d.publicKey,
        fingerprint: code,
        createdAt: d.createdAt,
      };
    })
    .filter((d) => d.fingerprint !== "");
}

/** Creates the account's vault key on this device (`reset` replaces an existing vault and drops its memory). */
export async function createVault(
  backend: VaultBackend,
  me: DeviceIdentity,
  options: { reset?: boolean; random?: RandomBytes } = {},
): Promise<{ vaultKey: Uint8Array; keyId: string }> {
  const vaultKey = generateVaultKey(options.random);
  const id = keyId(vaultKey);
  await backend.enroll({
    deviceId: me.deviceId,
    name: me.name,
    publicKey: toBase64(me.keys.publicKey),
    keyId: id,
    wrappedKey: wrapKey(vaultKey, me.keys.publicKey, options.random),
    ...(options.reset ? { reset: true } : {}),
  });
  return { vaultKey, keyId: id };
}

/** Takes the key from the recovery code the user typed. Throws VaultError on a wrong code. */
export async function joinWithRecoveryCode(
  backend: VaultBackend,
  me: DeviceIdentity,
  code: string,
  random?: RandomBytes,
): Promise<{ vaultKey: Uint8Array; keyId: string }> {
  const vaultKey = parseRecoveryCode(code);
  const id = keyId(vaultKey);
  await backend.enroll({
    deviceId: me.deviceId,
    name: me.name,
    publicKey: toBase64(me.keys.publicKey),
    keyId: id,
    wrappedKey: wrapKey(vaultKey, me.keys.publicKey, random),
  });
  return { vaultKey, keyId: id };
}

/** Hands the key to a waiting device, after the user confirmed its fingerprint. */
export async function approveDevice(
  backend: VaultBackend,
  me: DeviceIdentity,
  vaultKey: Uint8Array,
  target: { deviceId: string; publicKey: string },
  random?: RandomBytes,
): Promise<void> {
  await backend.approve({
    fromDeviceId: me.deviceId,
    deviceId: target.deviceId,
    publicKey: target.publicKey,
    keyId: keyId(vaultKey),
    wrappedKey: wrapKey(vaultKey, fromBase64(target.publicKey), random),
  });
}

/** The decrypted memory text, or null when there is none (or it does not open with this key). */
export function readMemory(state: VaultStateView, vaultKey: Uint8Array): string | null {
  if (!state.memory) return null;
  try {
    return open(vaultKey, state.memory.blob);
  } catch {
    return null;
  }
}

/** Encrypts and saves. `ok: false` means another device saved first: reload, merge, save again. */
export function writeMemory(
  backend: VaultBackend,
  me: DeviceIdentity,
  vaultKey: Uint8Array,
  text: string,
  baseRev: number,
  random?: RandomBytes,
): Promise<{ ok: boolean; rev: number }> {
  return backend.saveMemory({
    deviceId: me.deviceId,
    keyId: keyId(vaultKey),
    blob: seal(vaultKey, text, random),
    baseRev,
  });
}
