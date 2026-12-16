# Task 08: operations and memory-bank documentation

Docs only. Do not change code. Commit on the branch you were given.

1. `docs/16-operations.md`: add a "Browser agent" section. Cover the environment
   variables (see the table in `README.md` and `docs/20-browser-agent.md`), the
   saved Chrome profile and debugging port, how to start and stop the runner,
   what happens on restart (orphaned running tasks are failed), where events and
   audit rows are stored, how to run `pnpm smoke`, and how to back up the data
   directory. Read the code in `apps/api/src/agent/` to confirm every claim.
2. `docs/memory-bank/progress.md` and `activeContext.md`: bring them up to date
   with the current state: browser agent runner, central chat agent with audited
   tools, profile import, task detail panel, public repository with hosted CI,
   security workflow, smoke test and version tooling, and the Cortex design
   system saved in `design/cortex/` (implementation pending, tasks 06 and 07).
   Keep the existing structure and table formats.
3. Do not include personal data, real names, employers or account details.
   Use neutral examples only.

Done when `pnpm docs:check` and `pnpm format:check` pass. One commit:
`docs: describe browser agent operations and refresh the memory bank`.
