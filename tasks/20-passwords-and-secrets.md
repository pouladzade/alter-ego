# Task 20: passwords and secrets (server)

Board item: "Files and vault", phase 4, slice 2. Design: `docs/26-file-system.md`, section "Encryption".
Owner decision 2026-12-18: only passwords and secrets are encrypted, nothing else. Keep it simple.

The contract with the web page is already written: `packages/shared/src/secrets.ts`. Do not change its
shapes; the page is built against them at the same time. The keyring library is
`packages/storage/src/crypto/keyring.ts` (`createKeyring`, `unlockVault`, `createKeyringFile`, `readKeyring`,
`keyringExists`, `parseRecoveryCode`). This task builds the server part only. Do not touch `apps/web`.

## 1. Storage

- Migration `021-secrets.ts`: table `vault_secret` (`id TEXT PRIMARY KEY`, `name TEXT NOT NULL`, `site TEXT`,
  `nonce TEXT NOT NULL`, `ciphertext TEXT NOT NULL`, `created_at TEXT NOT NULL`, `updated_at TEXT NOT NULL`),
  index on `name`. Leave the older `secret` table alone.
- `SecretsRepository` in `packages/storage/src/repositories/`: list (name order, case-insensitive), get, create,
  update, delete. It stores only what it is given; it never sees a key or plaintext.

## 2. Sealing

- One value per entry: the JSON `{ "username": string|null, "secret": string, "note": string|null }`.
- AES-256-GCM with the vault key, a fresh random 12-byte nonce for every write (also on update), additional
  data `alter-ego secret 1|<entry id>` so a sealed value cannot be moved to another entry. Store the nonce
  as hex and ciphertext plus the 16-byte tag as base64.
- A value that fails to open gives a plain error ("This secret could not be opened.") and is never guessed.

## 3. Service and routes (`apps/api/src/secrets/`)

`SecretsService` holds the vault key in memory (`Buffer | null`) and is owner-only (`requireOwner`, like
the other services). `lock()` fills the key with zeros and drops it. Routes, all behind the existing
owner-session and CSRF guards, bodies parsed with the shared zod schemas:

| Route                          | Does                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/secrets`             | `SecretsView`: status and entries without values. Works while locked.                                                                                                                                                                                                                                                                   |
| `POST /api/secrets/setup`      | Body `{ passphrase }`. Refuses (400, "This is not your sign-in passphrase.") unless it matches the owner's stored sign-in passphrase (use `verifyPassphrase` and the owner credential). Refuses (409) when a keyring exists. Creates the keyring with `createKeyringFile`, keeps the key open, returns `{ recoveryCode, status }` once. |
| `POST /api/secrets/unlock`     | `{ passphrase }` or `{ recoveryCode }`. Wrong secret: 400 "Wrong passphrase or recovery code." A malformed code: 400 with the keyring's message. After 5 wrong tries in a row, refuse further tries for 30 s (in memory) with 429 and a plain message. Returns the status.                                                              |
| `POST /api/secrets/lock`       | Locks. Returns the status.                                                                                                                                                                                                                                                                                                              |
| `POST /api/secrets`            | Create. Locked: 409 with code `LOCKED` and "Open the vault first." Returns the entry (no values).                                                                                                                                                                                                                                       |
| `PUT /api/secrets/:id`         | Update. An empty or missing `secret` keeps the stored one. Unknown id: 404.                                                                                                                                                                                                                                                             |
| `DELETE /api/secrets/:id`      | Delete. Works while locked.                                                                                                                                                                                                                                                                                                             |
| `POST /api/secrets/:id/reveal` | Returns `SecretValue` while open.                                                                                                                                                                                                                                                                                                       |

- **Sign-in opens it.** In `AuthService.signIn`, after the passphrase is verified and when a keyring exists
  and the vault is locked, call the service to unlock with that passphrase, in the background (do not slow or
  fail the sign-in; log a failure only as "the vault did not open at sign-in", never with details). Signing
  out locks the vault. A restart starts locked.
- **Audit**: setup, unlock (and failed unlock), lock, create, update, delete and reveal are written to the
  audit log with the entry id and name only. Never a value, username, note, passphrase or recovery code.
- **Nothing leaks.** Check that the request log, error responses, the app log and the audit log never hold a
  request body of these routes. No chat or agent tool gets access in this task.

## 4. Backups keep the keyring

Without `keys/keyring.json`, a restored backup cannot open any secret. Include that file in backups
(`packages/storage/src/operations/backup.ts`, it holds only wrapped keys) and restore it with the database.
Keep the existing backup format working: a backup without the file restores as before. Test both.

## 5. Tests (temporary data directories only, small scrypt cost through an option or env for tests)

- Setup refuses a wrong passphrase and a second setup; returns a code that later opens the vault.
- Create, list, reveal, update keeping the secret, update changing it, delete.
- While locked: list works, create/reveal/update give `LOCKED`.
- Wrong unlock five times, then 429; the recovery code opens it.
- Sign-in opens the vault; sign-out locks it.
- A sealed value moved to another row's id does not open.
- After creating a secret with a known value, that value appears nowhere in the database file bytes, the
  audit log or the app log.
- A backup made after setup restores the keyring, and the restored secret opens.

Docs: one paragraph in `docs/15-api-tool-contracts.md` for the routes; the "Built" line of `docs/26`; a
CHANGELOG line under Unreleased/Added.

Commit: `feat(secrets): passwords and secrets, sealed with the vault key`.
