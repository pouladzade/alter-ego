# Active context — alter-ego

Updated **2026-12-14**. This file records current engineering state; the
canonical design remains in [`../README.md`](../README.md) and its linked docs.

## Repository and review state

- The private repository is `pouladzade/alter-ego`. PRs #1–#6 merged
  foundations, memory core, authority, conversations/domains, operations, and
  provider execution. PR #7 (`feat/v1-gmail`) contains the Gmail connector and
  LinkedIn-assisted job source; inspect GitHub for its current merge state.
- Operations (PR #5) verified a clean linux-x64 install/launch/health/stop plus
  backup/restore end-to-end. Provider execution (PR #6) is merged but its
  dedicated-home login and live smoke remain unexercised (synthetic only).
- Cline does implementation work; Codex supervises architecture, security,
  tests, and PR review. Synthetic tests only. No live personal-account actions.

## Product capabilities now implemented on branches

- Owner setup and sign-in, scoped grants, exact approvals, audit, lease fencing,
  and stale draft invalidation.
- SQLite identity, claims with provenance and temporal validity, relationships,
  a private document vault, PDF/text extraction, and FTS5 search.
- Durable local chat, goals, job/email cases, versioned drafts, checkpoints,
  questions, approvals, and activity views. Chat and job/email drafts support
  bounded provider runs (Codex app-server) once case-scoped grants are given;
  without a grant the run is blocked and reported truthfully.
- Backup/verify/restore and retention in the operations branch. Backup uses a
  staged publish, verifies manifests, keeps active backup pins, and supports an
  optional passphrase. It releases its own pin inside the published SQLite
  snapshot (the snapshot is taken while the pin is active), so a restored
  database never carries an unreleased pin that would block retention; the live
  pin is released in a `finally` after all blobs are copied. Restore stages data
  before replacing an offline target and is fenced by an interprocess lifecycle
  lock (held by the API for its whole process lifetime) so it cannot overwrite
  an alive-but-idle installation.

## Current gates

1. Provider execution (Stage 4A, merged via PR #6) is implemented and hardened
   after supervisor review: the Codex app-server adapter now uses a
   fresh random permission-profile id and a persistent isolated `CODEX_HOME`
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
   disabled; dedicated-home login and live smoke remain unexercised.
2. The Gmail connector is synthetically verified with the provider and
   operations baseline. Owner OAuth activation and live send validation remain
   unperformed; development uses synthetic fixtures only.
3. Implement and verify external browser/email action adapters and
   reconciliation on synthetic fixtures before enabling dispatch. Add a local
   embedder only after the model size, quality, and packaging gate is measured.

The Gmail connector + LinkedIn-assisted job source are implemented on
`feat/v1-gmail` (see [18-gmail-linkedin.md](../18-gmail-linkedin.md)). A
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

The **Gmail UI completion slice** is implemented on
`feat/v1-gmail-linkedin-ready` (synthetic tests only, no live account):

- Mailbox search (`GET /api/integrations/gmail/search`) now returns
  `{id, threadId, subject, from, date}` hits — the real client fetches bounded
  per-message metadata — so the owner selects a recognizable message instead of
  copying raw Gmail message/thread ids. The raw-id import form was removed from
  the UI.
- The Mail & Jobs view covers the whole local slice: secret-key
  setup/unlock/lock panel (password fields, booleans only in responses; setup
  refuses replacement, wrong unlock passphrase is a typed 401 and leaves state
  unchanged), connection panel, mailbox search & owner-selected import, and a
  reply pipeline (draft → submit → exact-payload approve/reject inline →
  explicit act+disclose authorize → dispatch → reconcile of unknown outcomes).
  Nothing auto-sends; a dispatch without a connected account is blocked
  truthfully and leaves the action unchanged.
- Fixed a pre-existing UI gap: after a page reload the in-memory CSRF token was
  lost and every POST failed with 403 "missing CSRF token"; the app now
  re-fetches the session-bound token from `/api/auth/csrf` once the session is
  confirmed.
- Verified: `pnpm check` green; a live browser session exercised secret-key
  setup/lock/wrong-passphrase/unlock, connection configuration with PKCE
  authorization URL, the reply pipeline through approve/authorize with scoped
  act+disclose grants, and the truthful no-connection dispatch block (zero
  dispatch rows, action left in `Approved`). Success/reconcile paths are
  covered by the synthetic e2e suite with the fake Gmail client.

V1 is **not complete**. There is no live provider login/smoke, browser, or mail
dispatch yet, and the Gmail connector is synthetic-only. See
[`progress.md`](progress.md) for stage and validation-gate status.

## LinkedIn-assisted job application V1 slice (2026-12-14)

On `feat/v1-gmail-linkedin-ready` (synthetic tests only, no live account):

- The misleading `attemptedAt`/`preparing` job-source semantics are gone.
  Migration `009-jobs-application-assist` rebuilds `job_source` with
  owner-supplied `posting_text`/`company`/`location` and separate stage
  timestamps (`prepared_at`, `handed_off_at`, `submitted_at`, `confirmed_at`,
  `abandoned_at`), mapping legacy rows (details recovered from the linked case
  payload where present).
- `prepare` opens a jobs case whose payload carries the real posting text,
  company, location, and source link — it composes no placeholder draft.
  `POST /api/integrations/jobs/:id/draft` generates a tailored
  `job_application` draft through the existing provider draft service under
  the claim-granular grant gate (owner-selected profile facts only, prompt
  forbids invented applicant facts); a blocked/unavailable provider yields no
  draft and is reported truthfully, and the manual compose path (existing
  domains draft endpoint) is always available. Provider job drafts pin the
  LinkedIn source link as their `target` in the approved snapshot.
- Strict staged transitions, each guarded in SQL and validated in the service:
  `prepared` → `handed_off` (requires a reviewed, approved, non-stale draft) →
  `submitted_by_owner` → `confirmed`; `abandoned` only before submission.
  Invalid transitions (double prepare, handoff without a reviewed draft,
  confirm straight after handoff, abandon after submission) are rejected and
  tested at both the repository and service levels.
- The Mail & Jobs UI covers the whole slice: registration with posting
  text/company/location (alert sources are chosen from imported messages),
  prepare, provider generation with claim checkboxes and truthful blocked
  status, inline manual compose, draft revise/submit/approve review path, and
  handoff → submitted → confirmed/abandon controls.

Owner activation gates remain: provider dedicated-home login/live smoke, Gmail
OAuth activation, and any live account use are unperformed.
