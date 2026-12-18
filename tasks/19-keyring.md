# Task 19: the vault keyring (library only)

Board item: "Files and vault", phase 4, slice 1. Design: `docs/26-file-system.md`, section "Encryption".

**Changed 2026-12-18 by the owner's decision:** only passwords and secrets are encrypted; documents,
photos and videos are not. The encrypted document store (chunked object format and object store)
first built under this task was removed. What remains is the keyring for the vault key.

Library and tests only, in `packages/storage/src/crypto/keyring.ts`. Nothing in the app uses it yet.

- One random 32-byte vault key, wrapped twice: by a key from the passphrase and by a key from the recovery code.
- Key from a secret: scrypt, N = 2^17, r = 8, p = 1, 32 bytes, a random 32-byte salt per secret kind,
  `maxmem` 256 MiB, run asynchronously so the API is never blocked. Stored parameters that need more memory
  than the limit are refused on read. Passphrases are Unicode-normalised (NFC).
- Wrap: AES-256-GCM, random 12-byte IV, additional data `alter-ego keyring 1|vault|<passphrase|recovery>`.
- Recovery code: 20 random bytes in Crockford base32, groups of four joined by `-`. Parsing ignores case,
  spaces and any kind of dash, maps `O`→`0` and `I`/`L`→`1`, and refuses anything that is not 32 alphabet
  characters before any key work.
- File `keys/keyring.json` (`0600`, folder `0700`), zod-validated on read. `createKeyringFile` refuses when a
  keyring exists, so a second setup can never lose the vault key. `replaceKeyring` replaces only the keyring
  it was based on and keeps the previous one as `keyring.json.prev`. Temporary files are removed on failure;
  files and new folders are flushed to disk.
- API: `createKeyring(passphrase)` → `{ keyring, recoveryCode, key }` (the code is returned once, never stored);
  `unlockVault(keyring, { passphrase } | { recoveryCode })` → key, with one typed error for a wrong secret;
  `changePassphrase(keyring, secret, newPassphrase)` → keyring, recovery wrap unchanged; `readKeyring`,
  `keyringExists`, `createKeyringFile`, `replaceKeyring`, `parseRecoveryCode`.

Commit: `feat(storage): the vault keyring`.
