# Active context — alter-ego

Last updated **2026-12-13**. Current focus and next steps. Canonical:
[`../12-roadmap-validation.md`](../12-roadmap-validation.md),
[`../review-handoff.md`](../review-handoff.md).

## Latest work (done, reviewed)

- Specification drafted and reviewed (2026-12-12 established, 2026-12-13 reviewed).
- Architecture corrections applied across canonical docs (see [`../review-handoff.md`](../review-handoff.md)).
- Legacy Python prototype, code/data, and nested worktrees removed.
- **Stage 0 — Foundations** implemented and verified: pnpm workspace, strict
  TypeScript, ESLint/Prettier/Husky, migration harness, SQLite compatibility
  spike (better-sqlite3 + FTS5 + sqlite-vec), NestJS/React shell, health
  endpoint. Commit `ee4de75`.
- **Stage 1 — Memory core** implemented and verified on branch
  `feat/v1-memory-core` (this change): migrations `002-memory-core` (owner
  identity, typed temporal entities, claims with provenance/review/supersession,
  evidence, relationships, document vault with content-hash versioning, passages
  - FTS5), typed repositories over better-sqlite3 (parameterized SQL,
    transactions, FK/check/uniqueness), vault store with path-traversal protection
    and restrictive permissions, streaming upload with type/size limits, plain
    text + PDF extraction (`unpdf`), truthful vector-adapter boundary (embedder
    Gate unresolved — reported unavailable, no fake vectors), owner-UI API
    endpoints, and React Memory/Documents views that use them. `pnpm check` is
    green (lint/typecheck/test/build/format/docs); 31 tests pass.
- **Stage 2 — Authority** implemented on the same branch: local owner
  authentication (scrypt passphrase setup/sign-in, hashed sessions, session-bound
  CSRF token, loopback origin + binding enforcement), the `003-authority`
  migration (owner credential/session, scoped grants, approvals + immutable
  snapshots, append-only audit, actions/drafts with idempotency and lease
  fencing), deny-by-default worker evaluation for read/process/disclose/act,
  approval queue, and dispatch reported as an unavailable capability (no real
  effect). React UI gains setup/sign-in/sign-out plus Grants, Approvals, and
  Activity views. Stage 1 security findings addressed: data dir/db permissions,
  upload temp file symlink check, loopback binding. `pnpm check` green; 52 tests
  pass (auth/CSRF, four permission decisions, revocation, expiry, payload
  mismatch, invalid transitions, audit, claim invalidation).
- **Stage 3 — Conversations and first domain** implemented on branch
  `feat/v1-conversations-domains`: the `004-conversations-domains` migration
  (goals, typed cases with an append-only event log, conversations/messages/
  questions, durable versioned drafts with stale-assumption flags, workflow
  steps/checkpoints), a domains module (goals/cases/drafts/workflows/questions/
  unified activity timeline), a conversations module (persisted chat with named
  local commands and a truthful provider-unavailable reply — no fabricated
  agent replies), approval expiry/revocation, and unknown-outcome
  reconciliation. React UI gains Chat and Cases views; Approvals shows the exact
  payload and revoke; Activity shows actual events/audit. `pnpm check` green;
  68 tests pass (persistence/restart, draft-revision invalidation, goal
  pause/stop, case transitions, checkpoint resume, unknown-outcome retry
  blocking, API auth, UI integration). Browser and mail dispatch remain disabled.

## Current task

**Stage 5 — Installer and operations**: implemented on branch `feat/v1-operations`
(this change), not yet reviewed. No merge/push until review.

- Consistent database + vault **backup/restore** with active version pinning
  (`backup_pin`), a `manifest.json` with per-file SHA-256 hashes, an optional
  passphrase (AES-256-GCM + scrypt), and restore that verifies hashes and rejects
  a mismatched database/vault pair. A synthetic restore exercise passes
  (`packages/storage/test/backup-restore.test.ts`).
- **Retention** reclaims tombstoned vault blobs after a grace period while
  respecting active backup pins, and tombstoning now also invalidates passage
  embeddings (derived search-index propagation).
- **Installer/launcher** (`tools/install.sh`, `tools/launch.sh`) bundle a pinned
  Node LTS locally and provide one-command supervised start; an **operations
  CLI** (`pnpm ops backup|restore|verify|retention|release-pins|doctor`) wraps
  the library.
- Health/diagnostics extended with honest `backup`/`retention` capability
  status. `pnpm check` is green; 99 tests pass (48 storage).

### Reviewer fixes applied (this change, uncommitted)

- `createBackup` now refuses a missing source DB, an existing output dir, and
  output/data nesting in either direction; it builds in a staging dir beside the
  destination and publishes only after verification.
- Backup pins always release in `finally`; retention fails closed for any active
  pin (no stale-pin timeout) and `pnpm ops release-pins` recovers abandoned pins.
- Manifest fields/paths are validated as untrusted input (shape, hash format,
  path confinement, duplicates, database file name); restore builds atomically
  with rollback and rejects an actively used database.
- CLI passphrase reads from file/env/stdin/prompt (echo hidden), never
  recommended via argv; installer fails closed on checksum and launch.sh puts the
  bundled runtime on PATH.

**Honest limits:** no provider/browser helper in V1 (Stage 4 blocked); the
installer has not been exercised end-to-end on a clean target in CI, so no
global-installation or clean-target claim is made.

## Next tasks (in stage order)

1. Finish Stage 1: backup/restore implemented and exercised (see above).
2. Stage 2 — Authority: implemented, awaiting supervisor review.
3. Stage 3 — Conversations and first domain: implemented, awaiting supervisor review.
4. Stage 4 — Provider and browser integration (blocked by provider adapter gate).
5. Stage 5 — Installer and operations: implemented (this change), awaiting review;
   clean-target validation remains.

Full stage/gate detail: [`../12-roadmap-validation.md`](../12-roadmap-validation.md).

## Outstanding findings / decisions to make

- Provider adapter route: which subscription supports required capabilities —
  unresolved; prior spike aborted without proof.
- **Embedder choice** (local embedding model) remains an open Gate; Stage 1
  ships a truthful `unavailable` vector adapter, not fake vectors.
- Backup/restore encryption UX: optional passphrase is implemented and tested;
  owner acceptance of the UX still pending.
- PR publication: the **new PRIVATE** GitHub repository `pouladzade/alter-ego`
  now exists as `origin`; `main`, `chore/v1-foundations`, `feat/v1-memory-core`,
  `feat/v1-authority`, and `feat/v1-conversations-domains` are pushed there.
  `feat/v1-operations` (Stage 5) is **local only**. No further push/publish
  without owner authorization.

## Standing constraints

- Owner directed continuing with Cline through a working V1.
- Real-account submissions are **not** authorized during development; synthetic
  tests only.
- Repository docs and owner decisions take precedence over these notes.

## New-agent orientation

A complete, zero-prior-knowledge orientation for a new supervisor or agent
lives in [session-handoff.md](session-handoff.md). Read it first; it supersedes
this file's historical details about past worker sessions.
