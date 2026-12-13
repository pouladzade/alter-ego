# Roadmap and validation

Specification established 2026-12-12; reviewed 2026-12-13. Stages below are
plans with evidence gates; no completion dates are claimed, and no gate passes
on intentions.

## Staging principle

Every stage lists precise tasks, completion criteria, and a review boundary.
Gates produce evidence (a demo, a test suite result, a measurement) that the
reviewer can inspect. Future stages are sized as Cline-sized tasks
([10](10-engineering.md)).

## Stages

| Stage                                | Scope                                                                                                                  | Gate to the next stage                                                                                   |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| 0 — Foundations                      | pnpm workspace, strict TypeScript, ESLint/Prettier, CI, migration harness, test setup, docs checks, application shell. | Green lint/typecheck/test/build on a fixture database — **done 2026-12-13**.                             |
| 1 — Memory core                      | Schema, claims and controlled learning, vault ingestion, FTS retrieval, backup/restore script.                         | Tests for supersession, invalidation, and provenance-carrying retrieval; backup/restore exercise passes. |
| 2 — Authority                        | Grants, approvals and snapshots, audit, isolation gates.                                                               | Tests prove stale grants, payload mismatch, and revocation all block dispatch.                           |
| 3 — Conversations and first domain   | Chat UI, goals/cases, drafts, approval UX, jobs/email draft workflow on fixtures.                                      | End-to-end jobs/email flow completes on synthetic data with no live accounts.                            |
| 4 — Provider and browser integration | Provider adapter for the owner's existing subscription, browser automation, handover, outbox dispatch, reconciliation. | Adapter feasibility demonstrated; no silent paid fallback; serialization and handover tested.            |
| 5 — Installer and operations         | Installer, one launch command, updates, diagnostics.                                                                   | Install, backup, and restore demonstrated on supported targets.                                          |

Stage 1 progress (2026-12-13): the memory/vault/retrieval half is implemented
and tested on branch `feat/v1-memory-core` — schema, claims with
supersession/current-validity, evidence lineage, content-hash vault ingestion,
FTS5 retrieval with citations, and a truthful vector boundary. The
backup/restore script + exercise is still pending, so Stage 1 is not marked
complete.

Stage 2 progress (2026-12-13, same branch): the local owner authentication
boundary and the authority core are implemented. First-launch setup requires
an owner passphrase (scrypt-hashed, stored as a hash+salt only); all sensitive
routes require a validated, hashed session cookie with `SameSite=Strict`;
state-changing routes additionally require a session-bound CSRF token and a
loopback origin check; the service refuses to bind to a non-loopback host.
Grants are scoped (grantee kind/id, permission, resource kind/id, purpose,
validity) and evaluated fresh at the moment of use with deny-by-default worker
access; approvals bind an immutable SHA-256 snapshot; actions have a
transaction-safe state machine, a unique idempotency key, and lease fencing;
every decision is audited. External dispatch is intentionally reported as an
unavailable capability — no real effect is performed. Tests cover
unauthenticated denial, CSRF/origin failures, all four permission decisions,
revocation, expiry, payload mismatch, invalid transitions, audit, and draft
invalidation on claim supersession. The isolation gates for external
dispatch/browser remain Stage 4 work.

Stage 3 progress (2026-12-13, branch `feat/v1-conversations-domains`): the
durable local workflow and usable UI are implemented. Goals and typed domain
cases (jobs/email) carry a pinned schema version, an explicit state machine,
and an append-only event log; job/email drafts are manually composed in the UI,
versioned per revision, and held for exact-payload approval via the Stage 2
action/approval snapshot. Draft revisions supersede the prior revision and
revoke the prior approval; superseding a claim flags dependent drafts stale.
Approvals support expiry (`valid_until`) and revocation. Workflow runs record
steps, checkpoints (input/plan/question/progress), and expiring leases with
fencing tokens; resume restores from the latest checkpoint and completed steps
are idempotent, so an interrupted external effect is never blindly replayed.
Unknown dispatch outcomes block retry until read-only reconciliation. Owner
chat messages persist in SQLite; replies come only from explicitly named local
commands (`/help`, `/status`) or a truthful provider-unavailable system
message — no fabricated agent replies. The activity timeline renders actual
audit decisions and case events, not dummy metrics. Browser and mail dispatch
remain disabled and reported unavailable. Tests cover persistence/restart,
draft-revision invalidation, goal pause/stop, case transitions, checkpoint
resume, unknown-outcome retry blocking, API auth, and UI integration.

Stage 4 progress (2026-12-13, branch `feat/v1-provider`): the provider adapter
is implemented against the local Codex app-server (ChatGPT subscription). The
fail-closed isolation profile is proven by product code — the synthetic live
smoke reads a synthetic marker from the per-run context directory while the
owner home directory, the app data dir, and an empty isolated `CODEX_HOME` (no
inherited config, MCP, or auth) are enforced at the OS sandbox layer, with
network/apps/browser/computer/web disabled and a fresh random permission profile
id verified from `thread/start`. The adapter fails closed when the active
permission profile or effective sandbox does not match, when `account.type !=
"chatgpt"`, or on any server-initiated tool/approval request. Runs persist
status and usage; owner chat integrates with a bounded provider turn; a bounded
job/email draft run requires a case processing grant and assembles only
grant-authorized context and evidence, materializing an `editing` draft with
provenance. Candidate memory claims require owner acceptance, but automatic
extraction is not implemented (always empty). Browser and email dispatch remain
disabled. See [17-provider-execution.md](17-provider-execution.md).

## Validation gates (evidence before dependent work)

| Gate                               | Evidence required                                                                                                                                                | Blocks                              |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| Provider adapter feasibility       | Supported personal local-runtime integration works with the existing subscription: authentication, structured output, tool calls, cancellation, usage reporting. | All agent work (stage 4).           |
| Storage layer compatibility        | Raw SQL + better-sqlite3 handles FTS5, the vector extension, and the migration workflow — verified on linux-x64.                                                 | Schema adoption (stage 1).          |
| Vector extension portability       | `sqlite-vec` builds and runs on supported targets beyond linux-x64 with acceptable rebuild cost.                                                                 | Vector search adoption (stage 1/5). |
| Embedder choice                    | Local embedder quality/cost measured; or an explicit owner-approved alternative.                                                                                 | Vector search adoption.             |
| Browser feasibility per site       | Read and submit flows verified per target site; CAPTCHA handover demonstrated.                                                                                   | Portal submissions (stage 4).       |
| Backup/restore                     | Automated restore exercise passes.                                                                                                                               | Release.                            |
| Privacy review of context assembly | Demonstrated that coordinator and workers receive only granted data.                                                                                             | Release.                            |

Adapter feasibility with existing subscriptions is a **Required** gate, not a
proposal ([02](02-architecture.md)): no silent paid API fallback and no token
scraping.

## Release criteria

Release requires the success measures from [01](01-product.md) with measured
evidence: correct current answers with provenance, no unauthorized context or
actions in tests, no duplicate submissions, accurate attempted/confirmed
distinction, demonstrated backup restore, and clear usage accounting. Latency,
retrieval recall, package size, and resource budgets are measured during
validation — no numbers are invented here.

## Review boundary

This document's gates are the review checklist for each stage. A stage is not
"done" until its gate evidence exists and is reviewed.
