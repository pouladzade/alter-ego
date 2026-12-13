# System patterns — alter-ego

Last updated **2026-12-13**. Canonical: [`../02-architecture.md`](../02-architecture.md).
Do not duplicate architecture here; record only boundaries and invariants
implementers must keep in mind.

## Architectural boundaries

- **Modular monolith**: one codebase, one application-owned SQLite database.
  Modules call typed services; MCP is an adapter, not the internal bus.
- **TypeScript end to end**: Node.js LTS + NestJS backend; React + Vite static UI
  served by the API (no separate frontend server).
- **SQLite owns structured memory, relationships, workflow state, and approvals**
  ([`../04-data-model.md`](../04-data-model.md)). FKs on, WAL mode.
- **Private vault is the source of truth** for original files; FTS and vector
  search are rebuildable projections ([`../05-documents-retrieval.md`](../05-documents-retrieval.md)).
- **Typed temporal knowledge graph in relational tables** — no separate graph
  server ([`../03-memory-knowledge-graph.md`](../03-memory-knowledge-graph.md)).
- **One authoritative owner identity** shared through scoped views; never
  duplicated per agent.
- **Four separate checks**: read, process, disclose, act — evaluated at use time
  and again before dispatch ([`../06-security-authority.md`](../06-security-authority.md)).
- **Durable workflows** with leases, checkpoints, idempotency, exact
  payload/version approvals; unknown outcomes reconciled before retry
  ([`../07-agents-workflows.md`](../07-agents-workflows.md)).

## Invariants (must hold)

- Coordinator has no implicit unlimited access; scoped like any agent.
- Tool enforcement and isolation are implementation gates — not prompt-only claims.
- No Redis, no microservices, no graph database, no token scraping.
- Domains are extensible code plus validated task definitions; a task
  configuration never weakens global policy.
- One process is not one permanent agent identity; provider transcripts cannot be
  the sole record of progress.

## Current engineering conventions

See [`../10-engineering.md`](../10-engineering.md) for strict TypeScript flags,
lint/format rules, Git conventions, and the definition of done. Branch-first
workflow; no direct pushes to main; no AI tool attribution in commits/PRs.
