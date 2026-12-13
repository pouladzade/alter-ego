# Operations implementation (Stage 5)

Established 2026-12-13. This document records what the installer, launcher,
operations CLI, backup/restore, and retention actually implement in V1, and the
honest limits that remain. It complements the intended behavior in
[11 — Installation and operations](11-installation-operations.md); nothing here
claims a capability that has not been tested.

## Installer and launch (Linux-first)

- `tools/install.sh` installs a **bundled, pinned Node.js LTS** runtime into a
  local `.runtime/` directory (not a system/global install) and builds the
  application, including the native `better-sqlite3` and `sqlite-vec`
  extensions via the workspace `allowBuilds` config. No global developer Node
  setup is required.
- `tools/launch.sh` is the **one-command start**: it builds the static frontend
  if needed and runs the API from the bundled runtime, which serves the built
  frontend from the same process. It **supervises** the process with bounded
  backoff on unexpected exit and stops cleanly on SIGTERM/SIGINT.
- The service binds to loopback only (see `apps/api/src/main.ts`); state lives
  in the OS user-data directory (see `packages/storage/src/data-dir.ts`), never
  in the repository.

**Honest limits:**

- There is **no provider or browser helper** to supervise in V1: those
  integrations are not implemented (Stage 4 is blocked on the provider adapter
  gate) and the app reports them as unavailable.
- `tools/install.sh` downloads the Node runtime on first run and therefore
  needs network access. It has **not yet been exercised end-to-end on a clean
  target** in CI, so no global-installation or clean-target claim is made.

## Operations CLI

`pnpm ops <command>` (builds `@alter-ego/storage` then runs
`packages/storage/dist/cli.js`):

| Command     | Purpose                                                                   |
| ----------- | ------------------------------------------------------------------------- |
| `backup`    | Consistent database + vault backup (`--output`, optional `--passphrase`). |
| `restore`   | Verify and restore a backup (`--backup`, optional `--passphrase`).        |
| `verify`    | Verify manifest hashes and internal consistency without writing.          |
| `retention` | Reclaim tombstoned vault blobs (respects active backup pins).             |
| `doctor`    | Print installation diagnostics and honest capability status.              |

## Backup and restore

Backups capture the SQLite database and the private vault as one consistent
unit, exactly as required by [11](11-installation-operations.md):

1. A **backup pin** is recorded in the live database so retention defers
   physical blob deletion for the duration of the copy (active version pinning).
2. The database is snapshotted with the SQLite backup API and WAL is
   checkpointed as part of the snapshot.
3. Every vault blob referenced by a non-tombstoned file version is copied and
   recorded in a `manifest.json` with its plaintext SHA-256 and byte size.
4. The pin is released and the database copy, manifest, and vault snapshot are
   stored together.

The manifest records the app version, a SHA-256 of the database snapshot, and
the per-file hashes. **Restore verifies every hash and size, then checks that
the database snapshot references only vault blobs present in the backup**; a
mismatched database/vault pair is rejected rather than silently mixed. A
passing restore exercise is asserted in
`packages/storage/test/backup-restore.test.ts`.

### Encryption decision (documented)

V1 supports an **optional passphrase** that encrypts the backup with
AES-256-GCM using a key derived with scrypt (random salt, recorded in the
manifest). Unencrypted backups are the default and live inside the owner-only
(`0700`) state directory. This matches the proposal in
[06](06-security-authority.md) and [13](13-decisions.md) with honest limits:
encryption protects against casual disk access, not against a process running
with the key loaded, and **a lost passphrase makes an encrypted backup
unreadable**. The UX remains optional and has not been reviewed by the owner.

## Retention and deletion propagation

- Tombstoning a vault file (see `VaultRepository.tombstoneFile`) immediately
  invalidates its passages **and its `passage_embedding` rows** and removes its
  FTS5 rows, so deleted content is filtered from search at once.
- `runRetention` physically reclaims content-addressed blobs that are
  referenced only by tombstoned files after a grace period (default 24h), but
  **never while a backup pin is active** and never for a hash still referenced
  by a live file (deduplicated blobs are preserved). Every removal appends a
  `retention_event` row for auditability; recovery is by restore.

## Diagnostics and honest capability status

`GET /api/health` reports real status: database, full-text search, vector
extension, embedding (unavailable — no pinned embedder), provider (unavailable),
browser (unavailable), backup, and retention. `pnpm ops doctor` prints the same
information from the command line. There is no telemetry and no fabricated
capability status.
