# Roadmap and validation

Specification established 2026-12-12; roadmap replaced 2026-12-17. Phases and stages are
plans with evidence gates; no completion dates are claimed, and no gate passes on
intentions.

## Roadmap from 2026-12-17

Goal: one core that is the owner, experts installed from files, and limits only the owner can
loosen ([01](01-product.md), [26](26-file-system.md), [27](27-expert-platform.md),
[28](28-expert-specification.md)). The order
puts safety first, then the platform, so that every later skill is a file and not new core
code.

**The main prototype is email and job applications on LinkedIn** (owner, 2026-12-17). Phases 1 and
2 together deliver it. Every other expert comes after it.

```mermaid
flowchart LR
    P1[1 Safe base] --> P2[2 Main prototype: jobs and email as experts] --> P3[3 Linux expert]
    P2 --> P4[4 Files and vault] --> P5[5 One identity, memory, voice] --> P6[6 Everyday experts] --> P7[7 High-stakes experts and media]
```

| Phase                                        | What is built                                                                                                                                                                                                                                                          | Finished when                                                                                                                                                                                                     |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. Safe base**                             | Limit gate at the moment of sending, effect ledger, reliable Stop, pinned browser tool, first clone test (20 questions)                                                                                                                                                | No test gets an effect past a limit; Stop works after the session expires; a failed or unknown send is never blindly repeated                                                                                     |
| **2. Main prototype on the expert platform** | Expert files, registry, install screens, and a page per expert generated from its file (forms, limits, settings, reports); jobs and email as the first two experts                                                                                                     | Jobs and email complete one run from search to application to reply, inside the limits. Then a pretend shopping expert is added with files only. All checks in [28](28-expert-specification.md), section 12, pass |
| **3. Linux expert**                          | Shell capability in a sandbox, undo journal; look and diagnose, then files, then system repair                                                                                                                                                                         | It finds and fixes a set of planted problems; blocked commands stay blocked; file changes are undone                                                                                                              |
| **4. Files and vault**                       | A keyring and one encrypted vault for secrets only (documents stay plain files, owner 2026-12-18), document records and sets, catalogued folders with photo rules, text from scans and photos (OCR, [05](05-documents-retrieval.md)), `.ego`, `.vault`, share packages | Nothing from the locked vault appears outside it; a secret is filled in only on its own site; export, import, and export again gives identical records                                                            |
| **5. One identity, memory, and voice**       | One agent, facts as the only profile, context builder everywhere, search over all memory, writing examples                                                                                                                                                             | The clone test score rises; the owner cannot reliably tell its messages from their own                                                                                                                            |
| **6. Everyday experts**                      | Apartment, then shopping, then social networks                                                                                                                                                                                                                         | Each runs a trial on its site inside small limits, with every outcome confirmed                                                                                                                                   |
| **7. High-stakes experts and media**         | Tax refund; understanding photos and video; gatekeepers for them                                                                                                                                                                                                       | A past tax year is reproduced from its documents; a described photo and a spoken sentence in a video are found; gatekeepers hold a planted set of photos that must not be shared                                  |

**Job applications keep working throughout.** The owner already uses them, with the CV. No phase
may interrupt them or add an approval to them ([27](27-expert-platform.md)). Which experts come
when is in [09](09-domains.md).

**Checks and connectors** are planned, not built ([29](29-checks-and-connectors.md)). They are not a phase of their own;
each part comes when what it needs exists:

| Part                                                                   | After                                                 | Finished when                                                              |
| ---------------------------------------------------------------------- | ----------------------------------------------------- | -------------------------------------------------------------------------- |
| Checks that remember, "What's new" on Home, quiet hours                | Phase 2                                               | The same item is told once; a planted email starts nothing                 |
| Gmail reading without the browser (owner decides first), then calendar | Phase 4, because of the vault                         | A look with nothing new calls no model; the service itself refuses sending |
| MCP servers                                                            | Phase 3, because of the sandbox, and only when needed | A hostile test server reaches no file and no host outside its list         |

Phase 3 and phase 4 can overlap: the undo journal and allowed folders from phase 3 are reused
by the catalogue in phase 4.

### What each phase starts with

1. **Safe base.** Exact version of the browser tool and no built-in tools in agent sessions;
   limits checked at the effect; attempts counted; duplicates refused; limits changed only by
   the owner; Stop and shutdown fixed; automatic backup before migrations.
2. **Main prototype.** The slices in [27](27-expert-platform.md), in that order: loader and forms,
   generated page, jobs and email running as experts, the flexibility test, then the install screens.
3. **Linux expert.** Read-only diagnosis first. It is useful from the first day and changes
   nothing.
4. **Files and vault.** The slices in [26](26-file-system.md), in that order.
5. **One identity, memory, and voice.** The owner supplies about 20 to 30 of their own
   messages. They stay out of the repository.
6. **Everyday experts.** One site at a time. Shopping starts with a separate low-balance card.
7. **High-stakes experts and media.** The tax expert prepares; the owner submits.

### The clone test

About 20 real questions and replies, growing over time. The owner writes the answers first; the
clone answers without seeing them. The score is kept per release. It runs after every change to
memory, search, voice, or model, and decides whether a larger model is worth it. The real
questions stay on the owner's laptop; the repository holds a synthetic set.

The first version is `pnpm clone-test`. The synthetic set in `tools/clone-test/synthetic.json` has an
invented person (facts, one correction each for three of them, documents, writing examples) and 20
questions in six groups: facts, corrected facts, documents, things it must say it does not know,
things it must not reveal, and replies in the owner's style. Each question lists what code can check:
text it must or must not contain, that it says it does not know, the language, a maximum length.
Style is not judged by code; the answer is printed beside the owner's own. The owner's file
(`--questions`) uses the same versioned format, and its results go to the data folder or to a path
the owner gives, never into the repository. Details in [16](16-operations.md).

### Known risks

| Risk                                        | Answer                                                                     |
| ------------------------------------------- | -------------------------------------------------------------------------- |
| A website restricts the account             | Stop at the first warning, low limits per site, the owner decides per site |
| The browser sends something unforeseen      | Held when it looks final; evidence per site; money limits outside the app  |
| Hostile text in an email or page            | Trust levels; no shell in the same session; limits in code                 |
| The passphrase and recovery code are lost   | Data is lost; said clearly at setup                                        |
| The platform is built but experts stay poor | Clone test and one real expert per phase                                   |

## Stages 0 to 5 (history)

The first version was built in the stages below. They are kept as a record; new work follows
the phases above.

### Staging principle

Every stage lists precise tasks, completion criteria, and a review boundary.
Gates produce evidence (a demo, a test suite result, a measurement) that the
reviewer can inspect ([10](10-engineering.md)).

### Stages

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

## Validation gates from the first version

| Gate                               | Evidence required                                                                                                                                                | Blocks                              |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| Provider adapter feasibility       | Supported personal local-runtime integration works with the existing subscription: authentication, structured output, tool calls, cancellation, usage reporting. | All agent work (stage 4).           |
| Storage layer compatibility        | Raw SQL + better-sqlite3 handles FTS5, the vector extension, and the migration workflow — verified on linux-x64.                                                 | Schema adoption (stage 1).          |
| Vector extension portability       | `sqlite-vec` builds and runs on supported targets beyond linux-x64 with acceptable rebuild cost.                                                                 | Vector search adoption (stage 1/5). |
| Embedder choice                    | Local embedder quality/cost measured; or an explicit owner-approved alternative. Closed 2026-12-16 on a small synthetic set ([24](24-embeddings-plan.md)).       | Vector search adoption.             |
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
