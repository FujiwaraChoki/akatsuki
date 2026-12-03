# @akatsuki/vault

The cryptography of the memory vault (`docs/ARCHITECTURE.md` §12.8, D-142): what Akatsuki remembers about a
user syncs between their devices through Convex as ciphertext, and this package is everything that touches
keys. Pure TypeScript on the audited @noble libraries; shared by web and mobile.

| Piece | Construction |
|---|---|
| Memory | XChaCha20-Poly1305 under a random 256-bit vault key (`seal`, `open`) |
| Key wrapping | X-Wing hybrid KEM: ML-KEM-768 (FIPS 203) + X25519, then HKDF-SHA256 and XChaCha20-Poly1305 (`wrapKey`, `unwrapKey`) |
| Device approval | 40-bit fingerprint of the device public key, compared by the user (`fingerprint`) |
| Recovery | the vault key with a checksum, Crockford base32 (`recoveryCode`, `parseRecoveryCode`) |

`src/sync.ts` (`@akatsuki/vault/sync`) is the device flow over `convex/vault.ts`: `vaultStatus`, `announce`,
`createVault`, `approveDevice`, `joinWithRecoveryCode`, `readMemory`, `writeMemory`.

On React Native pass a random source (`expo-crypto` `getRandomBytes`) as the `random` argument: every function
that needs randomness takes one.

```bash
pnpm --filter @akatsuki/vault test
```
