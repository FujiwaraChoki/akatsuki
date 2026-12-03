// The memory vault's cryptography (ARCHITECTURE §12.8). What Akatsuki remembers about a user syncs between
// their devices through Convex as ciphertext; this package is everything that touches keys.
//
// - The memory is sealed with XChaCha20-Poly1305 under a random 256-bit vault key. A 256-bit symmetric key
//   keeps its strength against a quantum computer (Grover halves it to 128 bits).
// - The vault key reaches each device wrapped for that device's public key with a hybrid KEM: ML-KEM-768
//   (FIPS 203) combined with X25519 (the X-Wing construction, `ml_kem768_x25519` in @noble/post-quantum). An
//   attacker must break both, so recorded traffic stays safe from a future quantum computer ("harvest now,
//   decrypt later") and from a flaw in either primitive alone.
// - The recovery code is the vault key itself, for the user to keep; it is never sent anywhere.
//
// No key ever leaves the device unwrapped, and the server (convex/vault.ts) can verify nothing: a wrong key
// simply fails to open. Pure TypeScript, no Node or DOM APIs beyond `crypto.getRandomValues` (pass `random` on
// platforms without it).
import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { ml_kem768_x25519 } from "@noble/post-quantum/hybrid.js";

export type RandomBytes = (length: number) => Uint8Array;

const defaultRandom: RandomBytes = (length) => {
  const out = new Uint8Array(length);
  globalThis.crypto.getRandomValues(out);
  return out;
};

export class VaultError extends Error {
  override name = "VaultError";
}

const KEM = ml_kem768_x25519;
const VERSION = 1;
const NONCE = 24;
export const VAULT_KEY_BYTES = 32;
const utf8 = (s: string) => new TextEncoder().encode(s);

// ───────────── bytes ⇄ text ─────────────

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function toBase64(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    out += B64[a >> 2];
    out += B64[((a & 3) << 4) | ((b ?? 0) >> 4)];
    out += b === undefined ? "=" : B64[((b & 15) << 2) | ((c ?? 0) >> 6)];
    out += c === undefined ? "=" : B64[c & 63];
  }
  return out;
}

export function fromBase64(text: string): Uint8Array {
  const clean = text.replace(/=+$/, "");
  if (!/^[A-Za-z0-9+/]*$/.test(clean) || clean.length % 4 === 1) throw new VaultError("not base64");
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let bits = 0;
  let acc = 0;
  let n = 0;
  for (const ch of clean) {
    acc = (acc << 6) | B64.indexOf(ch);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[n++] = (acc >> bits) & 255;
    }
  }
  return out;
}

/** Crockford base32: no I, L, O or U, so a code read aloud or typed back survives. */
const B32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

function toBase32(bytes: Uint8Array): string {
  let out = "";
  let bits = 0;
  let acc = 0;
  for (const b of bytes) {
    acc = (acc << 8) | b;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += B32[(acc >> bits) & 31];
    }
    acc &= (1 << bits) - 1;
  }
  if (bits > 0) out += B32[(acc << (5 - bits)) & 31];
  return out;
}

function fromBase32(text: string, length: number): Uint8Array {
  const out = new Uint8Array(length);
  let bits = 0;
  let acc = 0;
  let n = 0;
  for (const ch of text) {
    const v = B32.indexOf(ch);
    if (v < 0) throw new VaultError("not a recovery code");
    acc = (acc << 5) | v;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      if (n < length) out[n] = (acc >> bits) & 255;
      n++;
      acc &= (1 << bits) - 1;
    }
  }
  // Exactly `length` bytes, and the unused bits of the last character are zero (one code per key).
  if (n !== length || bits >= 5 || acc !== 0) throw new VaultError("not a recovery code");
  return out;
}

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

// ───────────── device keys ─────────────

export interface DeviceKeys {
  /** ML-KEM-768 + X25519 public key (1216 bytes). Published to Convex. */
  publicKey: Uint8Array;
  /** The 32-byte seed both private keys derive from. Stays in the device's secure storage. */
  secretKey: Uint8Array;
}

export function generateDeviceKeys(random: RandomBytes = defaultRandom): DeviceKeys {
  const { publicKey, secretKey } = KEM.keygen(random(KEM.lengths.seed!));
  return { publicKey, secretKey };
}

/**
 * A short code for a public key, shown on both devices when one hands the vault key to the other: the user
 * compares them, so a key swapped on the way (by anyone, the server included) is noticed. 40 bits.
 */
export function fingerprint(publicKey: Uint8Array): string {
  const code = toBase32(sha256(publicKey).subarray(0, 5));
  return `${code.slice(0, 4)}-${code.slice(4, 8)}`;
}

// ───────────── the vault key ─────────────

export function generateVaultKey(random: RandomBytes = defaultRandom): Uint8Array {
  return random(VAULT_KEY_BYTES);
}

/** The id of a key generation: derived from the key, so the recovery code yields it too. Reveals nothing. */
export function keyId(vaultKey: Uint8Array): string {
  return hex(sha256(new Uint8Array([...utf8("akatsuki-vault/key-id/v1"), ...vaultKey])).subarray(0, 8));
}

/** Wraps the vault key for one device. Output: version ‖ KEM ciphertext ‖ nonce ‖ sealed key, base64. */
export function wrapKey(
  vaultKey: Uint8Array,
  recipientPublicKey: Uint8Array,
  random: RandomBytes = defaultRandom,
): string {
  if (vaultKey.length !== VAULT_KEY_BYTES) throw new VaultError("bad vault key");
  if (recipientPublicKey.length !== KEM.lengths.publicKey) throw new VaultError("bad public key");
  const { cipherText, sharedSecret } = KEM.encapsulate(
    recipientPublicKey,
    random(KEM.lengths.msgRand ?? KEM.lengths.msg!),
  );
  const wrapping = hkdf(sha256, sharedSecret, undefined, utf8("akatsuki-vault/wrap/v1"), 32);
  const nonce = random(NONCE);
  // Bound to the recipient: a wrapped key copied onto another device's row does not open there.
  const sealed = xchacha20poly1305(wrapping, nonce, recipientPublicKey).encrypt(vaultKey);
  return toBase64(new Uint8Array([VERSION, ...cipherText, ...nonce, ...sealed]));
}

export function unwrapKey(wrapped: string, device: DeviceKeys): Uint8Array {
  try {
    const bytes = fromBase64(wrapped);
    const ctLen = KEM.lengths.cipherText!;
    if (bytes[0] !== VERSION || bytes.length !== 1 + ctLen + NONCE + VAULT_KEY_BYTES + 16)
      throw new VaultError("bad wrapped key");
    const cipherText = bytes.subarray(1, 1 + ctLen);
    const nonce = bytes.subarray(1 + ctLen, 1 + ctLen + NONCE);
    const sealed = bytes.subarray(1 + ctLen + NONCE);
    const sharedSecret = KEM.decapsulate(cipherText, device.secretKey);
    const wrapping = hkdf(sha256, sharedSecret, undefined, utf8("akatsuki-vault/wrap/v1"), 32);
    return xchacha20poly1305(wrapping, nonce, device.publicKey).decrypt(sealed);
  } catch {
    throw new VaultError("This device cannot open the memory key.");
  }
}

// ───────────── the memory blob ─────────────

const blobAad = (id: string) => utf8(`akatsuki-vault/memory/v1|${id}`);

/** Seals text under the vault key. Output: version ‖ nonce ‖ ciphertext, base64. */
export function seal(vaultKey: Uint8Array, plaintext: string, random: RandomBytes = defaultRandom): string {
  if (vaultKey.length !== VAULT_KEY_BYTES) throw new VaultError("bad vault key");
  const nonce = random(NONCE);
  const ct = xchacha20poly1305(vaultKey, nonce, blobAad(keyId(vaultKey))).encrypt(utf8(plaintext));
  return toBase64(new Uint8Array([VERSION, ...nonce, ...ct]));
}

export function open(vaultKey: Uint8Array, blob: string): string {
  try {
    const bytes = fromBase64(blob);
    if (bytes[0] !== VERSION || bytes.length < 1 + NONCE + 16) throw new VaultError("bad blob");
    const nonce = bytes.subarray(1, 1 + NONCE);
    const pt = xchacha20poly1305(vaultKey, nonce, blobAad(keyId(vaultKey))).decrypt(
      bytes.subarray(1 + NONCE),
    );
    return new TextDecoder().decode(pt);
  } catch {
    throw new VaultError("The memory could not be opened with this key.");
  }
}

// ───────────── recovery code ─────────────

/** The vault key with a 2-byte checksum, as 11 groups of 5 characters. Shown once; the user keeps it. */
export function recoveryCode(vaultKey: Uint8Array): string {
  if (vaultKey.length !== VAULT_KEY_BYTES) throw new VaultError("bad vault key");
  const check = sha256(vaultKey).subarray(0, 2);
  const text = toBase32(new Uint8Array([...vaultKey, ...check]));
  return text.match(/.{1,5}/g)!.join("-");
}

/** Reads a typed recovery code (any case, spaces or dashes, O/I/L as typed by eye). Throws on a wrong code. */
export function parseRecoveryCode(code: string): Uint8Array {
  const text = code.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  const bytes = fromBase32(text, VAULT_KEY_BYTES + 2);
  const key = bytes.subarray(0, VAULT_KEY_BYTES);
  const check = sha256(key);
  if (bytes[VAULT_KEY_BYTES] !== check[0] || bytes[VAULT_KEY_BYTES + 1] !== check[1])
    throw new VaultError("That recovery code is not right. Check it and try again.");
  return new Uint8Array(key);
}
