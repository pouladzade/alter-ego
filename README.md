# alter-ego

A personal digital representative with shared identity, evidence-backed memory,
specialized agents, and controlled authority to act on its owner's behalf.

Start with the [project documentation](docs/README.md). It describes the
TypeScript application, personal knowledge graph, document vault, workflows,
web interface, and implementation gates.

**Status:** Stage 0 — Foundations and the Stage 1 memory core are implemented
(2026-12-13). The pnpm TypeScript workspace builds and the application runs as a
loopback NestJS API serving a React/Vite dashboard. Stage 1 adds the typed
temporal memory graph (one owner identity, entities, claims with
provenance/review/supersession, evidence, relationships), the private document
vault (content-hash versioning, path-traversal protection, restrictive
permissions, streaming upload limits), plain text + PDF extraction, FTS5 keyword
search with citations, a truthful vector-adapter boundary (no local embedder
adopted yet), and owner-UI endpoints + React pages for memory and documents.
Stages 2 (authority) and 3 (conversations + first domain) are implemented on
`feat/v1-conversations-domains`; Stage 5 adds the installer, one-command launch,
and consistent backup/restore with retention (see
[docs/16-operations.md](docs/16-operations.md)). Provider/browser integration
remain staged through [docs/12-roadmap-validation.md](docs/12-roadmap-validation.md).
The legacy Python prototype — its tools, tests, task instructions, personal
records, and databases — has been removed, and local Git history was reset to a
clean, reviewed snapshot.

## Develop

- Requires Node.js 22 LTS and pnpm (pinned via `packageManager`).
- `pnpm install` — install dependencies.
- `pnpm dev` — build the web UI and start the API (serves the UI and API from
  one process on `http://127.0.0.1:3000`).
- `pnpm check` — lint, typecheck, test, build, format check, and docs checks.

## Install and run (Linux-first, no developer Node setup)

- `./tools/install.sh` — bundle a pinned Node.js LTS runtime locally and build
  the app (including native sqlite extensions).
- `./tools/launch.sh` — one-command start with supervision.

## Backup, restore, and operations

- `pnpm ops backup --output <dir> [--passphrase <pw>]` — consistent backup.
- `pnpm ops restore --backup <dir> [--passphrase <pw>]` — verified restore.
- `pnpm ops retention` and `pnpm ops doctor` — retention and diagnostics.

For development, read [AGENTS.md](AGENTS.md) and the
[engineering standards](docs/10-engineering.md).
