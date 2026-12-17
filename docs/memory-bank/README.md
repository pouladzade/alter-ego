# Project memory bank — alter-ego

For the latest supervisor switch, read [session-handoff.md](session-handoff.md) first.

Established **2026-12-13**. This directory is engineering continuity memory for
implementers. It is **not** part of the product, **not** a second source of
truth for the application database, and **not** storage for owner identity,
personal data, secrets, or agent runtime state.

## What this is and is not

| Aspect    | This memory bank                                            | What it is _not_                                                  |
| --------- | ----------------------------------------------------------- | ----------------------------------------------------------------- |
| Purpose   | Implementation continuity across sessions/workers           | Owner identity or runtime memory (`03-memory-knowledge-graph.md`) |
| Content   | Status, decisions-in-flight, evidence, outstanding findings | Personal documents, secrets, or live account data                 |
| Authority | Derived notes; canonical docs and owner decisions win       | A second source of truth for the product DB or spec               |
| Scope     | This repository's engineering state                         | A replacement for `docs/` canonical design                        |

## Read this first (before a task)

1. This file and [`activeContext.md`](activeContext.md) — current task and state.
2. [`progress.md`](progress.md) — verified completion vs in-progress vs blocked.
3. The relevant canonical spec: start at [`../README.md`](../README.md), then the
   specific documents below as needed.

Canonical design lives in `../` — this directory only cross-links, it does not
duplicate architecture. Repository docs and owner decisions always take
precedence over these notes; when they disagree, update the note, never the spec.

## Files here

| File                                     | Role                                          |
| ---------------------------------------- | --------------------------------------------- |
| [`projectbrief.md`](projectbrief.md)     | Purpose and scope                             |
| [`productContext.md`](productContext.md) | User needs and problems solved                |
| [`systemPatterns.md`](systemPatterns.md) | Architectural boundaries and invariants       |
| [`techContext.md`](techContext.md)       | Chosen tools vs proposals, gates              |
| [`activeContext.md`](activeContext.md)   | Latest work and current state                 |
| [`progress.md`](progress.md)             | Verified completion vs in-progress vs blocked |

## Maintenance protocol

**Before a task:** read this file, [`activeContext.md`](activeContext.md),
[`progress.md`](progress.md), and the canonical docs relevant to the change
(see [`../README.md`](../README.md) read order and [`../13-decisions.md`](../13-decisions.md)).

**After a task:** update [`activeContext.md`](activeContext.md) and
[`progress.md`](progress.md) with:

- Actual decisions made and their evidence (test results, measured numbers, review outcomes).
- What was verified done vs what remains in-progress or blocked.
- Outstanding findings and unresolved gates.

**Rules:**

- Never mark a stage or capability complete on plans or claims alone — only on
  observed evidence (passing tests, a demo, a measurement).
- Do not copy canonical architecture here; link to `../` documents.
- No secrets, no personal documents, no real-account artifacts.
- Long-term spec vs shipped subset is labelled explicitly (see [`progress.md`](progress.md)).
