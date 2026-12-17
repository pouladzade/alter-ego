# Project specification

For ongoing implementation, read the [project memory bank](memory-bank/README.md)
and [supervisor handoff](memory-bank/session-handoff.md) first.

Established: **2026-12-12**. Reviewed: **2026-12-17**. Product: **alter-ego**.

This directory is the canonical design of alter-ego, its owner's digital clone: one core,
installed experts, and limits only the owner can loosen. It specifies intended behavior. Where a
document describes something not yet built it says so; the implemented state is in
[progress](memory-bank/progress.md).

**New here?** Read [01](01-product.md), [27](27-expert-platform.md), [28](28-expert-specification.md),
[26](26-file-system.md), and [12](12-roadmap-validation.md), in that order.

## Map

```mermaid
flowchart TD
    P[01 Product] --> A[02 Architecture]
    A --> M[03 Memory and 04 Data model]
    A --> X[27 Expert platform]
    A --> F[26 File system]
    X --> S[28 Expert specification]
    S --> D[09 Planned experts]
    S --> U[08 Screens]
    S --> Q[06 Security and authority]
    F --> M
    S --> R[12 Roadmap]
    F --> R
    R --> N[20 What runs today]
```

## One home per topic

When two documents differ, the home wins and the other is corrected.

| Topic                                               | Home                                        |
| --------------------------------------------------- | ------------------------------------------- |
| What the product is and is not                      | [01](01-product.md)                         |
| Expert file, tasks, effects, limits, gate, ledger   | [28](28-expert-specification.md)            |
| Generated pages, forms, reports                     | [28](28-expert-specification.md), section 9 |
| Why experts are safe enough, and where they are not | [27](27-expert-platform.md)                 |
| Which experts, with examples of their limits        | [09](09-domains.md)                         |
| Vault, documents, photo rules, encryption, formats  | [26](26-file-system.md)                     |
| Facts, trust, voice, context                        | [03](03-memory-knowledge-graph.md)          |
| Tables                                              | [04](04-data-model.md)                      |
| Regular checks, news, access without the browser    | [29](29-checks-and-connectors.md)           |
| Order of work and what counts as finished           | [12](12-roadmap-validation.md)              |
| What the owner decided                              | [13](13-decisions.md)                       |
| What the agent does today                           | [20](20-browser-agent.md)                   |

## Words

| Word           | Meaning                                                                           |
| -------------- | --------------------------------------------------------------------------------- |
| Core           | The clone itself: identity, memory, limits, runner, screens                       |
| Expert         | An installed skill: files, no program code                                        |
| Capability     | Reviewed core code that can act: browser, shell, files, documents                 |
| Effect         | What a step does: look, send, pay, delete, and so on                              |
| Limit          | The owner's rule for an effect: alone, ask, or blocked                            |
| Gate, ledger   | The check right before an effect, and the record of it                            |
| Vault          | Secrets only. In today's code and in older texts "vault" means the document store |
| Document store | All other documents, in groups with sharing rules                                 |
| Task pass      | Permission for one task to use named vault items                                  |

## All documents

### The clone

| Document                                                        | Purpose                                              |
| --------------------------------------------------------------- | ---------------------------------------------------- |
| [01 — Product](01-product.md)                                   | Vision, scope, user experience, success criteria     |
| [02 — Architecture](02-architecture.md)                         | Target, stack, modules, processes, boundaries        |
| [03 — Memory and knowledge graph](03-memory-knowledge-graph.md) | Identity, claims, time, learning, voice, context     |
| [04 — Data model](04-data-model.md)                             | What exists today, canonical records, planned tables |
| [05 — Documents and retrieval](05-documents-retrieval.md)       | Ingestion, text search, vectors, evidence            |
| [06 — Security and authority](06-security-authority.md)         | Access, disclosure, approvals, isolation             |
| [26 — File system and file formats](26-file-system.md)          | Vault, documents, photo rules, formats, encryption   |

### Experts and acting

| Document                                                  | Purpose                                                      |
| --------------------------------------------------------- | ------------------------------------------------------------ |
| [27 — Expert platform](27-expert-platform.md)             | The idea, what is strong and weak, context                   |
| [28 — Expert specification](28-expert-specification.md)   | The contract: manifest, tasks, limits, gate, ledger, screens |
| [29 — Checks and connectors](29-checks-and-connectors.md) | Planned: regular checks, news, access without the browser    |
| [09 — Life areas and experts](09-domains.md)              | Planned experts and the Linux expert                         |
| [07 — Agents and workflows](07-agents-workflows.md)       | Durability, unknown outcomes, handover                       |
| [08 — Interaction and UI](08-interaction-ui.md)           | Screens today and planned                                    |
| [15 — API and tool contracts](15-api-tool-contracts.md)   | Application, provider, event, and tool interfaces            |
| [20 — Browser-first agent](20-browser-agent.md)           | What runs today: board, queue, limits, gate, ledger          |
| [22 — Voice plan](22-voice-plan.md)                       | Speaking to the agent and hearing replies                    |

### Plan and decisions

| Document                                                 | Purpose                                              |
| -------------------------------------------------------- | ---------------------------------------------------- |
| [12 — Roadmap and validation](12-roadmap-validation.md)  | Seven phases and what proves each                    |
| [13 — Decisions](13-decisions.md)                        | Decisions, trade-offs, open questions, change policy |
| [25 — Backlog and work tracking](25-backlog-practice.md) | Issues, board, sprints and how agents take work      |

### Building and running it

| Document                                                          | Purpose                                              |
| ----------------------------------------------------------------- | ---------------------------------------------------- |
| [10 — Engineering](10-engineering.md)                             | TypeScript, repository layout, conventions, checks   |
| [11 — Installation and operations](11-installation-operations.md) | Packaging, backups, updates, diagnostics             |
| [16 — Operations implementation](16-operations.md)                | Installer, launch, backup and restore, configuration |
| [17 — Provider execution](17-provider-execution.md)               | Codex adapter, isolation, runs, usage                |
| [23 — Claude and Cline workflow](23-claude-cline-workflow.md)     | How lead and worker agents split and verify the work |
| [24 — Embeddings plan](24-embeddings-plan.md)                     | Local multilingual embeddings and hybrid search      |
| [14 — References](14-references.md)                               | Primary sources and verification notes               |

### History

| Document                                                  | Why it is kept                                         |
| --------------------------------------------------------- | ------------------------------------------------------ |
| [18 — Gmail connector and LinkedIn](18-gmail-linkedin.md) | Removed connector; explains tables that still exist    |
| [19 — Google Cloud setup guide](19-google-cloud-setup.md) | Superseded setup; its provider login steps still apply |
| [21 — Design brief](21-design-brief.md)                   | Brief behind the current look                          |
| [Review handoff](review-handoff.md)                       | Review of 2026-12-13                                   |

## Settled direction

- Application code is TypeScript. Backend: Node.js and NestJS. UI: React and Vite.
- One owner and one authoritative local installation initially; local web UI first.
- A polished installer and one launch command; managed helper processes are fine.
- Existing AI subscriptions remain required. Supported integration must be
  demonstrated; silently switching to separately billed APIs is not acceptable.
- SQLite owns structured memory, relationships, workflow state, and approvals.
- A typed temporal personal knowledge graph is part of the logical memory model.
- Original files live in a private document store. Keyword and semantic search are indexes.
- Permission checks cover data, model processing, disclosure, and actions.
- Experts share authorized views of one identity and personal history.
- Skills are experts installed from files, never hardcoded, with pages built from their JSON
  ([28](28-expert-specification.md)).
- The vault is for secrets only; photos and videos follow rules ([26](26-file-system.md)).
- Full autonomy within limits the owner defines ([06](06-security-authority.md)).
- The app has its own open file format beside the database ([26](26-file-system.md)).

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

The repository has been public since 2026-12-16 ([13](13-decisions.md)). It holds code and
design only. No personal data belongs in it, its issues, or its pull requests.
