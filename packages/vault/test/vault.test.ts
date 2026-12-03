import { describe, expect, it } from "vitest";
import {
  fingerprint,
  fromBase64,
  generateDeviceKeys,
  generateVaultKey,
  keyId,
  open,
  parseRecoveryCode,
  recoveryCode,
  seal,
  toBase64,
  unwrapKey,
  VaultError,
  wrapKey,
} from "../src/index.ts";

describe("vault", () => {
  it("round-trips base64 of every length", () => {
    for (let n = 0; n < 40; n++) {
      const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 37 + n) & 255);
      expect(toBase64(bytes)).toBe(Buffer.from(bytes).toString("base64"));
      expect(fromBase64(toBase64(bytes))).toEqual(bytes);
    }
    expect(() => fromBase64("not base64!")).toThrow(VaultError);
  });

  it("device keys are a hybrid ML-KEM-768 + X25519 pair", () => {
    const d = generateDeviceKeys();
    expect(d.publicKey).toHaveLength(1184 + 32);
    expect(d.secretKey).toHaveLength(32);
    expect(fingerprint(d.publicKey)).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
    expect(fingerprint(d.publicKey)).not.toBe(fingerprint(generateDeviceKeys().publicKey));
  });

  it("wraps the vault key for one device only", () => {
    const key = generateVaultKey();
    const a = generateDeviceKeys();
    const b = generateDeviceKeys();
    const wrapped = wrapKey(key, a.publicKey);
    expect(unwrapKey(wrapped, a)).toEqual(key);
    expect(() => unwrapKey(wrapped, b)).toThrow(VaultError);
    // Two wraps of one key differ (fresh encapsulation and nonce).
    expect(wrapKey(key, a.publicKey)).not.toBe(wrapped);
    // A flipped bit anywhere fails closed.
    const bytes = fromBase64(wrapped);
    for (const i of [0, 1, 600, bytes.length - 1]) {
      const bad = bytes.slice();
      bad[i]! ^= 1;
      expect(() => unwrapKey(toBase64(bad), a)).toThrow(VaultError);
    }
    expect(() => wrapKey(key, a.publicKey.subarray(1))).toThrow(VaultError);
  });

  it("seals the memory; another key or a changed blob does not open it", () => {
    const key = generateVaultKey();
    const text = JSON.stringify({ about: "Operations lead. Schreibt auch Deutsch: Grüße 👋" });
    const blob = seal(key, text);
    expect(blob).not.toContain("Operations");
    expect(open(key, blob)).toBe(text);
    expect(seal(key, text)).not.toBe(blob);
    expect(() => open(generateVaultKey(), blob)).toThrow(VaultError);
    const bytes = fromBase64(blob);
    bytes[bytes.length - 1]! ^= 1;
    expect(() => open(key, toBase64(bytes))).toThrow(VaultError);
  });

  it("the key id comes from the key and reveals none of it", () => {
    const key = generateVaultKey();
    expect(keyId(key)).toMatch(/^[0-9a-f]{16}$/);
    expect(keyId(key)).toBe(keyId(key.slice()));
    expect(keyId(key)).not.toBe(keyId(generateVaultKey()));
  });

  it("the recovery code brings the key back, forgiving how people type", () => {
    const key = generateVaultKey();
    const code = recoveryCode(key);
    expect(code).toMatch(/^([0-9A-HJKMNP-TV-Z]{5}-){10}[0-9A-HJKMNP-TV-Z]{5}$/);
    expect(parseRecoveryCode(code)).toEqual(key);
    expect(parseRecoveryCode(code.toLowerCase().replace(/-/g, " "))).toEqual(key);
    expect(parseRecoveryCode(code.replace(/0/g, "O").replace(/1/g, "l"))).toEqual(key);
    const first = code[0] === "A" ? "B" : "A";
    expect(() => parseRecoveryCode(first + code.slice(1))).toThrow(VaultError);
    expect(() => parseRecoveryCode(`${code}0`)).toThrow(VaultError);
    expect(() => parseRecoveryCode("hello")).toThrow(VaultError);
  });

  it("accepts an injected random source (React Native)", () => {
    let calls = 0;
    const random = (n: number) => {
      calls++;
      return Uint8Array.from({ length: n }, (_, i) => (i + calls) & 255);
    };
    const d = generateDeviceKeys(random);
    const key = generateVaultKey(random);
    expect(unwrapKey(wrapKey(key, d.publicKey, random), d)).toEqual(key);
    expect(open(key, seal(key, "x", random))).toBe("x");
    expect(calls).toBeGreaterThanOrEqual(5);
  });
});
