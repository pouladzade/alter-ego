# New-agent orientation — alter-ego (2026-12-13)

This file is the complete starting point for a supervisor or agent that has
**zero prior knowledge** of this project's progress. It replaces the earlier
worker-log-oriented handoff; everything needed to orient is here or linked.
Facts were verified against the repository on 2026-12-13.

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
2. `../README.md` (index of the 16 canonical docs) and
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

## Repository and git state (verified 2026-12-13)

Working directory: `/home/mcmurphy/projects/alter-ego`. Working tree is clean
on branch **`feat/v1-operations`**. Remote `origin` =
`git@github.com:pouladzade/alter-ego.git` (owner-authorized NEW PRIVATE repo).

| Branch                            | Head commit (subject)                                                          | Notes                                 |
| --------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------- |
| `main`                            | `e3e73dc` docs: bootstrap reviewed project specification                       | Baseline; NO app code merged here yet |
| `docs/bootstrap`                  | `e3e73dc` (same)                                                               | Documentation only                    |
| `chore/v1-foundations`            | `ee4de75` chore: establish v1 application foundations                          | Stage 0; pushed to origin             |
| `feat/v1-memory-core`             | `42485d5` feat: implement stage 1 memory core                                  | Stage 1; pushed                       |
| `feat/v1-authority`               | `a506641` feat: implement stage 2 authority and local owner authentication     | Stage 2; pushed                       |
| `feat/v1-conversations-domains`   | `4668123` test: use same-origin setup in domain flow                           | Stage 3; pushed                       |
| `fix/auth-first-launch-bootstrap` | `ffc00b8` fix: harden first-launch auth against cross-site takeover            | Local-only fix branch                 |
| **`feat/v1-operations`**          | **`024aa38`** feat: implement installer, launch, backup/restore, and retention | **Stage 5; LOCAL ONLY, not pushed**   |

`feat/v1-operations` was branched from `feat/v1-conversations-domains`, so it
contains ALL staged work (Stages 0–3 plus Stage 5). It is 11 commits ahead of
`main`. Nothing is merged to `main`; Stages 2, 3, and 5 are awaiting supervisor
review.

## Stage-by-stage status (what exists in the code right now)

| Stage                      | State           | What is actually built and tested                                                                                                                                                                                                                                                                                                                                                                                 |
| -------------------------- | --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0 — Foundations            | Done (verified) | Workspace, strict TS, lint/CI, migration harness, NestJS/React shell, health endpoint. Commit `ee4de75`.                                                                                                                                                                                                                                                                                                          |
| 1 — Memory core            | Implemented     | Migrations `001`/`002`: owner identity, entities, claims (provenance/review/supersession), evidence, relationships, vault (content-hash blob store, 0700 perms, traversal protection), documents/pages/passages, FTS5, ingestion jobs, plain-text+PDF extraction, truthful unavailable vector adapter, owner-UI Memory/Documents views.                                                                           |
| 2 — Authority              | Implemented     | Migration `003`: owner credential (scrypt) + hashed sessions + session-bound CSRF, loopback origin/Host binding, one-time bootstrap secret (`bootstrap-secret`, 0600, single-use), grants/approvals (SHA-256 snapshots)/audit/actions (idempotency + lease fencing), deny-by-default worker evaluation for read/process/disclose/act, approval queue. React: setup/sign-in/sign-out, Grants, Approvals, Activity. |
| 3 — Conversations + domain | Implemented     | Migration `004`: goals, typed cases + append-only events, conversations/messages/questions, versioned drafts + stale flags, workflow steps/checkpoints, approval expiry/revocation, unknown-outcome reconciliation. React: Chat, Cases. Provider reply is a truthful "unavailable" message — no fabricated agent replies.                                                                                         |
| 4 — Provider/browser       | **Blocked**     | Nothing implemented. Gate: provider adapter feasibility (see below).                                                                                                                                                                                                                                                                                                                                              |
| 5 — Installer/operations   | Implemented     | See next section.                                                                                                                                                                                                                                                                                                                                                                                                 |

Test evidence (all green, `pnpm check` on `feat/v1-operations`): 86 tests total
— storage 35, api 45, shared 2, web 4. Storage tests cover the backup/restore
exercise, retention, FTS, vectors, authority, conversations.

## The latest work: Stage 5 (commit `024aa38`)

- **Backup/restore** — `packages/storage/src/operations/backup.ts`:
  consistent DB+vault backup using active version pinning (`backup_pin` table,
  migration `005-operations`), SQLite backup API snapshot, `manifest.json`
  with plaintext SHA-256 + sizes per file, optional passphrase encryption
  (AES-256-GCM, scrypt KDF, salt in manifest). Restore verifies every hash,
  then rejects a database/vault pair whose references are missing from the
  backup. Synthetic restore exercise passes
  (`packages/storage/test/backup-restore.test.ts`: round-trip, encrypted
  round-trip + wrong-passphrase rejection, tamper detection, mismatched pair).
- **Retention** — `packages/storage/src/operations/retention.ts`: physically
  reclaims blobs referenced only by tombstoned files after a grace period
  (default 24h), never while a backup pin is active, never for hashes still
  referenced by live files; appends `retention_event` audit rows. Tombstoning
  (`VaultRepository.tombstoneFile`) now invalidates `passage_embedding` rows as
  well as removing FTS5 rows — deletion propagation to derived search indexes.
- **Installer/launcher** — `tools/install.sh` (bundles pinned Node 22 LTS into
  a local `.runtime/`, builds native sqlite extensions) and `tools/launch.sh`
  (one-command supervised start with backoff). NOT yet exercised on a clean
  target — see honest limits.
- **Operations CLI** — `packages/storage/src/cli.ts`, run via `pnpm ops
<backup|restore|verify|retention|doctor>` (builds storage first). Smoke-tested
  end-to-end.
- **Health** — `GET /api/health` now also reports `backup`/`retention`
  capability status (shared schema extended); provider/browser/embedding remain
  honestly unavailable.
- **Docs** — new `../16-operations.md` (implementation + honest limits);
  README, `11`, `13` (backup encryption decision), memory bank updated.

## Open gates and blockers

| Gate                                    | Status                                                                                                                                                                                           |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Provider adapter feasibility (Required) | **Blocked.** Prior Codex 0.163.0 spike timed out without proof; probe code was buggy (buffered readline + select, unreachable denial branch). Needs a fixed async probe before any Stage 4 work. |
| Embedder choice                         | **Open.** No local embedding model; vectors are persisted-compatible but search reports unavailable.                                                                                             |
| sqlite-vec portability                  | Verified linux-x64 only; other targets unmeasured.                                                                                                                                               |
| Browser feasibility per site / CAPTCHA  | Not started.                                                                                                                                                                                     |
| Backup/restore                          | **Done synthetically** (restore exercise passes); clean-target install/restore demo remains.                                                                                                     |
| Privacy review of context assembly      | Not started (release gate).                                                                                                                                                                      |

## Outstanding decisions for the supervisor

1. Provider integration route (which subscription, structured output, tool
   calls, cancellation, usage) — the single biggest unresolved item.
2. Backup encryption UX owner review (optional passphrase is implemented;
   owner acceptance pending). At-rest vault/DB encryption is still a proposal.
3. Measured validation numbers (latency, recall, package size, resources) —
   must be measured, never invented.
4. Later authenticated remote-access mode — future stage.

## What remains (next actions, in priority order)

1. **Review Stages 2, 3, and 5** (migrations, authorization boundaries,
   failures/recovery); then authorize merge/push decisions.
2. **Stage 5 clean-target validation**: run `tools/install.sh` +
   `tools/launch.sh` + `pnpm ops backup/restore` on a clean Linux target and
   from the self-hosted CI runner; record evidence. No claims before this.
3. **Fix and re-run the provider spike** in `/tmp` (async line reader, bounded
   timeouts, demonstrated tool restrictions) to unblock Stage 4.
4. **Embedder choice** measurement; then vector search adoption.
5. Publication: push `feat/v1-operations` to origin and open PRs using the
   repo template — only after explicit owner authorization.

## How to verify any claim

- `pnpm check` — lint, typecheck, test, build, format, docs (green as of this
  write: 86 tests).
- `pnpm --filter @alter-ego/storage test` — the backup/restore + retention
  evidence lives here.
- `pnpm ops doctor` — live diagnostics and honest capability status.
- `git log --oneline` per branch — commits are the durable evidence.
- Old worker JSONL logs (if still present under `/tmp/alter-ego-cline-*.jsonl`)
  are historical only; inspect `run_result` objects (`finishReason ===
'completed'`), never trust an `aborted` result.

## Honest limits (never claim these)

- No provider/browser helper exists; chat replies are local commands or an
  honest "provider unavailable" message.
- No vector search (no embedder), no OS sandbox (scoping only), no remote
  access mode, no multi-user UI.
- Installer not validated on a clean target; no global-installation claims.
- Encryption protects against casual disk access, not a process with the key
  loaded; a lost passphrase makes an encrypted backup unreadable.

## Memory bank maintenance

After any verified change, update `activeContext.md` and `progress.md` (done
for Stage 5). Personal runtime memory never belongs in these files.
