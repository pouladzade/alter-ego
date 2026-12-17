# Engineering

Specification established 2026-12-12; reviewed 2026-12-13. Foundations (Stage 0)
and the Stage 1 memory core implemented 2026-12-13; the exact dependency
versions below are pinned in `package.json` and `pnpm-lock.yaml`. Stage 1 added
the `002-memory-core` migration, typed repositories (entity, claim,
relationship, evidence, vault, search) over better-sqlite3, a content-addressed
vault store, a plain-text/PDF extractor (`unpdf`), and a truthful vector-adapter
boundary.

## Workspace

A pnpm workspace holding one application as a modular monolith
([02](02-architecture.md)):

```mermaid
flowchart TD
    Root[pnpm workspace] --> Api[apps/api — NestJS backend]
    Root --> Web[apps/web — React + Vite frontend]
    Root --> Shared[packages/shared — schemas and types]
    Root --> Storage[packages/storage — migrations and repositories]
    Root --> Tooling[tools/ — scripts, migrations, docs checks]
    Web -->|static build served by| Api
    Storage --> Api
```

- Backend: NestJS modules per the ownership table in
  [02](02-architecture.md), one application-owned SQLite database.
- Frontend: React with Vite; the API app serves the static build; no separate
  frontend server in the installed product.
- Node.js 22 LTS ("Jod") is the supported baseline (`engines.node >=22.12.0`),
  pinned in `.nvmrc`/`.node-version`.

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

- **ESLint** flat config with `typescript-eslint` typed linting. Import cycle
  detection (`import/no-cycle`) and package boundary rules
  (`no-restricted-imports`) are intended but not configured yet.
- **Prettier** for formatting; **Husky** with **lint-staged** for pre-commit
  checks; **commitlint** for Conventional Commits. Commit messages describe
  what and why without tool attribution (repository rule).
- **Vitest** for domain, policy, and workflow logic — the meaningful core
  suite. Example required cases: claim supersession invalidates summaries; a
  revoked grant blocks queued actions; a modified payload fails dispatch
  verification; lease expiry resumes from checkpoint; unknown outcomes require
  reconciliation before retry.
- **Playwright** for a selected set of UI and end-to-end flows (approval UX,
  chat question round-trip), not for everything. Intended; no such tests exist yet.
- No cargo-cult coverage thresholds and no fake tests for empty packages. Tests
  assert behavior, not counts ([12](12-roadmap-validation.md)).

## Rules for the expert platform

- No expert name in core code, migrations, or dashboard components. The check that enforces this is
  part of phase 2 ([28](28-expert-specification.md), section 12).
- Every new table declares whether it is `canonical`, `derived`, `secret`, or `local`
  ([26](26-file-system.md)).
- Every new effect path goes through the limit gate and ships with a test that tries to get past it.

## Database engineering

- SQLite with `PRAGMA foreign_keys=ON`, WAL mode, and a configured
  `busy_timeout`; the application is the single writer
  ([04](04-data-model.md)).
- Migrations are reviewed, transaction-safe, forward-only, and tested against
  a fixture database; each migration states its rollback story (usually:
  restore backup).
- **Storage layer: raw SQL over better-sqlite3 with a typed repository layer
  and a migration runner.** No ORM. The foundations spike verified foreign-key
  enforcement, transaction rollback, FTS5, and an embedded sqlite-vec vector
  round-trip on a synthetic temporary database
  ([13](13-decisions.md)).

## Continuous integration

The repository is public, so CI runs on GitHub-hosted runners (never on the
owner's machine) with read-only token permissions. Every action is pinned to a
full commit SHA; Dependabot proposes weekly updates for npm packages and
actions. Outside contributors' pull requests need the owner's approval before
any workflow runs.

`CI` (every pull request and push to `main`) runs: install with a frozen
lockfile, build, lint, typecheck, tests, format check, documentation checks
(Markdown link validation and Mermaid syntax), version consistency
(`pnpm versions:check`), and a smoke test (`pnpm smoke`) that boots the built
app on a temporary data directory and exercises sign-in, the task queue, the
event log and the CSRF and session guards.

`Security` (pull requests, pushes to `main`, and weekly) runs `pnpm audit` on
production dependencies (fails on high severity) and a gitleaks scan of the full
git history. `main` requires the `checks` job to pass before merging and forbids
force pushes and deletion.

CI never fabricates application test results; gates in
[12](12-roadmap-validation.md) define what must be true at each stage. What CI
cannot cover: the browser agent against real sites. That stays a manual live
check by the owner ([20](20-browser-agent.md)).

## Versioning and releases

Semantic versioning, one version for the whole workspace (`0.y.z` until the
first stable release). `node tools/version.mjs bump <x.y.z>` sets every package
to the same version and `pnpm versions:check` fails CI if they drift. Changes
are recorded in [CHANGELOG.md](../CHANGELOG.md) under "Unreleased" as they land.
To release: move the entries under a new version heading, bump the version,
merge through a pull request, then the owner tags `vX.Y.Z` on `main` (annotated
tag, plain message). Tagging and pushing need the owner's authorization.

## Worker tasks

Larger pieces can be delegated to a worker model through specs in
[`tasks/`](../tasks/_rules.md). A spec names the files, the interfaces and the
checks. The lead reviews the diff, runs `pnpm check`, and looks at the result in
a browser before accepting; a worker's own report is never evidence. Workers
commit locally only, never push, and never touch live accounts. The full process
(worktrees, launch command, review checklist, known pitfalls) is in
[23](23-claude-cline-workflow.md).

## Dependencies and pinning

- All application dependencies, the Node runtime, and managed helpers (browser
  runtime, embedder, extractors) are pinned with lockfiles during foundations.
- Provider integration uses the owner's existing subscription; no silently
  billed separate API path is introduced ([02](02-architecture.md)).
- Adapter feasibility with the supported subscription route is an explicit
  validation gate before dependent work ([12](12-roadmap-validation.md)).

## Git conventions

- Branch-first workflow; no direct pushes to main (branch protection requires the
  `checks` CI job). Conventional Commits.
- Pull requests use the repository template and a review checklist.
- No AI tool attribution in commits, tags, branches, or PRs (repository rule).
- The repository is public and MIT licensed ([LICENSE](../LICENSE)). Use
  synthetic data only; never commit personal data or credentials.

## Definition of done for a change

1. Typecheck, lint, and formatting pass.
2. Meaningful tests cover the changed behavior; no fake tests.
3. Relevant documentation updated in the same change.
4. Migrations reviewed and applied against the fixture database.
5. Authority-relevant changes ship with a test demonstrating the enforcement
   gate ([06](06-security-authority.md)).
