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
- The installer **fails closed on checksum**: it never installs a runtime whose
  SHA-256 could not be verified. The expected hash can be pinned locally via
  `ALTER_EGO_NODE_SHA256`; otherwise it is fetched from the authoritative
  `SHASUMS256.txt` and a failed download aborts the install (no silent corrupt
  download).
- The installer enables the pinned `pnpm` (from `packageManager`) via corepack
  inside the bundled runtime, so the `pnpm` shim lives beside the bundled Node
  binary.
- `tools/launch.sh` is the **one-command start**: it builds the static frontend
  if needed and runs the API from the bundled runtime, which serves the built
  frontend from the same process. It puts the bundled runtime's bin directory on
  `PATH` so the same `pnpm`/Node are used, and it **supervises** the process
  with bounded backoff on unexpected exit and stops cleanly on
  SIGTERM/SIGINT.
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

| Command        | Purpose                                                                |
| -------------- | ---------------------------------------------------------------------- |
| `backup`       | Consistent database + vault backup (`--output`, optional passphrase).  |
| `restore`      | Verify and restore a backup (`--backup`, optional passphrase).         |
| `verify`       | Verify manifest hashes and internal consistency without writing.       |
| `retention`    | Reclaim tombstoned vault blobs (respects active backup pins).          |
| `release-pins` | Release abandoned backup pins after confirming no backup is in flight. |
| `doctor`       | Print installation diagnostics and honest capability status.           |

The backup/restore/verify passphrase is supplied via `--passphrase-file
<path>`, `--passphrase-env <var>`, `--passphrase-stdin`, or
`--passphrase-prompt` (interactive, echo hidden). These sources never put the
passphrase in the process listing. A legacy `--passphrase <pw>` argument still
works but prints a warning, because argv is visible to other local processes.

## Backup and restore

Backups capture the SQLite database and the private vault as one consistent
unit, exactly as required by [11](11-installation-operations.md):

1. A **backup pin** is recorded in the live database so retention defers
   physical blob deletion for the duration of the copy (active version pinning).
2. The database is snapshotted with the SQLite backup API and WAL is
   checkpointed as part of the snapshot.
3. Every vault blob referenced by a non-tombstoned file version is copied and
   recorded in a `manifest.json` with its plaintext SHA-256 and byte size.
4. The pin is released in a `finally` block and the database copy, manifest, and
   vault snapshot are stored together.

`createBackup` is **fail-closed about the filesystem**: it refuses a missing
source database (never silently creates an empty one), refuses an existing
output directory (never deletes unrelated user files), rejects an output nested
inside the data directory and vice versa, builds the backup in a staging
directory beside the destination, and publishes it (atomic rename) only after
the staged backup has been fully written and verified. A failure leaves no
half-written backup behind.

The manifest records the app version, a SHA-256 of the database snapshot, and
the per-file hashes. The manifest is treated as **untrusted input**: its shape,
hash formats, per-entry paths (confined to `vault/<2hex>/<64hex>` derived from
the hash), duplicate entries, and the pinned database file name are all
validated before any file is read or written, so a crafted manifest cannot cause
path traversal or arbitrary reads/writes.

**Restore verifies every hash and size, then checks that the database snapshot
references only vault blobs present in the backup**; a mismatched
database/vault pair is rejected rather than silently mixed. Restore builds the
restored state in a staging directory beside the target, rejects restoring over
an actively used database (exclusive-lock check), and swaps the staged result
into place only after re-verifying it — with the previous directory renamed
aside and restored on rollback if the swap fails. A passing restore exercise is
asserted in `packages/storage/test/backup-restore.test.ts`, along with the
path-safety, manifest-validation, and active-database-rejection cases.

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
- **Fail closed on pins.** An unreleased `backup_pin` blocks deletion
  regardless of its age — a pin has no maximum age, so a long-running backup is
  never silently overtaken by a "stale pin" timeout. Because `createBackup`
  always releases its pin in a `finally`, the only way a pin is left behind is a
  crash or kill. Recovery is **manual and explicit**: `pnpm ops release-pins`
  (or `releaseAbandonedBackupPins`) releases all unreleased pins only after the
  operator has confirmed no backup is still running; it is never invoked
  automatically.

## Diagnostics and honest capability status

`GET /api/health` reports real status: database, full-text search, vector
extension, embedding (unavailable — no pinned embedder), provider (unavailable),
browser (unavailable), backup, and retention. `pnpm ops doctor` prints the same
information from the command line. There is no telemetry and no fabricated
capability status.
