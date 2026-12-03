// The memory vault (§12.8): Convex holds public keys, wrapped keys and one opaque blob; a device gets the key
// only from a device that holds it (or by presenting the current key id after the recovery code), stale writes
// are refused, and "forget" and account deletion leave nothing behind.
import { beforeEach, describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import { asUser, makeTest, setEnv, type T } from "./setup.helpers";

const A = "device-aaaaaaaa";
const B = "device-bbbbbbbb";
const KEY = "key-00000001";
const enroll = (t: T, user: string, deviceId: string, extra: Record<string, unknown> = {}) =>
  asUser(t, user).mutation(api.vault.enroll, {
    deviceId,
    name: "Device",
    publicKey: `pk${deviceId}`,
    ...extra,
  });
const state = (t: T, user: string, deviceId: string) => asUser(t, user).query(api.vault.state, { deviceId });

describe("vault", () => {
  beforeEach(() => setEnv());

  it("the first device creates the vault; a second waits until approved", async () => {
    const t = makeTest();
    await enroll(t, "u-v1", A, { keyId: KEY, wrappedKey: "wrapA" });
    await enroll(t, "u-v1", B);
    let s = await state(t, "u-v1", B);
    expect(s.keyId).toBe(KEY);
    expect(s.devices.find((d) => d.deviceId === B)).toMatchObject({ approved: false });
    expect(s.devices.find((d) => d.deviceId === A)?.wrappedKey).toBeUndefined();

    await expect(
      asUser(t, "u-v1").mutation(api.vault.approve, {
        fromDeviceId: B,
        deviceId: B,
        publicKey: `pk${B}`,
        keyId: KEY,
        wrappedKey: "self",
      }),
    ).rejects.toThrow();
    await expect(
      asUser(t, "u-v1").mutation(api.vault.approve, {
        fromDeviceId: A,
        deviceId: B,
        publicKey: "pk-swapped",
        keyId: KEY,
        wrappedKey: "wrapB",
      }),
    ).rejects.toThrow();
    await asUser(t, "u-v1").mutation(api.vault.approve, {
      fromDeviceId: A,
      deviceId: B,
      publicKey: `pk${B}`,
      keyId: KEY,
      wrappedKey: "wrapB",
    });
    s = await state(t, "u-v1", B);
    expect(s.devices.find((d) => d.deviceId === B)).toMatchObject({ approved: true, wrappedKey: "wrapB" });
  });

  it("refuses a second key unless it is a reset, and a reset drops the old memory", async () => {
    const t = makeTest();
    await enroll(t, "u-v2", A, { keyId: KEY, wrappedKey: "wrapA" });
    await asUser(t, "u-v2").mutation(api.vault.saveMemory, {
      deviceId: A,
      keyId: KEY,
      blob: "AAAA",
      baseRev: 0,
    });
    await expect(enroll(t, "u-v2", B, { keyId: "key-00000002", wrappedKey: "w" })).rejects.toThrow();
    // The recovery code yields the current key: same key id, accepted.
    await enroll(t, "u-v2", B, { keyId: KEY, wrappedKey: "wrapB" });
    expect((await state(t, "u-v2", B)).memory?.blob).toBe("AAAA");

    await enroll(t, "u-v2", B, { keyId: "key-00000002", wrappedKey: "w2", reset: true });
    const s = await state(t, "u-v2", A);
    expect(s.keyId).toBe("key-00000002");
    expect(s.memory).toBeNull();
    expect(s.devices.find((d) => d.deviceId === A)?.approved).toBe(false);
  });

  it("a device that re-enrolls with a new public key loses its wrapped key", async () => {
    const t = makeTest();
    await enroll(t, "u-v3", A, { keyId: KEY, wrappedKey: "wrapA" });
    await enroll(t, "u-v3", B, { keyId: KEY, wrappedKey: "wrapB" });
    await asUser(t, "u-v3").mutation(api.vault.enroll, { deviceId: B, name: "Device", publicKey: "pk-new" });
    expect((await state(t, "u-v3", B)).devices.find((d) => d.deviceId === B)?.approved).toBe(false);
  });

  it("saves with a revision check and only from a device that holds the key", async () => {
    const t = makeTest();
    await enroll(t, "u-v4", A, { keyId: KEY, wrappedKey: "wrapA" });
    await enroll(t, "u-v4", B);
    const save = (deviceId: string, blob: string, baseRev: number) =>
      asUser(t, "u-v4").mutation(api.vault.saveMemory, { deviceId, keyId: KEY, blob, baseRev });
    await expect(save(B, "AAAA", 0)).rejects.toThrow();
    expect(await save(A, "AAAA", 0)).toEqual({ ok: true, rev: 1 });
    expect(await save(A, "BBBB", 0)).toEqual({ ok: false, rev: 1 });
    expect(await save(A, "BBBB", 1)).toEqual({ ok: true, rev: 2 });
    await expect(save(A, "not base64!", 2)).rejects.toThrow();
    // Another user sees nothing.
    expect((await state(t, "u-other", A)).memory).toBeNull();
  });

  it("forget removes the memory and every key", async () => {
    const t = makeTest();
    await enroll(t, "u-v5", A, { keyId: KEY, wrappedKey: "wrapA" });
    await asUser(t, "u-v5").mutation(api.vault.saveMemory, {
      deviceId: A,
      keyId: KEY,
      blob: "AAAA",
      baseRev: 0,
    });
    await asUser(t, "u-v5").mutation(api.vault.forget, {});
    expect(await state(t, "u-v5", A)).toEqual({ keyId: null, devices: [], memory: null });
    expect(await t.run(async (ctx) => (await ctx.db.query("vaultMemory").collect()).length)).toBe(0);
  });

  it("correspondents returns counts and VIP marks for the people of one conversation", async () => {
    const t = makeTest();
    await t.run(async (ctx) => {
      await ctx.db.insert("contacts", {
        userId: "u-v6",
        email: "mia@example.com",
        name: "Mia",
        sentCount: 4,
        receivedCount: 7,
        lastAt: 1,
        searchText: "mia",
      });
      await ctx.db.insert("senderPrefs", {
        userId: "u-v6",
        sender: "mia@example.com",
        allowRemoteImages: false,
        vip: true,
        blocked: false,
      });
    });
    expect(
      await asUser(t, "u-v6").query(api.vault.correspondents, {
        emails: ["Mia@example.com", "new@example.net"],
      }),
    ).toEqual([
      { email: "mia@example.com", name: "Mia", sentCount: 4, receivedCount: 7, vip: true },
      { email: "new@example.net", sentCount: 0, receivedCount: 0, vip: false },
    ]);
  });
});
