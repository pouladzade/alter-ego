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
  setup is required. The bundled runtime pins **Node.js 22.24.0** (the latest
  "Jod" LTS), because the pinned package manager (`pnpm` 11.9.0) requires
  Node >= 22.13; a system Node is reused only when it also ships `corepack`,
  since official Node >= 25 distributions dropped corepack.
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
  needs network access. It has been exercised end-to-end on a clean linux-x64
  checkout (see "Clean-target validation" below); other platforms and targets
  remain unmeasured.

### Clean-target validation (2026-12-13)

`tools/install.sh` was run from a clean checkout in an isolated temporary
directory on this linux-x64 host with **no preinstalled project `node_modules`**
and only synthetic state (no global config, no personal accounts). Result:
install downloaded the pinned Node 22.24.0 runtime, verified its SHA-256 against
the authoritative `SHASUMS256.txt`, enabled the pinned pnpm via corepack,
installed dependencies from the frozen lockfile, and built the application
(including the native SQLite extensions) — exit 0. `tools/launch.sh` then
started the supervised API on loopback, `GET /api/health` returned
`status: ok` with `migrationsApplied: 5`, restore was denied while the API was
idle and succeeded after it exited, and the API stopped cleanly on SIGTERM.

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
3. Because the snapshot is taken while the pin is active, the backup's own pin is
   **released inside the snapshot** before it is hashed and encrypted, so a
   restored database never reintroduces an unreleased pin that would make
   retention fail closed forever. Only the backup's own pin is released; any
   other pin captured in the snapshot is left untouched.
4. Every vault blob referenced by a non-tombstoned file version is copied and
   recorded in a `manifest.json` with its plaintext SHA-256 and byte size.
5. The live pin is released in a `finally` block only after every vault blob has
   been copied, and the database copy, manifest, and vault snapshot are stored
   together.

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
an actively used database (see the lifecycle lock below), and swaps the staged
result into place only after re-verifying it — with the previous directory
renamed aside and restored on rollback if the swap fails. A passing restore
exercise is asserted in `packages/storage/test/backup-restore.test.ts`, along
with the path-safety, manifest-validation, and active-process-rejection cases.

### Lifecycle lock (restore cannot overwrite a live installation)

The application holds an **interprocess lifecycle lock for its entire process
lifetime**, and restore refuses to overwrite an installation whose lock is held.
The lock is implemented in `packages/storage/src/lifecycle-lock.ts` as a
dedicated SQLite file (`.alter-ego.lock`) opened in **rollback journal mode**
with an `IMMEDIATE` transaction kept open for the process lifetime. In rollback
mode SQLite's `RESERVED` lock is a real POSIX advisory (`fcntl`) lock on the lock
file, so it is held even while the application is idle — unlike a transient
`BEGIN EXCLUSIVE` on a WAL database, which could slip past an alive-but-idle
process. The lock never relies on a PID or on a lockfile's mere existence, and
the operating system releases it automatically when the holding process dies,
so a stale lock file left behind by a crash cannot block a restore forever.
Restore **fails closed**: if the lock file cannot be opened or its lock state
cannot be determined, the restore is refused with a precise diagnostic.

The API acquires the lock on startup (`apps/api/src/main.ts`) before it begins
listening, and releases it on clean shutdown; `GET /api/health` and the loopback
binding are unchanged. This behavior is covered by unit tests and was verified
end-to-end: restore is denied while the API is idle, allowed after it exits, and
a leftover lock file does not block.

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
  always releases its pin in a `finally` (and strips its own pin from the
  snapshot it publishes), the only way an unreleased pin ends up in a _live_
  database is a crash or kill. Recovery is **manual and explicit**:
  `pnpm ops release-pins` (or `releaseAbandonedBackupPins`) releases all
  unreleased pins only after the operator has confirmed no backup is still
  running; it is never invoked automatically.

## Diagnostics and honest capability status

`GET /api/health` reports real status: database, full-text search, vector
extension, embedding (unavailable — no pinned embedder), provider (unavailable),
browser (unavailable), backup, and retention. `pnpm ops doctor` prints the same
information from the command line. There is no telemetry and no fabricated
capability status.
