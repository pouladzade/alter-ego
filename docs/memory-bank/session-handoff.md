# New-agent orientation — alter-ego (2026-12-14)

> **Read the update of 2026-12-17 at the end first.** The direction changed: installable
> experts, full autonomy within limits, and an own file format.

This file is the complete starting point for a supervisor or agent that has
**zero prior knowledge** of this project's progress. It replaces the earlier
worker-log-oriented handoff; everything needed to orient is here or linked.
Facts were verified against the repository on 2026-12-14. Git and GitHub remain
authoritative for branch and PR status after this handoff was written.

## What this project is

**alter-ego** is a personal digital representative: a local, single-owner web
application with an evidence-backed typed memory/knowledge graph, a private
document vault, durable workflows with exact-payload approvals, and controlled
authority to act on the owner's behalf (jobs/email first). Everything is local;
existing AI subscriptions are required — no silently billed API fallback. The
canonical specification lives in `docs/` (README first), and the project memory
bank (this directory) tracks engineering continuity only — it is never the
product database, secret storage, or a second source of truth.

## Getting up to speed (read order)

1. This file.
2. `../README.md` (index of the canonical docs) and
   `../12-roadmap-validation.md` (stages + evidence gates).
3. `activeContext.md` and `progress.md` (status tables).
4. `../13-decisions.md` (settled vs proposed) and
   `../10-engineering.md` (conventions).
5. Root `../../README.md` and `../../AGENTS.md`.

## Hard rules (owner-authorized, do not violate)

- **No live accounts.** Real-account submissions, emails, or job applications
  are not authorized during development; synthetic fixtures only.
- **No push/merge without supervisor review.** Branches are pushed to the
  private remote only with authorization; nothing merges to `main` until
  reviewed.
- **No AI tool attribution** anywhere in git/GitHub (commits, tags, branches,
  PRs). Commits here were created with `git commit-tree`, never `git commit`.
- **Branch-first workflow**: feature branch + PR, never push to `main`.
- **Honesty gates**: never present a proposal as a working feature; every
  capability claim needs observed evidence (tests/demo/measurement).
- Legacy prototype and personal data were deleted; do not recover or import.

## Tech stack (pinned)

TypeScript 5.9.3 (strict, `exactOptionalPropertyTypes`,
`noUncheckedIndexedAccess`), Node.js 22 LTS (`engines >=22.12.0`),
pnpm 11.9.0 (`packageManager`), NestJS 12 backend, React 19 + Vite 8 UI,
SQLite via better-sqlite3 13.2.0 (raw SQL, typed repositories, WAL, FKs on),
sqlite-vec 0.1.9 (embedded vectors), FTS5 search, unpdf 3.1.0 extraction,
Vitest tests, ESLint/Prettier/Husky/commitlint. pnpm modular monolith:
`apps/api`, `apps/web`, `packages/shared`, `packages/storage`, `tools/`.

## Repository and git state (verified 2026-12-14)

Current feature worktree: a separate git worktree.
Remote `origin` = `git@github.com:pouladzade/alter-ego.git` (private repo).
`main` was at merge commit `41710c4` (PR #7) when PR #8 was opened. GitHub is
authoritative for its current merge state:

| PR  | Branch                          | Head subject                                        | Status                        |
| --- | ------------------------------- | --------------------------------------------------- | ----------------------------- |
| #1  | `chore/v1-foundations`          | chore: establish v1 application foundations         | Merged                        |
| #2  | `feat/v1-memory-core`           | feat: implement stage 1 memory core                 | Merged                        |
| #3  | `feat/v1-authority`             | feat: implement stage 2 authority                   | Merged                        |
| #4  | `feat/v1-conversations-domains` | feat: implement stage 3 conversations + domain      | Merged                        |
| #5  | `feat/v1-operations`            | feat: implement installer, backup/restore           | Merged                        |
| #6  | `feat/v1-provider`              | feat: implement stage 4A provider execution         | Merged                        |
| #7  | `feat/v1-gmail`                 | feat: add Gmail connector + LinkedIn job source     | Merged                        |
| #8  | `feat/v1-gmail-linkedin-ready`  | feat: complete owner-assisted Gmail and LinkedIn V1 | Merged (CI passed 2026-12-14) |

`feat/v1-gmail` (PR #7) began from the pre-provider baseline and merged
`origin/main` into the feature branch, preserving its already-pushed history.
The branch was synthetically verified with both provider and Gmail code.

## Stage-by-stage status (what exists in the code right now)

| Stage                      | State                | What is actually built and tested                                                                                                                                                                                                                                                                                                                 |
| -------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0 — Foundations            | Done (verified)      | Workspace, strict TS, lint/CI, migration harness, NestJS/React shell, health endpoint.                                                                                                                                                                                                                                                            |
| 1 — Memory core            | Done (verified)      | Migrations `001`/`002`: owner identity, entities, claims, evidence, relationships, vault, documents/pages/passages, FTS5, ingestion jobs, plain-text+PDF extraction, truthful unavailable vector adapter.                                                                                                                                         |
| 2 — Authority              | Done (verified)      | Migration `003`: owner credential, sessions, CSRF, loopback binding, one-time bootstrap secret, grants/approvals/audit/actions, deny-by-default worker evaluation, approval queue.                                                                                                                                                                |
| 3 — Conversations + domain | Done (verified)      | Migration `004`: goals, typed cases + events, conversations/messages/questions, versioned drafts, workflow steps/checkpoints, approvals, reconciliation.                                                                                                                                                                                          |
| 4 — Provider/browser       | Done (synthetic)     | Migration `006-provider`: Codex app-server adapter, fail-closed per-run isolation, case-scoped grants, claim-granular memory grants, persisted run/usage, candidate claims. Browser dispatch still disabled; dedicated-home login/live smoke pending.                                                                                             |
| 5 — Installer/operations   | Done (verified)      | Migration `005-operations`: backup/restore (staged publish, hash-verified manifests, optional passphrase), retention, installer/launcher, ops CLI, lifecycle lock, health. Clean linux-x64 install/launch/backup/restore verified.                                                                                                                |
| Gmail connector + LinkedIn | Removed (2026-12-16) | Migrations `007-mail-connector` + `008-mail-connector-hardening`: PKCE OAuth, encrypted refresh-token store, owner-selected imports, exact-payload dispatch, `rfc822msgid` reconciliation. Built and verified on PRs #7/#8; the code was removed on `feat/browser-agent-board` when the browser agent superseded it (tables and migrations stay). |

Test evidence: `pnpm check` green — 298 tests passed, 1 skipped
(storage 71, api 170, shared 2, web 55).

## The latest work: Gmail connector + LinkedIn (PRs #7 and #8)

- **Gmail** — the V1 connector was a configuration-gated local OAuth desktop
  flow (PKCE S256, one-time state, loopback callback), with minimal separate
  `gmail.readonly` + `gmail.send` scopes, encrypted at-rest refresh tokens
  (AES-256-GCM, passphrase-derived key, salt+verifier in `app_meta`),
  owner-selected single-message imports with provenance + grants, exact-payload
  dispatch with thread/in-reply-to pinned in the approved snapshot, and
  `in:sent`+SENT-label `rfc822msgid` reconciliation (absence stays pending;
  incoming-only never confirms). This connector and its screen were **removed
  on 2026-12-16** (superseded by the browser agent).
- **LinkedIn** — job _source_ only (user-pasted links / imported alerts);
  submission is handed off to the owner. No scraping, login, or automated
  submission. The owner-assisted job application V1 slice (2026-12-14) adds:
  owner-supplied posting text/company/location persisted via migration
  `009-jobs-application-assist`, a prepare step that opens a jobs case with
  those real details (no placeholder draft), provider-assisted or manual
  `job_application` drafting under the claim-granular grant gate, a
  review/edit/approve path that pins the source link in the approved
  snapshot, and strict staged transitions `prepared` → `handed_off` →
  `submitted_by_owner` → `confirmed` (each with its own timestamp; invalid
  transitions rejected and tested).
- **Supervisor review fixes (2026-12-14, on `feat/v1-gmail-linkedin-ready`):**
  job draft runs filter provider context to exactly the selected claim ids
  (fresh grant check per selected claim; earlier selections never re-disclosed;
  generic provider routes unchanged); handoff requires the latest revision to
  be approved and non-stale; alert sources require an owner-pasted HTTPS
  `linkedin.com` `jobUrl` (persisted in migration `009`, kept separate from
  imported-mail provenance, shown in the UI and pinned as the draft target);
  posting text is bounded (20,000 chars) and labeled untrusted data in the
  provider prompt; `docs/19-google-cloud-setup.md` covers the Google Cloud
  Desktop OAuth client, Gmail API enablement, scopes, local connection, and
  dedicated Codex-home login (no real accounts were connected in
  development); the reply approval UI shows the pinned thread and in-reply-to
  reference before approval.

## Open gates and blockers

| Gate                                    | Status                                                                                                          |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Provider adapter feasibility (Required) | **Done synthetically** — Codex app-server adapter + isolation verified; live isolated-home login/smoke pending. |
| Embedder choice                         | **Open.** No local embedding model; vectors are persisted-compatible but search reports unavailable.            |
| sqlite-vec portability                  | Verified linux-x64 only; other targets unmeasured.                                                              |
| Browser feasibility per site / CAPTCHA  | Not started.                                                                                                    |
| Backup/restore                          | **Done** — synthetic exercise + clean linux-x64 install/restore verified.                                       |
| Privacy review of context assembly      | In progress (case-scoped + claim-granular grants).                                                              |

## Outstanding decisions for the supervisor

1. Provider live login/smoke against the isolated home (dedicated-home
   activation) — remains unexercised.
2. Backup encryption UX owner review (optional passphrase implemented).
3. Measured validation numbers (latency, recall, package size, resources).
4. Later authenticated remote-access mode — future stage.

## What remains (next actions, in priority order)

1. Push `feat/browser-agent-board` and open a pull request (owner authorization
   needed to push). It holds the browser agent, central chat agent, task
   detail panel, CI hardening, license and docs. The older OAuth connector
   code was removed on this branch (2026-12-16).
2. Provider dedicated-home login + live smoke (no live send).
3. Browser/email action adapters + reconciliation on synthetic fixtures.
4. Embedder choice measurement; then vector search adoption.

## How to verify any claim

- `pnpm check` — lint, typecheck, test, build, format, docs (green as of this
  write: 258 tests passed, 1 opt-in live test skipped; PR #8 CI also passed).
- `pnpm --filter @alter-ego/storage test` — storage/migration/backup evidence.
- `pnpm ops doctor` — live diagnostics and honest capability status.
- `git log --oneline` per branch — commits are the durable evidence.
- Old worker JSONL logs (if still present under `/tmp/alter-ego-cline-*.jsonl`)
  are historical only; inspect `run_result` objects (`finishReason ===
'completed'`), never trust an `aborted` result.

## Honest limits (never claim these)

- Provider is synthetic-verified only: no dedicated-home login or live smoke;
  browser dispatch is disabled.
- No vector semantic search (no embedder), no OS sandbox beyond per-run provider
  isolation, no remote access mode, no multi-user UI.
- Gmail and LinkedIn run only through the browser agent; the earlier OAuth
  connector was removed (2026-12-16).
- Encryption protects against casual disk access, not a process with the key
  loaded; a lost passphrase makes an encrypted backup unreadable.

## Memory bank maintenance

After any verified change, update `activeContext.md` and `progress.md`.
Personal runtime memory never belongs in these files.

## Update 2026-12-16 (browser-first agent)

- Branch `feat/browser-agent-board` (not pushed) carries the browser-first work:
  task queue and limits, event log with live stream, session runner, central chat
  agent with audited tools, profile paste-to-fill, task detail panel, smoke test,
  version tooling, security workflow, license, and documentation. `main` is at the
  PR #8 merge.
- The repository was made public on 2026-12-16; fork-PR workflows need owner
  approval, CI uses hosted runners (config in `.github/`, applied when this branch
  merges), and `main` requires the `checks` job.
- Workflow with a worker model: write a spec in `tasks/`, run the worker CLI
  headless, review the diff, run `pnpm check`, look at the UI in a browser
  ([10](../10-engineering.md)). Never leave a task running unattended: record the
  process id and stop only processes you started.
- The agent uses the owner's saved Chrome profile; it must never ask for a
  password again ([20](../20-browser-agent.md)). Do not run live tasks while
  developing; the owner runs them from the Agent board.
- The superseded OAuth/API integrations were removed on this branch
  (2026-12-16): the `integrations/` API module, its loopback callback route,
  the "Mail & Jobs" screen and its routes, and their tests. Storage tables and
  migrations are unchanged.
- Verified live once: a read-only search and one real application, through the
  runner. Everything else is synthetic.

## Update 2026-12-16 (late)

- Done with the owner's approval: PR #9 merged, version 0.2.0 tagged (v0.2.0) and
  released. Pending owner approval: retiring the self-hosted runner, history cleanup
  of an old local path, deleting stale remote branches.
- Voice: the chat mic button is built; local whisper.cpp and the Whisper small
  model live in `~/.alter-ego/voice/` (outside the repo, not committed). Source
  `~/.alter-ego/voice/env.sh` before starting the app to turn voice on. Next:
  Settings voice section, stop shortcut, confirmation card, spoken replies.
- Embeddings: built ([24](../24-embeddings-plan.md), "As built"). The owner approved
  the model download and multilingual use; the model is downloaded from Settings
  ("Search by meaning") and indexing runs in the background.
- Keep this memory bank current after every change ([23](../23-claude-cline-workflow.md)
  and the owner's standing instruction).

## Update 2026-12-17 (new direction)

- Owner decisions are in [13](../13-decisions.md). The short version: a digital clone, not a
  bot; skills are installed files; full autonomy within owner limits; own file format with
  a vault for secrets only, rules (later gatekeepers) for photos and videos; email and LinkedIn job applications are the main prototype, Linux comes after.
- Design: [26](../26-file-system.md), [27](../27-expert-platform.md), and the contract
  [28](../28-expert-specification.md). Planned experts: [09](../09-domains.md). Roadmap:
  [12](../12-roadmap-validation.md). Nothing in them is built.
- Do not add another hardcoded task kind. Do not design approval for every message.
- Start with phase 1. The gaps it closes are in [20](../20-browser-agent.md).
- Earlier parts of this file that describe the private remote, the missing embedder, or "next
  actions" are history.
