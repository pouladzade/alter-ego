# Task 19: encrypted objects and keys (library only)

Board item: "Files and vault", phase 4, slice 1. Design: `docs/26-file-system.md`, sections "Where everything
lives", "Encryption" and "Build slices and gates". Read them first.

This task builds the library and its tests only, in `packages/storage/src/crypto/`. Nothing in the app uses it
yet: sign-in, upload and the move of today's blobs are the next task. Use only `node:crypto`, `node:fs`,
`node:stream`; no new dependency.

## 1. Keyring (`keyring.ts`)

- Two random 32-byte keys: `documents` and `vault`. No key above both.
- Each is wrapped twice: by a key from the passphrase and by a key from the recovery code.
- Key from a secret: scrypt, N = 2^17, r = 8, p = 1, 32 bytes, a random 32-byte salt per secret kind
  (passphrase, recovery), `maxmem` raised to 256 MiB. The parameters are stored with the salt, so they can change.
- Wrap: AES-256-GCM, random 12-byte IV, additional data `alter-ego keyring 1|<key name>|<passphrase|recovery>`.
- Recovery code: 20 random bytes in Crockford base32, in groups of four joined by `-` (32 characters). Parsing
  ignores case, spaces and dashes, and maps `O`→`0`, `I`/`L`→`1`.
- File `keys/keyring.json`, zod-validated on read, written to a temporary file, flushed and renamed, mode `0600`.
  It holds only salts, parameters and wrapped keys.
- API (names may differ slightly, keep the meaning):
  - `createKeyring(passphrase) → { keyring, recoveryCode, keys }`. The code is returned once and never stored.
  - `unwrapKey(keyring, 'documents' | 'vault', { passphrase } | { recoveryCode }) → Buffer`. A wrong secret gives
    one typed error, the same for both kinds, with no hint which part was wrong.
  - `changePassphrase(keyring, { passphrase } | { recoveryCode }, newPassphrase) → keyring`. Rewraps both keys.
    No object is rewritten. The recovery wrap stays valid.
  - `readKeyring(dir)`, `writeKeyring(dir, keyring)`.

## 2. Object format (`object-cipher.ts`)

One encrypted file per object, streamed, so memory stays bounded for any size.

```text
header (44 bytes): "AEO1" | version 0x01 | purpose (0x01 documents, 0x02 vault) | 2 bytes zero | salt 32 bytes | chunk size u32 BE (65536)
chunk i:           ciphertext of up to 65536 bytes | 16-byte GCM tag
```

- File key: HKDF-SHA256(key = the documents or vault key, salt = the header salt, info = `alter-ego object 1`), 32 bytes.
- Nonce of chunk i: 8 bytes `i` big-endian, then 4 bytes: `00000001` for the last chunk, otherwise `00000000`.
- Additional data of every chunk: the whole header. So the header is authenticated, and a chunk cannot move.
- Every chunk but the last is full. An empty file is one last chunk with empty plaintext.
- `encryptStream(key, purpose) → Transform` and `decryptStream(key) → Transform`. Decryption yields a chunk's
  plaintext only after its tag checks. It fails, with one typed error, on: a wrong magic, version, purpose or
  chunk size; any changed byte; a missing last chunk (cut-off file); data after the last chunk; a chunk shorter
  than its tag. The decryptor learns which chunk is last by reading one chunk ahead.
- The caller passes the purpose it expects; a documents object never opens with the vault key and the other way round.

## 3. Object store (`object-store.ts`)

- Directory `objects/<first 2 hex>/<id>`, directories `0700`, files `0600`.
- Object id: HMAC-SHA256 of the plaintext, keyed with HKDF(key, salt empty, info `alter-ego object id 1|<purpose>`),
  hex. So the same file under documents and under the vault gets two different ids and is never shared.
- `put(source: Readable, purpose) → { id, sha256, size }`: one pass that encrypts into `staging/` while it computes
  the id, the plain SHA-256 and the size; then flush and rename into place. If the id exists already, the temp file
  is deleted and the existing object counts (stored once). On any error the temp file is removed.
- `open(id, purpose) → Readable` of the plaintext. A failed check is an error on the stream; document that a
  caller must not use the data before the stream ends without error.
- `verify(id, purpose) → boolean`: reads everything, checks that HMAC and the id match.
- `remove(id)`.
- Ids are validated (`^[0-9a-f]{64}$`) before any path is built.

## Not to do

- No change to sign-in, upload, `VaultStore`, migrations or the web. No existing behaviour changes.
- Never log a key, a passphrase, a recovery code or plaintext.

## Done when

- Tests show: round trip for 0 bytes, 1 byte, exactly 64 KiB, 64 KiB + 1, and 3 MiB; one changed byte anywhere
  (header, a middle chunk, a tag, the last chunk) is refused; a cut-off file and one with extra bytes are refused;
  two chunks swapped are refused; a documents object does not open as vault; the same content gives the same id
  and is stored once; documents and vault give different ids; the recovery code opens both keys and survives a
  passphrase change; a wrong passphrase and a wrong code give the same error; the keyring file is `0600` and holds
  no key in the clear; a 200 MiB stream from a generator goes through `put` and `open` without holding it in memory
  (assert the heap grows by less than 64 MiB). Use small scrypt parameters in tests through an option; the
  defaults stay as above.
- `docs/26-file-system.md`: a short "Built" line under slice 1 (library only, not yet used).
- `pnpm check` passes.
- One commit: `feat(storage): encrypted objects and a keyring with a recovery code`.
