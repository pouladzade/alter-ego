# 25 — Backlog and work tracking

How work is tracked. It applies to the owner, the lead agent and any worker agent.
GitHub is the single place for it: **Issues** are the tickets, one **Project**
("alter-ego") is the board, **pull requests** are the work.

## Rules

1. **One backlog.** Every task, bug and idea is an issue. Not a chat message, a memory
   bank line or a loose `TODO`. A `TODO` in code must name its issue (`TODO(#12)`).
   The memory bank links to issues and does not keep its own task list.
2. **Search before you create.** Look for an existing issue first. Never open a duplicate.
3. **Public repository.** Issues, comments and PRs are public. No names, emails, account
   data, resumes, local paths or secrets. Synthetic examples only. The "no AI text"
   rule in [AGENTS.md](../AGENTS.md) covers issues and comments as well as commits.

## What a good issue has

- **Title:** the outcome, in plain words ("Split the large web bundle"), not the method.
- **Why:** one or two sentences on the problem or value.
- **Done when:** a check anyone can run or see. An issue without it is not ready.
- **Out of scope:** what this issue will not do, if it could be misread.
- **Links:** the relevant docs, files or related issues.
- **Size:** it fits one pull request, about a day or two. If bigger, make a parent issue
  and split it into sub-issues.

## Labels

- **Area:** `agent`, `voice`, `search`, `web`, `ops`, `security`, `architecture`,
  `documentation`.
- **Type:** `bug`, `enhancement`, `tech-debt`.
- **Gate:** `needs-owner` means the owner must decide or act (merge, tag, publish, deploy,
  settings, history rewrite, anything in a real account). Agents may prepare the work and
  must not do the gated step.

## Board

Columns: **Backlog**, **Ready**, **In progress**, **In review**, **Done**.

- **Ready** means: has a "Done when", no blocker, small enough for one pull request.
- Keep work in progress low: at most two items In progress per person or agent.
- Done is set by the merged pull request, not by hand.

## Sprints

One-week iterations. Plan at the start: pick Ready items for the week. Review at the end:
unfinished items are carried over or dropped on purpose, and a note says which. Adding
work mid-week means removing something of similar size.

## Doing the work

1. Take an issue from Ready, assign it, and move it to In progress. Comment if you take it
   as an agent, so two agents never work on the same item.
2. Branch from `main`. Follow [10-engineering.md](10-engineering.md) and include the issue
   number in the branch name, for example `fix/19-read-aloud`.
3. One issue per pull request. Put `Closes #19` in the description. Merging closes it and
   moves the card.
4. **Done means:** the "Done when" is met, `pnpm check` passes, docs and the changelog are
   updated, and the memory bank is current.
5. Found something else on the way? Open a new issue. Do not widen the current one.

## Roles

- **Owner:** sets priority and decides every `needs-owner` item.
- **Lead agent:** keeps the backlog clean, writes the "Done when", splits big items, and
  reviews every diff. Workers get work only from a spec tied to an issue
  ([23](23-claude-cline-workflow.md)).
- **Worker agents:** take only Ready items that the lead assigned. Never close an issue
  without a merged pull request that shows the result.

## Hygiene

Triage the backlog once a week: confirm priorities, close stale items with a reason, and
merge duplicates. Use a milestone per released version. Release notes come from merged
pull requests and the [changelog](../CHANGELOG.md).
