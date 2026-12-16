# Working with Claude and Cline

How this project splits work between two agents. The lead (Claude) decides the
design, writes a spec, reviews and verifies. The worker (Cline) does the heavy
implementation. The owner approves anything outward-facing.

## Roles

| Who    | Does                                                                                       | Never does                                     |
| ------ | ------------------------------------------------------------------------------------------ | ---------------------------------------------- |
| Lead   | Designs, writes `tasks/NN-name.md`, launches the worker, reviews the diff, runs the checks | Large multi-file implementation                |
| Worker | Implements one spec, runs `pnpm check`, makes one local commit                             | Push, merge, tag, publish, open other branches |
| Owner  | Approves push, merge, tag and release; provides the worker's credentials and design input  | -                                              |

Small edits (a few lines, config, docs, commits) are done by the lead directly. A
task goes to the worker when it touches more than a few files.

## The loop

1. **Spec.** Write `tasks/NN-name.md`: why, scope, what not to do, and a "done when"
   that names the checks and the exact commit message. Shared rules live in
   [tasks/_rules.md](../tasks/_rules.md). Point at the source of truth (for UI work,
   `design/cortex/`).
2. **Worktree.** Give each worker its own checkout and branch so parallel workers
   cannot overwrite each other:

   ```sh
   git worktree add .worktrees/<name> -b <branch> HEAD
   (cd .worktrees/<name> && pnpm install --frozen-lockfile --prefer-offline)
   ```

   `.worktrees/` is ignored by git. Run at most about three workers at once, on
   tasks that touch different files. Tasks that edit the same files run one after
   the other.

3. **Launch** (headless, in the background):

   ```sh
   cd .worktrees/<name>
   cline -P <provider> -m <model> --json -c "$PWD" -t 3000 \
     "Implement tasks/NN-name.md now. You are in a git worktree on branch <branch>;
      commit there, never push. Read tasks/_rules.md, CLAUDE.md, AGENTS.md and
      docs/README.md first. Do not stop at a plan: write the code, run pnpm check
      and pnpm smoke until they pass, make the single commit named in the task,
      then give your final note." > worker.log 2>&1
   ```

   Run it with the shell tool's background option, not with `&` inside the command
   (the wrapper then reports completion immediately while the worker keeps running).

4. **Review.** Never accept the worker's own report. Read the diff and then verify:
   - `git show --stat HEAD`, and that only the files the spec allows changed.
   - The commit message is plain and contains no AI or tool names or trailers.
   - Search the new code for `any`, `!` assertions, `eslint-disable`, shell strings,
     logging of sensitive data, new dependencies.
   - Run `pnpm check` and `pnpm smoke` yourself in the worktree.
   - For UI work, build the app, run it on a temporary data directory, and look at it
     (screenshots at 1440 and 360 px, light, dark, high contrast) against the
     prototype. A worker without a browser cannot verify visuals.
5. **Merge.** Cherry-pick the worker's commit onto the working branch, rerun
   `pnpm check` and `pnpm smoke`, push (with the owner's approval), then remove the
   worktree and the worker branch.

## Providers and models

Cline reads one settings directory for all providers, so a working config for one
provider says nothing about another. Choose the provider the owner's subscription
covers and always pass `-m`:

| Setting                                       | Behavior                                                                |
| --------------------------------------------- | ----------------------------------------------------------------------- |
| `-P cline-pass -m cline-pass/deepseek-v4-pro` | The subscription provider used for this project.                        |
| `-P cline` (usage billing)                    | Uses prepaid credits; fails with "Insufficient balance" when empty.     |
| `-P deepseek`                                 | Needs its own funded API key.                                           |
| No provider, no `-m`                          | Falls back to a free model that hits a daily limit and stops at a plan. |

Check a provider before a long run with a one-word prompt:
`cline -P <provider> -m <model> --json -t 40 "Reply with the single word ok. Do not use tools."`
and look for `"finishReason":"completed"`. Providers that need a browser sign-in
(OAuth) are authorized by the owner in an interactive terminal (`cline`, then
select the provider); the lead cannot do that.

The worker's log is JSON lines. The last line has the final text and the cost
(`run_result`); `"type":"error"` lines carry the reason a run died.

## Pitfalls seen in practice

- **Plan only.** A weak or free model reads the docs, says "now implementing", and
  ends. Always tell the worker not to stop at a plan, and check that the worktree
  actually changed.
- **Balance errors look like success at first.** A run that fails on its first
  request still exits quickly. Confirm the log has real progress before reporting
  that a worker is running.
- **Subscription window.** A subscription provider has a rolling limit (for example
  five hours). A run that hits it stops mid-task and leaves uncommitted edits in the
  worktree; the error says when it resets. Rerun later with "continue from the
  uncommitted work", or switch the provider. Budget big tasks across the window.
- **No follow-up conversation.** Resuming a headless session does not work. A
  correction is a new run with the spec plus review notes.
- **No browser.** The worker cannot see the UI. It may also lose its shell
  mid-task; then it edits files but cannot run checks or commit. The lead formats,
  runs the checks, and commits.
- **Wrong branch.** Say which worktree and branch to use in the prompt, or the
  worker commits wherever it was started.
- **Shared test infrastructure.** `pnpm check` builds `@alter-ego/shared` before
  the web tests need it; run `pnpm --filter @alter-ego/shared build` first in a
  fresh worktree.

## Safety rules for workers

- Never touch live accounts and never run the browser agent
  ([20](20-browser-agent.md)); specs are plain code and tests.
- Never push, merge, tag, publish or deploy. Local commits only.
- No AI-related text in commits, code, docs or branch names.
- No secrets, personal data or local paths in the repository; fixtures are synthetic.
