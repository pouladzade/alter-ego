# Development instructions

Start with [the supervisor handoff](docs/memory-bank/session-handoff.md) and
[the project memory bank](docs/memory-bank/README.md). Check running workers
before starting overlapping work. Update active context and progress after
each verified stage; personal runtime memory never belongs in these files.

1. Read [docs/README.md](docs/README.md), the relevant design documents, and
   [docs/10-engineering.md](docs/10-engineering.md) before changing code.
2. Read [docs/13-decisions.md](docs/13-decisions.md) for settled decisions and
   unresolved gates. Do not present proposals as working features.
3. Keep changes on a focused branch. Do not merge, publish, push, deploy, tag, or
   rewrite shared history without the owner's authorization.
4. The legacy prototype and its personal data were removed from the workspace.
   Use synthetic fixtures in code, tests, and documentation; do not reintroduce
   private data or run the legacy prototype.
5. Historical settings are not permission to act in real accounts. Do not launch
   the legacy runner or perform live submissions while developing.
6. Preserve applicable engineering practices without importing another project's
   names, infrastructure assumptions, or business rules.
7. Update relevant documentation with each behavior or architecture change.
   Keep root instruction files short; detailed requirements belong in `docs/`.

No additional agents or parallel agent work are required by these instructions.
