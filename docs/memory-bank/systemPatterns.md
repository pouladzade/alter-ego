# System patterns — alter-ego

Last updated **2026-12-17**. Canonical: [`../02-architecture.md`](../02-architecture.md).
Do not duplicate architecture here; record only boundaries and invariants
implementers must keep in mind.

## Architectural boundaries

- **Modular monolith**: one codebase, one application-owned SQLite database.
  Modules call typed services; MCP is an adapter, not the internal bus.
- **TypeScript end to end**: Node.js LTS + NestJS backend; React + Vite static UI
  served by the API (no separate frontend server).
- **SQLite owns structured memory, relationships, workflow state, and approvals**
  ([`../04-data-model.md`](../04-data-model.md)). FKs on, WAL mode.
- **The document store is the source of truth** for original files; FTS and vector
  search are rebuildable projections ([`../05-documents-retrieval.md`](../05-documents-retrieval.md)).
- **Typed temporal knowledge graph in relational tables** — no separate graph
  server ([`../03-memory-knowledge-graph.md`](../03-memory-knowledge-graph.md)).
- **One authoritative owner identity** shared through scoped views; never
  duplicated per agent.
- **Four separate checks**: read, process, disclose, act — evaluated at use time
  and again before dispatch ([`../06-security-authority.md`](../06-security-authority.md)).
- **Durable workflows** with checkpoints and idempotency; exact approval only outside the limits;
  unknown outcomes reconciled before retry
  ([`../07-agents-workflows.md`](../07-agents-workflows.md)).

## Target boundaries (decided 2026-12-17, not built)

- **Core, experts, capabilities.** Experts are data; capabilities are reviewed code
  ([`../27-expert-platform.md`](../27-expert-platform.md), contract in
  [`../28-expert-specification.md`](../28-expert-specification.md)). Do not add another hardcoded task
  kind.
- **Limit gate at the moment of the effect**, with a ledger that counts attempts.
- **The database is the working truth; files are the portable form**
  ([`../26-file-system.md`](../26-file-system.md)).
- **An expert's page is generated from its JSON files**; no expert name in core or dashboard code.
- **Sealed vault text never enters the main database, logs, or a cloud model.**

## Invariants (must hold)

- Experts and workers get scoped data only. The owner's chat agent acts as the owner but can only
  tighten limits.
- Tool enforcement and isolation are implementation gates — not prompt-only claims.
- No Redis, no microservices, no graph database, no token scraping.
- An expert never weakens the owner's limits and contains no program code.
- One process is not one permanent agent identity; provider transcripts cannot be
  the sole record of progress.

## Current engineering conventions

See [`../10-engineering.md`](../10-engineering.md) for strict TypeScript flags,
lint/format rules, Git conventions, and the definition of done. Branch-first
workflow; no direct pushes to main; no AI tool attribution in commits/PRs.
