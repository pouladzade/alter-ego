# Progress — alter-ego

Last updated **2026-12-13**. Verified completion vs in-progress vs blocked.
Never mark a stage complete on plans or claims alone — only on observed evidence
(tests, demos, measurements). Canonical stage/gate definitions:
[`../12-roadmap-validation.md`](../12-roadmap-validation.md).

## Legend

- **Done (verified)** — evidence exists and was reviewed.
- **In progress** — active work, not yet verified.
- **Blocked** — waiting on a gate or decision.
- **Not started** — planned, no active work.

## Long-term spec vs shipped subset

The canonical docs describe the **long-term target** schema and behavior in
full. **V1 is a staged subset**; only stages below marked "Done (verified)" are
shipped/available. Everything else in the spec is intended or proposed behavior,
not a working feature.

## Spec and cleanup

| Item                                                 | Status          | Evidence                                                                       |
| ---------------------------------------------------- | --------------- | ------------------------------------------------------------------------------ |
| Specification drafted and reviewed                   | Done (verified) | Review 2026-12-13; [`../README.md`](../README.md)                              |
| Architecture corrections applied                     | Done (verified) | [`../review-handoff.md`](../review-handoff.md)                                 |
| Legacy Python/code/data and nested worktrees removed | Done (verified) | [`../README.md`](../README.md), [`../review-handoff.md`](../review-handoff.md) |
| Local Git bootstrapped                               | Done (verified) | Commit `e3e73dc`; branches `main`, `chore/v1-foundations`                      |

## Implementation stages

| Stage                                | Status          | Evidence / note                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------ | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0 — Foundations                      | Done (verified) | Commit `ee4de75`; green lint/typecheck/test/build on a fixture database.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 1 — Memory core                      | Done on branch  | Memory/vault/retrieval on `feat/v1-memory-core`; backup/restore exercise on `feat/v1-operations`. PR #2 and local checks green.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 2 — Authority                        | Done on branch  | `feat/v1-authority`, including first-launch security fix; PR #3 and local checks green.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 3 — Conversations and first domain   | Done on branch  | `feat/v1-conversations-domains`; 79 tests and PR #4 CI green. Provider and external effects are still unavailable.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 4 — Provider and browser integration | In progress     | ChatGPT authentication and initial OS sandbox denial proven in a synthetic spike. Narrow context-only isolation is under test; adapter and browser dispatch remain unimplemented.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 5 — Installer and operations         | Done on branch  | `feat/v1-operations`; backup/restore/retention + installer/launcher + CLI + lifecycle lock; 102 tests and `pnpm check` pass. Clean linux-x64 install/launch/health/stop verified.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Gmail connector + LinkedIn (V1)      | In progress     | `feat/v1-gmail`; configuration-gated OAuth now PKCE (S256) with short-lived one-time state completed through a loopback callback, passphrase-derived at-rest key whose salt+verifier live in SQLite `app_meta` (portable with backup/restore, zeroize-on-lock), owner-selected imports with provenance/grants + single-mailbox From/To and thread-id validation, exact-payload dispatch with thread/in-reply-to pinned in the snapshot, header-injection + bracket-balanced Message-ID + RFC 2047 long-subject hardening, and `in:sent`+SENT-label `rfc822msgid` reconciliation that keeps absence pending and never lets an incoming-only match confirm a send. Synthetic tests only; no live account. |

## Validation gates

| Gate                               | Status      | Note                                                                                                                                                                                                                                                                          |
| ---------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Provider adapter feasibility       | In progress | Codex 0.177.4 authenticated via ChatGPT; synthetic sandbox denial proven. Narrow context-only isolation must pass before personal data use.                                                                                                                                   |
| Storage layer compatibility        | Done        | better-sqlite3 + FTS5 + sqlite-vec + migration workflow verified on linux-x64 (Stage 0 spike + Stage 1 tests).                                                                                                                                                                |
| Vector extension portability       | Partially   | sqlite-vec round-trip verified on linux-x64; other targets still unmeasured.                                                                                                                                                                                                  |
| Embedder choice                    | Open        | No local embedder adopted; Stage 1 ships a truthful `unavailable` vector adapter, not fake vectors.                                                                                                                                                                           |
| Browser feasibility per site       | Not started | —                                                                                                                                                                                                                                                                             |
| Backup/restore                     | Done        | Implemented + synthetic restore exercise passes; restore fenced by an interprocess lifecycle lock; clean linux-x64 install/restore verified end-to-end. Backup releases its own pin inside the published snapshot so a restored DB is never retention-blocked by a stale pin. |
| Privacy review of context assembly | Not started | —                                                                                                                                                                                                                                                                             |

## Publication

| Item                                           | Status | Note                                                                                             |
| ---------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------ |
| New PRIVATE GitHub repo `pouladzade/alter-ego` | Done   | Created at `https://github.com/pouladzade/alter-ego`; baseline `main` and draft PRs #1–#4 exist. |

## Confirmed non-goals during development

- Real-account submissions are not authorized; synthetic tests only.
- No secrets or personal documents belong in this memory bank.
- This memory bank is engineering continuity, not the product database or a
  second source of truth.
