# Tech context — alter-ego

Last updated **2026-12-17**. Canonical: [`../13-decisions.md`](../13-decisions.md),
[`../10-engineering.md`](../10-engineering.md). Distinguish settled decisions
from proposals; do not present proposals as working features.

## Settled (Required)

- TypeScript everywhere; Node.js LTS + NestJS + React/Vite ([`../02-architecture.md`](../02-architecture.md)).
- Modular monolith, one owner/local installation, polished installer, one launch command.
- SQLite as canonical database (FKs on, WAL, single writer).
- Private document store outside source control; FTS + embedded vector search as rebuildable projections.
- Typed temporal knowledge graph in relational tables.
- One authoritative owner identity through scoped views.
- Claims with provenance and explicit status; controlled learning with dependent invalidation.
- Four checks: read / process / disclose / act; limits checked at the moment of the effect.
- Durable workflows with checkpoints and idempotency.
- Existing AI subscriptions required; no silent paid API fallback.

See [`../13-decisions.md`](../13-decisions.md) for the full settled table.

## Checked for the file system and expert design (2026-12-17, synthetic data)

- `better-sqlite3` opens a serialized database from memory, including FTS5: usable for
  sealed search indexes.
- `zod` in the installed version builds a validator from JSON Schema: usable for expert forms.
- AES-256-GCM in 64 KiB chunks: 256 MiB in 0.14 s. scrypt with N = 2^17: 0.25 s.
- Argon2 is in newer Node.js versions but not in the supported 22 baseline.
- `age-encryption` 0.3.1 (TypeScript): 2 GiB encrypted and decrypted in 16 s with about 210 MB
  of memory; a changed byte is refused.
- `bubblewrap` starts without administrator rights on the development laptop, hides other
  folders, and blocks the network.
- `@playwright/mcp` 0.0.87 on a local page with a throwaway browser: snapshots are often saved to a
  file; a click names its element in the model's own words; free selectors are accepted
  ([`../28-expert-specification.md`](../28-expert-specification.md), section 7).
- Not checked: whether the browser path can enforce a site allowlist.

## Proposals to verify (Proposed)

| Proposal                                       | Decided by                                                                             |
| ---------------------------------------------- | -------------------------------------------------------------------------------------- |
| pnpm workspace layout                          | Foundations spike on supported Node LTS                                                |
| Prisma as ORM (prior candidate only)           | Compatibility spike (FTS5, vector ext, migrations)                                     |
| `sqlite-vec` for vector search                 | Portability / rebuild-cost measurement; not used by search yet                         |
| Local embedder                                 | Done: `multilingual-e5-small` ([`../24-embeddings-plan.md`](../24-embeddings-plan.md)) |
| Playwright for browser automation              | Feasibility per target site incl. handover                                             |
| Vault/DB at-rest encryption                    | Owner review of UX and honest limits                                                   |
| Vitest + Playwright test split                 | Adoption during foundations                                                            |
| `verbatimModuleSyntax` and flat ESLint details | Foundations review                                                                     |

## Open gates of the first version

Historical. Current state: [`progress.md`](progress.md); new gates:
[`../12-roadmap-validation.md`](../12-roadmap-validation.md).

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
