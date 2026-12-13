# Engineering

Specification established 2026-12-12; reviewed 2026-12-13. Conventions for the
future implementation; nothing here is implemented yet. Exact dependency
versions are chosen and pinned during foundations — this document fabricates no
version numbers.

## Workspace (proposal)

A pnpm workspace holding one application as a modular monolith
([02](02-architecture.md)):

```mermaid
flowchart TD
    Root[pnpm workspace] --> Api[apps/api — NestJS backend]
    Root --> Ui[apps/ui — React + Vite frontend]
    Root --> Shared[packages/shared — types and utilities]
    Root --> Domains[packages/domain-* — reviewed domain modules]
    Root --> Tooling[tools/ — scripts, migrations, docs checks]
    Ui -->|static build served by| Api
    Domains --> Api
```

- Backend: NestJS modules per the ownership table in
  [02](02-architecture.md), one application-owned SQLite database.
- Frontend: React with Vite; the API app serves the static build; no separate
  frontend server in the installed product.
- Node.js: a supported LTS release, pinned during foundations and managed by
  the installer ([11](11-installation-operations.md)).

## TypeScript strictness

`tsconfig` requirements: `strict`, `noUncheckedIndexedAccess`,
`exactOptionalPropertyTypes`, `noImplicitOverride`, `noImplicitReturns`,
`noFallthroughCasesInSwitch`, `isolatedModules`. Proposed for review:
`verbatimModuleSyntax`.

Lint-level rules: no `any`, no non-null assertions, no implicit `this` typing
issues. Exported APIs declare explicit types; `readonly` and `const` are the
default for data that must not mutate. Named exports everywhere except where a
framework requires a default export.

## Tooling

- **ESLint** flat config with `typescript-eslint` typed linting; import cycle
  detection (`import/no-cycle`) and package boundary rules
  (`no-restricted-imports`) keep the modular monolith honest.
- **Prettier** for formatting; **Husky** with **lint-staged** for pre-commit
  checks; **commitlint** for Conventional Commits. Commit messages describe
  what and why without tool attribution (repository rule).
- **Vitest** for domain, policy, and workflow logic — the meaningful core
  suite. Example required cases: claim supersession invalidates summaries; a
  revoked grant blocks queued actions; a modified payload fails dispatch
  verification; lease expiry resumes from checkpoint; unknown outcomes require
  reconciliation before retry.
- **Playwright** for a selected set of UI and end-to-end flows (approval UX,
  chat question round-trip), not for everything.
- No cargo-cult coverage thresholds and no fake tests for empty packages. Tests
  assert behavior, not counts ([12](12-roadmap-validation.md)).

## Database engineering

- SQLite with `PRAGMA foreign_keys=ON`, WAL mode, and a configured
  `busy_timeout`; the application is the single writer
  ([04](04-data-model.md)).
- Migrations are reviewed, transaction-safe, forward-only, and tested against
  a fixture database; each migration states its rollback story (usually:
  restore backup).
- **ORM: Prisma is the prior candidate, not a finalized decision.** A
  compatibility spike must verify how the ORM handles FTS5 external-content
  tables, the vector extension, and the migration workflow before adoption;
  alternatives (for example Kysely or Drizzle) are evaluated in the same spike.
  Do not present the ORM choice as owner-finalized ([13](13-decisions.md)).

## Continuous integration

CI runs: lint, typecheck, unit/domain tests, build, and documentation checks
(Markdown link validation and Mermaid syntax). CI never fabricates application
test results; gates in [12](12-roadmap-validation.md) define what must be true
at each stage.

## Dependencies and pinning

- All application dependencies, the Node runtime, and managed helpers (browser
  runtime, embedder, extractors) are pinned with lockfiles during foundations.
- Provider integration uses the owner's existing subscription; no silently
  billed separate API path is introduced ([02](02-architecture.md)).
- Adapter feasibility with the supported subscription route is an explicit
  validation gate before dependent work ([12](12-roadmap-validation.md)).

## Git conventions

- Branch-first workflow; no direct pushes to main. Conventional Commits.
- Pull requests use the repository template and a review checklist.
- No AI tool attribution in commits, tags, branches, or PRs (repository rule).

## Definition of done for a change

1. Typecheck, lint, and formatting pass.
2. Meaningful tests cover the changed behavior; no fake tests.
3. Relevant documentation updated in the same change.
4. Migrations reviewed and applied against the fixture database.
5. Authority-relevant changes ship with a test demonstrating the enforcement
   gate ([06](06-security-authority.md)).

