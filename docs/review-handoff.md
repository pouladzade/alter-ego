# Review handoff — 2026-12-13

Prepared by the implementation worker for the supervising reviewer.

## Scope of this stage

Two authorized work items are complete:

1. **Specification corrections** — applied the supervisor's review findings
   across the documentation.
2. **Clean local Git bootstrap** — removed every legacy prototype copy inside
   this repository, then re-initialized local Git from a reviewed snapshot.

## Specification corrections applied

- `04-data-model.md` — `identity_document` now versions renewals and multiple
  passports instead of forcing one per person/type; `employment` and
  `identity_document` uniqueness no longer forbids corrected versions.
  `index_generation` uses a generation identity with a partial unique for one
  active generation per index family. Claims now define predicate, typed
  value, review state, and normalized lineage (`summary_dependency`,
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
  keys no longer claimed as exactly-once external effects; added transactional
  compare-and-swap dispatch, lease fencing tokens, fresh checks at the send
  boundary, and no blind retry after unknown outcomes.
- `01-product.md`, `09-domains.md` — owner-specific exclusions removed; generic
  onboarding examples only.
- `11-installation-operations.md` — backup pins referenced vault versions for
  the duration of the snapshot plus copy (or pauses all mutations).
- `14-references.md` — ISO 4217 references the SIX maintenance agency, not
  Wikipedia; reachability is labelled as such, not capability.

## Repository bootstrap

- All Git worktrees were confirmed nested under the repository root
  (`.worktrees/dev-db`, `.worktrees/dev-tasks`,
  `.claude/worktrees/agent-ac0190330f575d1cf`). No genuinely external worktree
  path existed, so the nested worktrees and the old `.git/` were removed and
  local Git was re-initialized.
- The obsolete `.claude/` directory was removed rather than kept as an empty
  legacy config. `.vscode/`, the root guidance files, `.clinerules`, and
  `.gitignore` were preserved.
- Branch layout: `docs/bootstrap` and `main` point at the reviewed docs
  snapshot; `chore/v1-foundations` is the working branch for the next stage.
  No remote is configured; GitHub, remotes, and other repositories were not
  touched.

## Next stage

Stage 0 — Foundations: the pnpm TypeScript workspace, tooling, and the
application shell. This is the next task and has not yet been implemented.

