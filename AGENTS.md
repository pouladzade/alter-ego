# Development instructions

Start with [the supervisor handoff](docs/memory-bank/session-handoff.md) and
[the project memory bank](docs/memory-bank/README.md). Check running workers
before starting overlapping work. Update active context and progress after
each verified stage; personal runtime memory never belongs in these files.

1. Read [docs/README.md](docs/README.md), the relevant design documents, and
   [docs/10-engineering.md](docs/10-engineering.md) before changing code.
2. Read [docs/13-decisions.md](docs/13-decisions.md) for settled decisions and
   unresolved gates. Do not present proposals as working features.
3. Keep changes on a focused branch. Committing and creating branches is fine.
   Do not merge, publish, push, deploy, tag, or rewrite shared history without
   the owner's authorization. The repository is public: nothing personal (names,
   emails, resumes, employers, work-permit details, account data) belongs in code,
   tests, docs, commit messages, or branch names.
4. The legacy prototype and its personal data were removed from the workspace.
   Use synthetic fixtures in code, tests, and documentation; do not reintroduce
   private data or run the legacy prototype.
5. Historical settings are not permission to act in real accounts. Development
   and tests use synthetic data only and never drive LinkedIn or Gmail. The owner
   runs live tasks from the app's own pages; the browser agent works only inside the
   owner's signed-in Chrome profile and the configured limits
   ([20](docs/20-browser-agent.md)).
6. Preserve applicable engineering practices without importing another project's
   names, infrastructure assumptions, or business rules.
7. Update relevant documentation with each behavior or architecture change.
   Keep root instruction files short; detailed requirements belong in `docs/`.

8. Work is tracked on the private Project board. Every task is an item with a "Done when"
   and becomes a GitHub issue when work on it starts; one issue per pull request, closed with `Closes #N`; search before you
   create; `needs-owner` items are prepared, never executed
   ([docs/25-backlog-practice.md](docs/25-backlog-practice.md)).

No AI-related text anywhere in git: no `Co-Authored-By`, no "generated with"
line, no model or tool names in commit messages, branches, tags, or PRs.

Never name an AI provider or model (Anthropic, Claude, OpenAI, ChatGPT, GPT,
Gemini, DeepSeek, Mistral, Llama, Copilot and the like) in anything the clone
says, in its prompts and character, in the app's screens and texts, in commits
or in PRs. The clone is the owner's digital clone; it never names the technology
it runs on. Only code that must call a provider's package, and the operator
docs for installing it, may name it. The clone's replies pass a filter
(`apps/api/src/agent/provider-filter.ts`) that removes any sentence naming one.

Workers: larger pieces can be delegated through specs in [tasks/](tasks/_rules.md).
The lead writes the spec, a worker implements it, and the lead reviews the diff
and runs `pnpm check` before anything is accepted. Never trust a worker's claim
that checks pass.
