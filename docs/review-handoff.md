# Review handoff — 2026-12-13

Prepared by the implementation worker for the supervising reviewer. This stage
completed three authorized work items: specification corrections, a clean local
Git bootstrap, and Stage 0 — Foundations (workspace, tooling, application
shell).

## 1. Specification corrections applied

- `04-data-model.md` — `identity_document` now versions renewals and multiple
  passports instead of forcing one per person/type; `employment` and
  `identity_document` uniqueness no longer forbids corrected versions.
  `index_generation` uses a generation identity with a partial unique for one
  active generation per index family. Claims define predicate, typed value,
  review state, and normalized lineage (`summary_dependency`,
  `draft_dependency`); revision history is separated from validity and
  historical values are never mutated in place.
- `05-documents-retrieval.md` — embedding bytes may be deduplicated by text
  hash, but passage rows are never reused across document versions. The index
  watermark is a change sequence (capturing edits and deletions), publication
  is atomic, and the ACL filters deleted/revoked content immediately.
- `06-security-authority.md` — the sequence diagram now shows the disclose
  check; working-directory/environment scoping is separated from an OS sandbox
  (not claimed implemented), and the revocation cutoff is stated honestly.
- `07-agents-workflows.md` and `15-api-tool-contracts.md` — local idempotency
  keys are no longer claimed as exactly-once external effects; added
  transactional compare-and-swap dispatch, lease fencing tokens, fresh checks
  at the send boundary, and no blind retry after unknown outcomes.
- `01-product.md`, `09-domains.md` — owner-specific exclusions removed; generic
  onboarding examples only.
- `11-installation-operations.md` — backup pins referenced vault versions for
  the duration of the snapshot plus copy (or pauses all mutations).
- `14-references.md` — ISO 4217 references the SIX maintenance agency, not
  Wikipedia; reachability is labelled as such, not capability.

## 2. Repository bootstrap

- All Git worktrees were confirmed nested under the repository root
  (`.worktrees/dev-db`, `.worktrees/dev-tasks`,
  `.claude/worktrees/agent-ac0190330f575d1cf`). No genuinely external worktree
  path existed, so the nested worktrees and the old `.git/` were removed and
  local Git was re-initialized.
- The obsolete `.claude/` directory was removed rather than kept as an empty
  legacy config. `.vscode/`, the root guidance files, `.clinerules`, and
  `.gitignore` were preserved.
- Branch layout: `docs/bootstrap` and `main` point at the reviewed docs
  snapshot; `chore/v1-foundations` is the working branch carrying this stage.
  No remote is configured; GitHub, remotes, and other repositories were not
  touched. Commits were created with `git commit-tree` (no tool attribution).

## 3. Foundations implemented

- **Workspace.** pnpm monorepo: `apps/api` (NestJS), `apps/web` (React + Vite),
  `packages/shared` (Zod schemas and types), `packages/storage` (better-sqlite3
  migrations and typed repositories).
- **Pinning.** Node.js 22 LTS (`engines.node >=22.12.0`), pnpm 11.9.0 via
  `packageManager`, TypeScript 5.9.3, all dependency versions resolved from the
  registry and committed in `pnpm-lock.yaml`. Strict TS flags from
  [10](10-engineering.md); flat ESLint config with typed rules; Prettier;
  Husky + lint-staged; commitlint; `.editorconfig`; `.gitignore`; GitHub CI and
  a PR template.
- **Storage decision.** Raw SQL over better-sqlite3 (13.2.0) with a typed
  repository layer and migration runner — no ORM. The compatibility test
  (synthetic temporary DB) verifies foreign-key enforcement, transaction
  rollback, FTS5, and an embedded sqlite-vec (0.1.9) vector round-trip.
- **Application shell.** A loopback NestJS API serves `/api/health` and the
  built React dashboard from the same process. The health report is honest:
  database/FTS/vector report `available`, while provider and browser report
  `unavailable` with reasons (not yet implemented). The dashboard has a
  responsive navigation shell for Chat, Memory, Documents, Cases, Approvals,
  Activity, and Settings. Persisted state lives outside the repo under the OS
  user-data directory (`ALTER_EGO_DATA_DIR` overrides for tests).

## 4. Checks run (all green)

- `pnpm lint` — flat ESLint with typed rules, no errors.
- `pnpm typecheck` — strict `tsc --noEmit` across all packages.
- `pnpm test` — 10 tests: storage compatibility (FK, rollback, FTS5, vector,
  migrations), shared schema validation, API health e2e, web fetch client.
- `pnpm build` — shared, storage, api, and web all build.
- `pnpm format:check` — Prettier clean.
- `pnpm docs:check` — 219 relative Markdown links resolve; 8 Mermaid diagrams
  parse (mermaid 12 with a jsdom-backed headless harness).

`pnpm check` runs all of the above. Verified end-to-end: the API boots and
serves `/api/health` and the built static assets.

## Next stage

Stage 1 — Memory core: schema, claims and controlled learning, vault
ingestion, FTS retrieval, and backup/restore, per
[12](12-roadmap-validation.md). No remote pushes, PRs, or merges were performed;
the next task follows after supervisor review.
