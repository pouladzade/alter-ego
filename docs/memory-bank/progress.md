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

| Stage                                | Status          | Evidence / note                                                                                                                                                                                                                                |
| ------------------------------------ | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0 — Foundations                      | Done (verified) | Commit `ee4de75`; green lint/typecheck/test/build on a fixture database.                                                                                                                                                                       |
| 1 — Memory core                      | In progress     | Memory/vault/retrieval done on `feat/v1-memory-core` (31 tests pass). Backup/restore now implemented and exercised (synthetic).                                                                                                                |
| 2 — Authority                        | In progress     | Implemented on `feat/v1-memory-core`; 52 tests pass (`pnpm check` green). Awaiting supervisor review.                                                                                                                                          |
| 3 — Conversations and first domain   | In progress     | Implemented on `feat/v1-conversations-domains`; 68 tests pass (`pnpm check` green). Awaiting supervisor review.                                                                                                                                |
| 4 — Provider and browser integration | Blocked         | Provider adapter feasibility gate unresolved (prior spike timed out)                                                                                                                                                                           |
| 5 — Installer and operations         | In progress     | Implemented on `feat/v1-operations`; backup/restore/retention + installer/launcher + CLI; 99 tests pass. Reviewer fixes applied (path safety, pin fail-closed, manifest validation, atomic restore, passphrase sources, checksum fail-closed). |

## Validation gates

| Gate                               | Status      | Note                                                                                                                                       |
| ---------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Provider adapter feasibility       | Blocked     | Spike aborted at timeout; see supervisor handoff. Codex 0.163.0 authenticated via ChatGPT, but no-tools transport/isolation needs proof    |
| Storage layer compatibility        | Done        | better-sqlite3 + FTS5 + sqlite-vec + migration workflow verified on linux-x64 (Stage 0 spike + Stage 1 tests).                             |
| Vector extension portability       | Partially   | sqlite-vec round-trip verified on linux-x64; other targets still unmeasured.                                                               |
| Embedder choice                    | Open        | No local embedder adopted; Stage 1 ships a truthful `unavailable` vector adapter, not fake vectors.                                        |
| Browser feasibility per site       | Not started | —                                                                                                                                          |
| Backup/restore                     | Done        | Implemented + synthetic restore exercise passes (`packages/storage/test/backup-restore.test.ts`); clean-target install validation remains. |
| Privacy review of context assembly | Not started | —                                                                                                                                          |

## Publication

| Item                                           | Status            | Note                                                              |
| ---------------------------------------------- | ----------------- | ----------------------------------------------------------------- |
| New PRIVATE GitHub repo `pouladzade/alter-ego` | Blocked / pending | Authorized by owner but **not created yet**; old remote untouched |

## Confirmed non-goals during development

- Real-account submissions are not authorized; synthetic tests only.
- No secrets or personal documents belong in this memory bank.
- This memory bank is engineering continuity, not the product database or a
  second source of truth.
