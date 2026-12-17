# Project specification

For ongoing implementation, read the [project memory bank](memory-bank/README.md)
and [supervisor handoff](memory-bank/session-handoff.md) first.

Established: **2026-12-12**. Reviewed: **2026-12-13**. Product: **alter-ego**.

This directory is the canonical design for a new personal digital representative.
It specifies intended behavior. Where a document describes something not yet
built it says so; the implemented state is in
[progress](memory-bank/progress.md).

## Read in this order

| Document                                                          | Purpose                                                    |
| ----------------------------------------------------------------- | ---------------------------------------------------------- |
| [01 — Product](01-product.md)                                     | Vision, scope, user experience, success criteria           |
| [02 — Architecture](02-architecture.md)                           | Stack, modules, processes, boundaries                      |
| [03 — Memory and knowledge graph](03-memory-knowledge-graph.md)   | Identity, claims, relationships, time, learning            |
| [04 — Data model](04-data-model.md)                               | Canonical records, constraints, lifecycle                  |
| [05 — Documents and retrieval](05-documents-retrieval.md)         | Vault ingestion, text search, vectors, evidence            |
| [06 — Security and authority](06-security-authority.md)           | Access, disclosure, approvals, isolation                   |
| [07 — Agents and workflows](07-agents-workflows.md)               | Delegation, scheduling, recovery, external actions         |
| [08 — Interaction and UI](08-interaction-ui.md)                   | Chat, memory editing, approvals, activity                  |
| [09 — Domains](09-domains.md)                                     | Jobs, email, housing, future capabilities                  |
| [10 — Engineering](10-engineering.md)                             | TypeScript, repository layout, conventions, verification   |
| [11 — Installation and operations](11-installation-operations.md) | Packaging, backups, updates, diagnostics                   |
| [12 — Roadmap and validation](12-roadmap-validation.md)           | Evidence required before implementation and release        |
| [13 — Decisions](13-decisions.md)                                 | Decisions, trade-offs, open questions, change policy       |
| [14 — References](14-references.md)                               | Primary sources and verification notes                     |
| [15 — API and tool contracts](15-api-tool-contracts.md)           | Application, provider, event, and tool interfaces          |
| [16 — Operations implementation](16-operations.md)                | Installer, launch, backup/restore, retention (Stage 5)     |
| [17 — Provider execution](17-provider-execution.md)               | Codex app-server adapter, isolation, runs, usage           |
| [18 — Gmail connector and LinkedIn](18-gmail-linkedin.md)         | Superseded: removed V1 Gmail connector + job source        |
| [19 — Google Cloud setup guide](19-google-cloud-setup.md)         | Superseded OAuth setup; provider login steps remain        |
| [20 — Browser-first agent](20-browser-agent.md)                   | Agent board, task queue, limits; Gmail/LinkedIn by browser |
| [21 — Design brief](21-design-brief.md)                           | Brief for the UI, theme, color and icon design work        |
| [22 — Voice plan](22-voice-plan.md)                               | Plan for speaking to the agent and hearing replies         |
| [23 — Claude and Cline workflow](23-claude-cline-workflow.md)     | How lead and worker agents split and verify the work       |
| [24 — Embeddings plan](24-embeddings-plan.md)                     | Local multilingual embeddings and hybrid search plan       |
| [25 — Backlog and work tracking](25-backlog-practice.md)          | Issues, board, sprints and how agents take work            |

## Settled direction

- Application code is TypeScript. Backend: Node.js and NestJS. UI: React and Vite.
- One owner and one authoritative local installation initially; local web UI first.
- A polished installer and one launch command; managed helper processes are fine.
- Existing AI subscriptions remain required. Supported integration must be
  demonstrated; silently switching to separately billed APIs is not acceptable.
- SQLite owns structured memory, relationships, workflow state, and approvals.
- A typed temporal personal knowledge graph is part of the logical memory model.
- Original files live in a private vault. Keyword and semantic search are indexes.
- Permission checks cover data, model processing, disclosure, and actions.
- Specialists share authorized views of one identity and personal history.

## Specification language

**Required** describes a product invariant or settled owner requirement.
**Proposed** describes an implementation choice to verify before adoption.
**Gate** describes evidence required before dependent work or deployment.
Examples use synthetic values unless identified as product requirements.

**V1 versus long-term schema.** The data model ([04](04-data-model.md)), API
([15](15-api-tool-contracts.md)), and workflow documents describe the long-term
target schema in full. V1 implements a subset, staged through
[12](12-roadmap-validation.md): each stage lists exactly what is built and
tested, and the docs label anything not yet implemented as intended or proposed
behavior, never as a working feature. A capability that is not in a completed
stage is not presented as available.

## Current repository and cleanup boundary

The legacy prototype has been fully removed from the working tree: `bin/`,
`run.sh`, `tests/`, `tasks/`, `.lead/`, `me/`, `journal/`, `outbox/`, `state/`,
`memory/`, and browser artifacts are gone, along with the legacy `.claude/`
directory (obsolete settings and nested agent worktrees). There are no
historical import candidates and no data migration from the prototype; the new
application starts from a clean state. Personal choices from the prototype are
not carried forward as software policy.

The old local Git history — including the nested worktrees it referenced — has
been removed and the repository re-initialized from a clean, reviewed snapshot.
`.vscode/` editor settings, the root guidance files, and `.gitignore` are
preserved.

No remote publication is part of this change. The new local repository has no
remote configured; publication requires an explicitly reviewed code-only
export or another owner-approved approach.
