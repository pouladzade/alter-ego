# Active context — alter-ego

Last updated **2026-12-13**. Current focus and next steps. Canonical:
[`../12-roadmap-validation.md`](../12-roadmap-validation.md),
[`../review-handoff.md`](../review-handoff.md).

## Latest work (done, reviewed)

- Specification drafted and reviewed (2026-12-12 established, 2026-12-13 reviewed).
- Architecture corrections applied across canonical docs (see [`../review-handoff.md`](../review-handoff.md)).
- Legacy Python prototype, code/data, and nested worktrees removed.
- Local Git bootstrapped: commit `e3e73dc` (`docs: bootstrap reviewed project
specification`); `main` baseline; working branch `chore/v1-foundations`. No
  remote configured.

## Current task

**Stage 0 — Foundations**, handled by the active Foundations Cline worker:
selecting/installing workspace tooling (pnpm workspace, strict TypeScript,
ESLint/Prettier, CI, migration harness, test setup, docs checks) and
implementing the application shell. In progress — **not** complete.

## Active parallel work

- **Provider spike** (separate, in `/tmp`): timed out and aborted; restart with
  the probe fixes recorded in [session-handoff.md](session-handoff.md). Supervisor confirmed Codex 0.163.0
  authenticated via ChatGPT; safe no-tools transport/isolation still requires
  proof. No validated result yet.

## Next tasks (in stage order)

1. Finish Stage 0; gate = green lint/typecheck/test/build on a fixture database.
2. Stage 1 — Memory core (schema, claims/controlled learning, vault ingestion,
   FTS retrieval, backup/restore).
3. Stage 2 — Authority (grants, approvals/snapshots, audit, isolation gates).
4. Stage 3 — Conversations and first domain (jobs/email on synthetic fixtures).
5. Stage 4 — Provider and browser integration (blocked by provider adapter gate).
6. Stage 5 — Installer and operations.

Full stage/gate detail: [`../12-roadmap-validation.md`](../12-roadmap-validation.md).

## Outstanding findings / decisions to make

- Provider adapter route: which subscription supports required capabilities —
  unresolved; prior spike aborted without proof.
- ORM choice: Prisma is prior candidate only; compatibility spike pending.
- Backup/restore encryption UX: needs owner review.
- PR publication: owner authorized a **new PRIVATE** GitHub repository
  `pouladzade/alter-ego` for PR, but it has **not** been created yet; the old
  remote remains untouched. No publish/push without owner authorization.

## Standing constraints

- Owner directed continuing with Cline through a working V1.
- Real-account submissions are **not** authorized during development; synthetic
  tests only.
- Repository docs and owner decisions take precedence over these notes.

## Supervisor model switch

Owner requested a cheaper supervising model. Read [session-handoff.md](session-handoff.md)
for running task identifiers, logs, saved task briefs and next actions. The
foundations worker continues; V1 is still the active objective.
