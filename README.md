# alter-ego

A personal digital representative with shared identity, evidence-backed memory,
specialized agents, and controlled authority to act on its owner's behalf.

Start with the [project documentation](docs/README.md). It describes the
TypeScript application, personal knowledge graph, document vault, workflows,
web interface, and implementation gates.

**Status:** Stage 0 — Foundations is implemented (2026-12-13). The pnpm
TypeScript workspace builds and the application shell runs: a loopback NestJS
API with a health endpoint that serves the built React/Vite dashboard. Memory,
authority, workflows, and provider/browser integration remain staged through
[docs/12-roadmap-validation.md](docs/12-roadmap-validation.md). The legacy
Python prototype — its tools, tests, task instructions, personal records, and
databases — has been removed, and local Git history was reset to a clean,
reviewed snapshot.

## Develop

- Requires Node.js 22 LTS and pnpm (pinned via `packageManager`).
- `pnpm install` — install dependencies.
- `pnpm dev` — build the web UI and start the API (serves the UI and API from
  one process on `http://127.0.0.1:3000`).
- `pnpm check` — lint, typecheck, test, build, format check, and docs checks.

For development, read [AGENTS.md](AGENTS.md) and the
[engineering standards](docs/10-engineering.md).
