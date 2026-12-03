// vault.* (ARCHITECTURE §12.8): the user's AI memory, synced between their devices as ciphertext.
//
// Convex stores public keys, wrapped keys and one encrypted blob. It never sees the vault key or the memory:
// devices encrypt and decrypt (packages/vault: ML-KEM-768 + X25519 key wrapping, XChaCha20-Poly1305 for the
// blob). A new device waits until a device that already holds the key wraps it for the new one, or the user
// types the recovery code there. Nothing here can verify a wrapped key; a wrong one simply fails to open.
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { userMutation, userQuery } from "./lib/auth";
import { appError } from "./lib/errors";

export const MAX_VAULT_DEVICES = 20;
/** Base64 of a hybrid public key is about 1.6 kB; a wrapped key about 1.6 kB; the memory blob stays small. */
const MAX_KEY_CHARS = 4096;
export const MAX_BLOB_CHARS = 64 * 1024;
const B64 = /^[A-Za-z0-9+/_-]+={0,2}$/;

function checkB64(value: string, max: number, what: string) {
  if (value.length === 0 || value.length > max || !B64.test(value))
    throw appError("invalid_argument", `Bad ${what}.`);
}
function checkId(value: string, what: string) {
  if (value.length < 8 || value.length > 64) throw appError("invalid_argument", `Bad ${what}.`);
}

const devicesOf = (ctx: QueryCtx | MutationCtx, userId: string) =>
  ctx.db
    .query("vaultDevices")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .take(MAX_VAULT_DEVICES + 5);

const memoryOf = (ctx: QueryCtx | MutationCtx, userId: string) =>
  ctx.db
    .query("vaultMemory")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();

const deviceOf = (ctx: QueryCtx | MutationCtx, userId: string, deviceId: string) =>
  ctx.db
    .query("vaultDevices")
    .withIndex("by_user_device", (q) => q.eq("userId", userId).eq("deviceId", deviceId))
    .unique();

/** The current key generation: the one approved devices hold. */
function currentKeyId(devices: Doc<"vaultDevices">[], memory: Doc<"vaultMemory"> | null): string | null {
  if (memory) return memory.keyId;
  const approved = devices
    .filter((d) => d.wrappedKey && d.keyId)
    .sort((a, b) => (b.approvedAt ?? 0) - (a.approvedAt ?? 0));
  return approved[0]?.keyId ?? null;
}

const vDevice = v.object({
  deviceId: v.string(),
  name: v.string(),
  publicKey: v.string(),
  /** Holds the current vault key. */
  approved: v.boolean(),
  /** Only for the calling device: its own wrapped key. */
  wrappedKey: v.optional(v.string()),
  createdAt: v.number(),
});

export const state = userQuery({
  args: { deviceId: v.string() },
  returns: v.object({
    keyId: v.union(v.string(), v.null()),
    devices: v.array(vDevice),
    memory: v.union(v.object({ blob: v.string(), rev: v.number(), updatedAt: v.number() }), v.null()),
  }),
  handler: async (ctx, { deviceId }) => {
    const devices = await devicesOf(ctx, ctx.userId);
    const memory = await memoryOf(ctx, ctx.userId);
    const keyId = currentKeyId(devices, memory);
    return {
      keyId,
      devices: devices.map((d) => {
        const approved = !!d.wrappedKey && keyId !== null && d.keyId === keyId;
        return {
          deviceId: d.deviceId,
          name: d.name,
          publicKey: d.publicKey,
          approved,
          ...(approved && d.deviceId === deviceId ? { wrappedKey: d.wrappedKey } : {}),
          createdAt: d.createdAt,
        };
      }),
      memory: memory ? { blob: memory.blob, rev: memory.rev, updatedAt: memory.updatedAt } : null,
    };
  },
});

/**
 * Registers this device's public key. With `wrappedKey` and `keyId` it also takes the key: either as the first
 * device (no vault yet), after the user typed the recovery code here (`keyId` is the current one), or as a
 * fresh start (`reset`: a new key, the old memory and every other device's wrapped key are dropped).
 */
export const enroll = userMutation({
  args: {
    deviceId: v.string(),
    name: v.string(),
    publicKey: v.string(),
    keyId: v.optional(v.string()),
    wrappedKey: v.optional(v.string()),
    reset: v.optional(v.boolean()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    checkId(args.deviceId, "device id");
    if (args.name.length === 0 || args.name.length > 120)
      throw appError("invalid_argument", "Bad device name.");
    checkB64(args.publicKey, MAX_KEY_CHARS, "public key");
    if ((args.keyId === undefined) !== (args.wrappedKey === undefined))
      throw appError("invalid_argument", "keyId and wrappedKey come together.");
    if (args.wrappedKey !== undefined) {
      checkId(args.keyId!, "key id");
      checkB64(args.wrappedKey, MAX_KEY_CHARS, "wrapped key");
    }
    const devices = await devicesOf(ctx, ctx.userId);
    const memory = await memoryOf(ctx, ctx.userId);
    const current = currentKeyId(devices, memory);
    const now = Date.now();

    if (args.wrappedKey !== undefined) {
      if (args.reset) {
        if (memory) await ctx.db.delete(memory._id);
        for (const d of devices)
          if (d.deviceId !== args.deviceId)
            await ctx.db.patch(d._id, { wrappedKey: undefined, keyId: undefined, approvedAt: undefined });
      } else if (current !== null && current !== args.keyId) {
        throw appError("version_conflict", "This account already has a memory key.");
      }
    }

    const existing = devices.find((d) => d.deviceId === args.deviceId);
    const holdsKey = args.wrappedKey !== undefined;
    if (existing) {
      // A new public key (the device lost its private key) invalidates whatever was wrapped for the old one.
      const sameKey = existing.publicKey === args.publicKey;
      await ctx.db.patch(existing._id, {
        name: args.name,
        publicKey: args.publicKey,
        ...(holdsKey
          ? { keyId: args.keyId, wrappedKey: args.wrappedKey, approvedAt: now }
          : sameKey
            ? {}
            : { keyId: undefined, wrappedKey: undefined, approvedAt: undefined }),
      });
    } else {
      if (devices.length >= MAX_VAULT_DEVICES) {
        // The oldest device that never got the key makes room; approved devices are the user's to remove.
        const waiting = devices.filter((d) => !d.wrappedKey).sort((a, b) => a.createdAt - b.createdAt)[0];
        if (!waiting)
          throw appError("invalid_argument", "Too many devices hold your memory. Remove one first.");
        await ctx.db.delete(waiting._id);
      }
      await ctx.db.insert("vaultDevices", {
        userId: ctx.userId,
        deviceId: args.deviceId,
        name: args.name,
        publicKey: args.publicKey,
        createdAt: now,
        ...(holdsKey ? { keyId: args.keyId, wrappedKey: args.wrappedKey, approvedAt: now } : {}),
      });
    }
    return null;
  },
});

/** A device that holds the key hands it to a waiting one. The caller checked the fingerprint with the user. */
export const approve = userMutation({
  args: {
    fromDeviceId: v.string(),
    deviceId: v.string(),
    publicKey: v.string(),
    keyId: v.string(),
    wrappedKey: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    checkB64(args.wrappedKey, MAX_KEY_CHARS, "wrapped key");
    const devices = await devicesOf(ctx, ctx.userId);
    const current = currentKeyId(devices, await memoryOf(ctx, ctx.userId));
    const from = devices.find((d) => d.deviceId === args.fromDeviceId);
    if (!from?.wrappedKey || from.keyId !== current || args.keyId !== current)
      throw appError("invalid_action", "This device does not hold the memory key.");
    const target = devices.find((d) => d.deviceId === args.deviceId);
    if (!target) throw appError("not_found", "That device is gone.");
    // The key was wrapped for the public key the approver saw; if the row changed since, do not attach it.
    if (target.publicKey !== args.publicKey)
      throw appError("version_conflict", "That device changed its key. Check it again.");
    await ctx.db.patch(target._id, {
      keyId: args.keyId,
      wrappedKey: args.wrappedKey,
      approvedAt: Date.now(),
    });
    return null;
  },
});

export const removeDevice = userMutation({
  args: { deviceId: v.string() },
  returns: v.null(),
  handler: async (ctx, { deviceId }) => {
    const d = await deviceOf(ctx, ctx.userId, deviceId);
    if (d) await ctx.db.delete(d._id);
    return null;
  },
});

/**
 * Saves the encrypted memory. `baseRev` is the revision the device edited (0 for none): a stale write is refused
 * so two devices learning at once cannot silently overwrite each other; the loser reloads and merges.
 */
export const saveMemory = userMutation({
  args: { deviceId: v.string(), keyId: v.string(), blob: v.string(), baseRev: v.number() },
  returns: v.object({ ok: v.boolean(), rev: v.number() }),
  handler: async (ctx, args) => {
    checkB64(args.blob, MAX_BLOB_CHARS, "memory");
    const devices = await devicesOf(ctx, ctx.userId);
    const memory = await memoryOf(ctx, ctx.userId);
    const current = currentKeyId(devices, memory);
    const me = devices.find((d) => d.deviceId === args.deviceId);
    if (!me?.wrappedKey || me.keyId !== current || args.keyId !== current)
      throw appError("invalid_action", "This device does not hold the memory key.");
    const rev = memory?.rev ?? 0;
    if (args.baseRev !== rev) return { ok: false, rev };
    const next = {
      userId: ctx.userId,
      keyId: args.keyId,
      blob: args.blob,
      rev: rev + 1,
      updatedAt: Date.now(),
    };
    if (memory) await ctx.db.replace(memory._id, next);
    else await ctx.db.insert("vaultMemory", next);
    return { ok: true, rev: rev + 1 };
  },
});

/** "Forget everything": drops the memory and every key. Devices start a new vault when they next learn. */
export const forget = userMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const memory = await memoryOf(ctx, ctx.userId);
    if (memory) await ctx.db.delete(memory._id);
    for (const d of await devicesOf(ctx, ctx.userId)) await ctx.db.delete(d._id);
    return null;
  },
});

/**
 * What the account already knows about the people of one conversation (address book counts and VIP marks), for
 * the `<about_user>` block. At most 12 addresses.
 */
export const correspondents = userQuery({
  args: { emails: v.array(v.string()) },
  returns: v.array(
    v.object({
      email: v.string(),
      name: v.optional(v.string()),
      sentCount: v.number(),
      receivedCount: v.number(),
      vip: v.boolean(),
    }),
  ),
  handler: async (ctx, { emails }) => {
    if (emails.length > 12) throw appError("invalid_argument", "At most 12 addresses.");
    const out = [];
    for (const raw of new Set(emails.map((e) => e.trim().toLowerCase()))) {
      if (!raw || raw.length > 320) continue;
      const contact = await ctx.db
        .query("contacts")
        .withIndex("by_user_email", (q) => q.eq("userId", ctx.userId).eq("email", raw))
        .unique();
      const pref = await ctx.db
        .query("senderPrefs")
        .withIndex("by_user_sender", (q) => q.eq("userId", ctx.userId).eq("sender", raw))
        .unique();
      out.push({
        email: raw,
        ...(contact?.name ? { name: contact.name } : {}),
        sentCount: contact?.sentCount ?? 0,
        receivedCount: contact?.receivedCount ?? 0,
        vip: pref?.vip ?? false,
      });
    }
    return out;
  },
});
