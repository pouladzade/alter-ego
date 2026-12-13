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

**Stage 3 — Conversations and first domain**: implemented and verified; the
supervisor has not yet reviewed. No merge/push until review.

## Next tasks (in stage order)

1. Finish Stage 1: backup/restore script and a passing restore exercise (release
   gate in [`../11-installation-operations.md`](../11-installation-operations.md)).
2. Stage 2 — Authority: implemented, awaiting supervisor review.
3. Stage 3 — Conversations and first domain: implemented, awaiting supervisor review.
4. Stage 4 — Provider and browser integration (blocked by provider adapter gate).
5. Stage 5 — Installer and operations.

Full stage/gate detail: [`../12-roadmap-validation.md`](../12-roadmap-validation.md).

## Outstanding findings / decisions to make

- Provider adapter route: which subscription supports required capabilities —
  unresolved; prior spike aborted without proof.
- **Embedder choice** (local embedding model) remains an open Gate; Stage 1
  ships a truthful `unavailable` vector adapter, not fake vectors.
- Backup/restore encryption UX: needs owner review.
- PR publication: owner authorized a **new PRIVATE** GitHub repository
  `pouladzade/alter-ego` for PR, but it has **not** been created yet; the old
  remote remains untouched. No publish/push without owner authorization.

## Standing constraints

- Owner directed continuing with Cline through a working V1.
- Real-account submissions are **not** authorized during development; synthetic
  tests only.
- Repository docs and owner decisions take precedence over these notes.

## Supervisor model switch

Owner requested a cheaper supervising model. Read [session-handoff.md](session-handoff.md)
for running task identifiers, logs, saved task briefs and next actions. V1 is
still the active objective.
