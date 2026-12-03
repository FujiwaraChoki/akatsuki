import { describe, expect, it } from "vitest";
import { generateDeviceKeys, recoveryCode, toBase64, VaultError } from "../src/index.ts";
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
} from "../src/sync.ts";

/** An in-memory stand-in for convex/vault.ts with the same rules. */
function fakeServer() {
  const state: VaultStateView = { keyId: null, devices: [], memory: null };
  const rows = new Map<string, { name: string; publicKey: string; keyId?: string; wrappedKey?: string }>();
  const view = (deviceId: string): VaultStateView => ({
    keyId: state.keyId,
    memory: state.memory,
    devices: [...rows].map(([id, r]) => {
      const approved = !!r.wrappedKey && r.keyId === state.keyId;
      return {
        deviceId: id,
        name: r.name,
        publicKey: r.publicKey,
        approved,
        ...(approved && id === deviceId ? { wrappedKey: r.wrappedKey } : {}),
        createdAt: 1,
      };
    }),
  });
  const backend: VaultBackend = {
    async enroll(a) {
      if (a.wrappedKey) {
        if (a.reset) {
          state.memory = null;
          for (const r of rows.values()) delete r.wrappedKey;
          state.keyId = a.keyId!;
        } else if (state.keyId !== null && state.keyId !== a.keyId) throw new Error("version_conflict");
        else state.keyId = a.keyId!;
      }
      const old = rows.get(a.deviceId);
      rows.set(a.deviceId, {
        name: a.name,
        publicKey: a.publicKey,
        ...(a.wrappedKey
          ? { keyId: a.keyId, wrappedKey: a.wrappedKey }
          : old && old.publicKey === a.publicKey
            ? { keyId: old.keyId, wrappedKey: old.wrappedKey }
            : {}),
      });
    },
    async approve(a) {
      const t = rows.get(a.deviceId)!;
      if (t.publicKey !== a.publicKey) throw new Error("version_conflict");
      t.keyId = a.keyId;
      t.wrappedKey = a.wrappedKey;
    },
    async saveMemory(a) {
      const rev = state.memory?.rev ?? 0;
      if (a.baseRev !== rev) return { ok: false, rev };
      state.memory = { blob: a.blob, rev: rev + 1, updatedAt: 1 };
      return { ok: true, rev: rev + 1 };
    },
  };
  return { backend, view };
}

const device = (deviceId: string): DeviceIdentity => ({
  deviceId,
  name: deviceId,
  keys: generateDeviceKeys(),
});

describe("vault sync", () => {
  it("keeps one key pair per device", async () => {
    let saved: string | null = null;
    const storage = {
      load: async () => saved,
      save: async (v: string) => {
        saved = v;
      },
    };
    const a = await loadOrCreateDeviceKeys(storage);
    const b = await loadOrCreateDeviceKeys(storage);
    expect(b.publicKey).toEqual(a.publicKey);
    expect(b.secretKey).toEqual(a.secretKey);
    saved = "garbage";
    expect((await loadOrCreateDeviceKeys(storage)).publicKey).not.toEqual(a.publicKey);
  });

  it("first device creates the vault, a second is approved by fingerprint and reads the same memory", async () => {
    const { backend, view } = fakeServer();
    const laptop = device("laptop-00000001");
    const phone = device("phone-000000001");
    expect(vaultStatus(view(laptop.deviceId), laptop)).toEqual({ kind: "none" });

    const { vaultKey } = await createVault(backend, laptop);
    const ready = vaultStatus(view(laptop.deviceId), laptop);
    expect(ready.kind).toBe("ready");
    expect(await writeMemory(backend, laptop, vaultKey, '{"about":"Sam"}', 0)).toEqual({ ok: true, rev: 1 });

    // The phone signs in: it has no key, announces itself and waits.
    let status = vaultStatus(view(phone.deviceId), phone);
    expect(status).toMatchObject({ kind: "waiting", enrolled: false });
    await announce(backend, phone);
    status = vaultStatus(view(phone.deviceId), phone);
    expect(status).toMatchObject({ kind: "waiting", enrolled: true });

    // The laptop sees it with the same code the phone shows.
    const waiting = waitingDevices(view(laptop.deviceId), laptop.deviceId);
    expect(waiting).toHaveLength(1);
    expect(waiting[0]!.fingerprint).toBe((status as { fingerprint: string }).fingerprint);
    await approveDevice(backend, laptop, vaultKey, waiting[0]!);

    const onPhone = vaultStatus(view(phone.deviceId), phone);
    expect(onPhone.kind).toBe("ready");
    if (onPhone.kind !== "ready") return;
    expect(readMemory(view(phone.deviceId), onPhone.vaultKey)).toBe('{"about":"Sam"}');
    // A stale write loses; the device reloads and saves on the new revision.
    expect(await writeMemory(backend, phone, onPhone.vaultKey, "{}", 0)).toEqual({ ok: false, rev: 1 });
    expect(await writeMemory(backend, phone, onPhone.vaultKey, "{}", 1)).toEqual({ ok: true, rev: 2 });
    // The server only ever held ciphertext.
    expect(JSON.stringify(view("nobody"))).not.toContain("Sam");
  });

  it("a key wrapped for a swapped public key never reaches the device", async () => {
    const { backend, view } = fakeServer();
    const laptop = device("laptop-00000001");
    const phone = device("phone-000000001");
    const attacker = generateDeviceKeys();
    const { vaultKey } = await createVault(backend, laptop);
    await announce(backend, phone);
    // The approver saw the attacker's key in place of the phone's: the server refuses the mismatch,
    // and even if it did not, the phone could not open a key wrapped for someone else.
    await expect(
      approveDevice(backend, laptop, vaultKey, {
        deviceId: phone.deviceId,
        publicKey: toBase64(attacker.publicKey),
      }),
    ).rejects.toThrow();
    expect(vaultStatus(view(phone.deviceId), phone).kind).toBe("waiting");
  });

  it("the recovery code joins a device without another one online", async () => {
    const { backend, view } = fakeServer();
    const laptop = device("laptop-00000001");
    const phone = device("phone-000000001");
    const { vaultKey } = await createVault(backend, laptop);
    await writeMemory(backend, laptop, vaultKey, "memory", 0);
    await joinWithRecoveryCode(backend, phone, recoveryCode(vaultKey).toLowerCase());
    const s = vaultStatus(view(phone.deviceId), phone);
    expect(s.kind).toBe("ready");
    if (s.kind === "ready") expect(readMemory(view(phone.deviceId), s.vaultKey)).toBe("memory");
    await expect(joinWithRecoveryCode(backend, device("other-00000001"), "nope")).rejects.toThrow(VaultError);
  });

  it("starting over makes a new key; the old devices wait again and the old memory is gone", async () => {
    const { backend, view } = fakeServer();
    const laptop = device("laptop-00000001");
    const phone = device("phone-000000001");
    const first = await createVault(backend, laptop);
    await writeMemory(backend, laptop, first.vaultKey, "old", 0);
    const second = await createVault(backend, phone, { reset: true });
    expect(second.keyId).not.toBe(first.keyId);
    expect(view(phone.deviceId).memory).toBeNull();
    expect(vaultStatus(view(laptop.deviceId), laptop).kind).toBe("waiting");
  });
});
