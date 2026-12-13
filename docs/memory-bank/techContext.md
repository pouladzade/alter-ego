# Tech context — alter-ego

Last updated **2026-12-13**. Canonical: [`../13-decisions.md`](../13-decisions.md),
[`../10-engineering.md`](../10-engineering.md). Distinguish settled decisions
from proposals; do not present proposals as working features.

## Settled (Required)

- TypeScript everywhere; Node.js LTS + NestJS + React/Vite ([`../02-architecture.md`](../02-architecture.md)).
- Modular monolith, one owner/local installation, polished installer, one launch command.
- SQLite as canonical database (FKs on, WAL, single writer).
- Private vault outside source control; FTS + embedded vector search as rebuildable projections.
- Typed temporal knowledge graph in relational tables.
- One authoritative owner identity through scoped views.
- Claims with provenance and explicit status; controlled learning with dependent invalidation.
- Four checks: read / process / disclose / act.
- Durable workflows with leases, checkpoints, idempotency.
- Existing AI subscriptions required; no silent paid API fallback.

See [`../13-decisions.md`](../13-decisions.md) for the full settled table.

## Proposals to verify (Proposed)

| Proposal                                       | Decided by                                                 |
| ---------------------------------------------- | ---------------------------------------------------------- |
| pnpm workspace layout                          | Foundations spike on supported Node LTS                    |
| Prisma as ORM (prior candidate only)           | Compatibility spike (FTS5, vector ext, migrations)         |
| `sqlite-vec` for vector search                 | Portability / rebuild-cost measurement                     |
| Local embedder                                 | Quality/cost measurement; alternative needs owner approval |
| Playwright for browser automation              | Feasibility per target site incl. handover                 |
| Vault/DB at-rest encryption                    | Owner review of UX and honest limits                       |
| Vitest + Playwright test split                 | Adoption during foundations                                |
| `verbatimModuleSyntax` and flat ESLint details | Foundations review                                         |

## Open gates (evidence required before dependent work)

See [`../12-roadmap-validation.md`](../12-roadmap-validation.md):

1. **Provider adapter feasibility** — supported local-runtime integration works
   with the existing subscription (auth, structured output, tool calls,
   cancellation, usage). Blocks all agent work (stage 4). _In flight: separate
   provider spike in `/tmp`; no validated result yet._
2. **ORM compatibility** — FTS5 external-content, vector extension, migrations. Blocks schema adoption (stage 1).
3. **Vector extension portability** — `sqlite-vec` builds/runs on supported targets.
4. **Embedder choice** — local quality/cost measured, or owner-approved alternative.
5. **Browser feasibility per site** — read/submit flows and CAPTCHA handover verified.
6. **Backup/restore** — automated restore exercise passes.
7. **Privacy review of context assembly** — coordinator/workers receive only granted data.

## Current tooling state

- Foundations worker is selecting/installing workspace tooling (pnpm workspace,
  strict TS, ESLint/Prettier, CI, migration harness, test setup). Untracked
  scaffold files exist on `chore/v1-foundations`; not yet committed. Do **not**
  claim tests pass or V1 exists.
- Provider spike: separate, active in `/tmp`. Supervisor confirmed Codex 0.163.0
  authenticated via ChatGPT, but safe no-tools transport/isolation still
  requires proof — no validated provider result yet.
- Node/package versions are chosen and pinned during foundations; none are
  fabricated here ([`../10-engineering.md`](../10-engineering.md)).
