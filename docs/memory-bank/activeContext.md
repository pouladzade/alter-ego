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

1. Finish narrow Codex app-server isolation proof. A first synthetic test
   confirmed ChatGPT subscription authentication and OS sandbox denial, but
   the profile allowed the entire home directory. A second test must restrict
   reads to a dedicated context directory and deny `.codex` and private app
   data before any personal context enters the adapter.
2. Publish the operations branch after supervisor review and green CI. The
   installer has now been exercised on a clean linux-x64 target; remaining
   targets are unmeasured.
3. Implement the provider adapter, context assembly, bounded job/email draft
   run, and UI status using the proven profile. If isolation cannot be proven,
   keep the provider unavailable and investigate an OS-level jail.
4. Implement and verify external browser/email action adapters and
   reconciliation on synthetic fixtures before enabling dispatch. Add a local
   embedder only after the model size, quality, and packaging gate is measured.

The Gmail connector + LinkedIn-assisted job source are implemented on
`feat/v1-gmail` (see [17-gmail-linkedin.md](../17-gmail-linkedin.md)). A
follow-up supervisor review produced further hardening, now applied and under
test: OAuth PKCE (S256) with a short-lived one-time state and optional desktop
client secret, completed through an actual loopback callback at
`http://127.0.0.1:3000/oauth2callback` (public page clears the ephemeral code
from history, then makes a same-origin authenticated CSRF-protected POST); a
passphrase-derived at-rest key whose salt + verifier live in the SQLite
`app_meta` table (portable with backup/restore) with a zeroize-on-`lock()`
lifecycle; single-mailbox From/To enforcement and bracket-balanced Message-ID
validation plus RFC 2047 long-subject folding; `in:sent` + SENT-label
`rfc822msgid` reconciliation that keeps absence-of-Sent pending and never lets
an incoming-only match confirm a send; and HTTPS-only LinkedIn links with
validated job-alert provenance. This is synthetic-only; the connector remains
configured-but-disconnected until the owner supplies a client id and completes
OAuth.

V1 is **not complete**. There is no live provider, browser, or mail dispatch
yet, and no clean-target installation evidence. See
[`progress.md`](progress.md) for stage and validation-gate status.
