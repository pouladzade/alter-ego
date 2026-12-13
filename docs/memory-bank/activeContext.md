# Active context — alter-ego

Updated **2026-12-13**. This file records current engineering state; the
canonical design remains in [`../README.md`](../README.md) and its linked docs.

## Repository and review state

- The private repository is `pouladzade/alter-ego`. `main` contains the clean
  specification baseline. Draft PRs #1–#4 contain foundations, memory core,
  authority, and durable conversations/domain workflows respectively. Their
  self-hosted CI checks are green.
- `feat/v1-operations` contains the Linux-first installer, one-command launch,
  database and vault backup/restore, retention, diagnostics, and reviewer
  hardening. Local `pnpm check` passes **102 tests**. The installer was
  exercised end-to-end on a clean linux-x64 checkout (see
  [16-operations.md](../16-operations.md)); the branch is awaiting publication
  as a draft PR.
- Cline does implementation work; Codex supervises architecture, security,
  tests, and PR review. Synthetic tests only. No live personal-account actions.

## Product capabilities now implemented on branches

- Owner setup and sign-in, scoped grants, exact approvals, audit, lease fencing,
  and stale draft invalidation.
- SQLite identity, claims with provenance and temporal validity, relationships,
  a private document vault, PDF/text extraction, and FTS5 search.
- Durable local chat, goals, job/email cases, versioned drafts, checkpoints,
  questions, approvals, and activity views. Chat reports provider unavailability
  truthfully; cases and drafts are local fixture workflows.
- Backup/verify/restore and retention in the operations branch. Backup uses a
  staged publish, verifies manifests, keeps active backup pins, and supports an
  optional passphrase. It releases its own pin inside the published SQLite
  snapshot (the snapshot is taken while the pin is active), so a restored
  database never carries an unreleased pin that would block retention; the live
  pin is released in a `finally` after all blobs are copied. Restore stages data
  before replacing an offline target and is fenced by an interprocess lifecycle
  lock (held by the API for its whole process lifetime) so it cannot overwrite
  an alive-but-idle installation.

## Immediate work

1. Provider execution (Stage 4A) is implemented on `feat/v1-provider` and was
   hardened after supervisor review: the Codex app-server adapter now uses a
   fresh random permission-profile id and an isolated per-run `CODEX_HOME`
   (no inherited config/MCP/auth) and requires a stable case-scoped
   `read` + `process` grant before any case data or memory enters the provider
   context (blocked run + zero case data otherwise, with an owner API/UI grant
   path). Memory authorization is **claim-granular** (`resourceKind = claim` on
   the specific claim ID): the owner grants per-claim access and a subject-level
   grant no longer unlocks sibling claims on the same subject. The adapter fails
   closed on unexpected config files or symlinks in the isolated home, verifies
   the effective `config/read` against the measured Codex 0.177.4 shape
   (`mcp_servers` empty, nested `features.*=false`, `web_search=disabled`,
   `default_permissions`, `permissions.<profile>.network.enabled=false`, and the
   expected `permissions.<profile>.filesystem` grants/denies — blocking as
   unproven on any missing field or unexpected read/write grant), and collapses
   nested filesystem denies to minimal roots. `grantCaseAccess` prevalidates
   every selected claim before creating any grant so an invalid claim leaves no
   partial case-processing grants. The JSON-RPC client rejects initialize errors, never
   fabricates completion on exit/timeout, and records usage only when the model
   and both token counts were observed. Automatic memory extraction is not
   implemented and is reported truthfully. Browser/email dispatch remain
   disabled.
2. Publish the operations branch after supervisor review and green CI. The
   installer has now been exercised on a clean linux-x64 target; remaining
   targets are unmeasured.
3. Implement and verify external browser/email action adapters and
   reconciliation on synthetic fixtures before enabling dispatch. Add a local
   embedder only after the model size, quality, and packaging gate is measured.

V1 is **not complete**. There is no live provider, browser, or mail dispatch
yet, and no clean-target installation evidence. See
[`progress.md`](progress.md) for stage and validation-gate status.
