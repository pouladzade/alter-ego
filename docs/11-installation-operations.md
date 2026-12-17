# Installation and operations

Specification established 2026-12-12; reviewed 2026-12-13. Intended behavior,
not an implemented product feature.

**Implementation status (2026-12-13):** the installer, launcher, operations
CLI, backup/restore, and retention described below are implemented for
Linux-first V1 in [16 — Operations implementation](16-operations.md), which
also records the honest limits that remain (no provider/browser helper, install
script not yet validated on a clean target).

## Installer and launch

- One installer sets up the application and a supported Node.js LTS runtime
  plus managed helpers; no global developer Node setup is required
  ([02](02-architecture.md)).
- One launch command starts the application, which supervises provider and
  browser helpers. A helper failure must not corrupt canonical data or
  terminate unrelated work ([02](02-architecture.md)).
- The service binds to loopback initially; remote access is a later
  authenticated deployment mode ([06](06-security-authority.md)).

## First-launch bootstrap flow

On a fresh installation there is no owner credential yet, so `POST
/api/auth/setup` is reachable. To prevent a malicious external website from
submitting a cross-site form to loopback and claiming the installation, the
local web UI must send the same-origin `Origin` and JSON content type, and the
request must arrive on the expected loopback `Host`/port. A local CLI can
complete setup without a browser by supplying a one-time bootstrap secret:

1. On first launch the server writes a random secret to
   `bootstrap-secret` (mode `0600`) inside the state directory and prints it to
   the console once.
2. The CLI reads the secret from that file (or the console) and sends it in the
   `X-Bootstrap-Token` header with a JSON body, in place of an `Origin`.
3. The secret is single-use and is invalidated after setup succeeds; a second
   setup attempt is rejected with `CONFLICT`.

Setup is atomic: only one of several concurrent setup requests can succeed.

## Data locations

| Location                  | Content                                          | Notes                                                                                  |
| ------------------------- | ------------------------------------------------ | -------------------------------------------------------------------------------------- |
| State directory           | SQLite database, application state               | Outside the repository; restrictive permissions                                        |
| Vault directory           | Original files ([05](05-documents-retrieval.md)) | Never in source control; becomes the encrypted object store in [26](26-file-system.md) |
| Browser profile directory | Per-account browser storage                      | Never shared across accounts                                                           |
| Log directory             | Rotated logs                                     | Redaction policy applied                                                               |

## Backup and restore

Backups capture the database and the vault as one consistent unit. A
checkpoint-then-copy is not sufficient on its own: a file could be deleted or
replaced between the database snapshot and the file copy, leaving the backup
referencing a vault version that no longer exists. Consistency requires one of
two approaches:

1. **Pin** every immutable vault version referenced by the database snapshot so
   deletion is deferred for the duration of the SQLite snapshot plus the file
   copy (the retention policy respects active pins), or
2. **Pause** both database and vault mutations for the entire backup.

Either way, the procedure is:

1. Start the backup and establish the consistency guarantee (pin or full
   pause).
2. Snapshot the database (SQLite backup API) and checkpoint WAL.
3. Copy vault files and record a manifest with per-file hashes.
4. Release pins / resume writes; store database copy + manifest + vault
   snapshot together.

Restore verifies the manifest hashes, restores database and vault together, and
reopens the application; a mismatched pair is rejected, not silently mixed.
An automated backup/restore exercise is a release gate
([12](12-roadmap-validation.md)).

**Proposed**: encrypted backups with a separate backup key; key loss makes the
backup unreadable — an honest limit the installer documents
([06](06-security-authority.md)).

## Updates

- Forward-only migrations run after a backup and a preflight check; each
  update states its rollback path (restore). **Not built yet:** today migrations run at
  startup without an automatic backup, and a newer database is not refused.
- Helper runtimes and provider adapters are version-pinned; provider
  authentication state survives updates.
- Updates verify installation health before declaring success.

## Diagnostics and retention

- A health endpoint reports database, vault, helpers, and provider
  authentication state; the UI surfaces blocked runs and expired leases
  ([08](08-interaction-ui.md)).
- Logs rotate, redact personal content, and are covered by the retention
  policy together with provider transcripts and backups. There is no promise
  of immediate erasure from immutable backups or external systems
  ([03](03-memory-knowledge-graph.md)).
- Usage accounting records elapsed time, provider usage, and blocked work per
  goal and case ([01](01-product.md)).

## Moving and exporting

Designed, not built ([26](26-file-system.md)): `.ego` moves the whole clone to another laptop
or app version, `.vault` moves the vault or one section, `ops export --plain` writes a readable folder tree,
and share packages hand documents to other people. `ops backup` stays for quick recovery on
the same version. Installing an expert is described in [27](27-expert-platform.md).

## Portability

Supported installation targets and resource budgets are measured during
validation; no claims are made before measurement
([12](12-roadmap-validation.md)).
