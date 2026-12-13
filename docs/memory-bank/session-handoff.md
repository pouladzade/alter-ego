# Supervisor handoff — 2026-12-13

Read this first after changing the supervising model. This is an engineering
checkpoint, not personal runtime memory. Status may advance while Cline runs;
inspect actual files, processes and logs before starting another worker.

## Owner instructions and authorization

- Continue using Cline to finish V1. Supervisor owns architecture, review and
  corrections; Cline does the implementation. Keep supervision cost low.
- Latest request is to change the expensive supervising model without losing
  continuity. The assistant cannot select its own model; owner changes it in
  the client. Preserve the ongoing V1 objective across the switch.
- All legacy local prototype code, personal materials, databases and local Git
  history were authorized for deletion. That cleanup and local bootstrap are
  complete. Do not recover old prototypes or import their private data.
- Owner selected a NEW PRIVATE GitHub repository: `pouladzade/alter-ego`.
  Creation and V1 PR are authorized. It has NOT been created by this session.
  Do not overwrite or delete the older remote repository.
- Development uses synthetic fixtures. No live job applications, emails,
  contracts or account actions are authorized as part of testing.

## Settled design

TypeScript, supported Node LTS, NestJS, React/Vite, pnpm modular monolith.
One owner, local web UI, polished installer/one launch command; managed helper
processes are acceptable. Existing AI subscriptions are required; never silently
substitute separately billed API use. SQLite is authoritative; private vault
outside source control; FTS and embedded semantic vectors are derived indexes.
Typed temporal personal knowledge graph uses relational records. One identity,
scoped worker views, provenance and corrections, controlled memory updates.
Read, model processing, recipient disclosure and action authority are separate.
Exact-payload approvals, durable workflows, unknown-outcome reconciliation.
See [canonical specification](../README.md) and [decisions](../13-decisions.md).

V1 work covers local chat, identity/memory, document ingestion and retrieval,
jobs/email cases and drafts, approvals/activity, subscription-backed execution,
and launch/operations. Housing, tax and other life areas are later extensions.
Do not call a scaffold or simulated provider a finished V1.

## Current repository

Path: `/home/mcmurphy/projects/alter-ego`.
Fresh reviewed documentation commit: `e3e73dc`; foundations commit `ee4de75`.
Branches: `main` baseline, `docs/bootstrap`, `chore/v1-foundations` (foundations),
and `feat/v1-memory-core` (Stage 1 memory core, uncommitted at this checkpoint).
No remote is configured/pushed by this session. Preserve `.vscode/` settings.
Stage 1 memory core (on `feat/v1-memory-core`): migrations `002-memory-core`,
typed repositories, content-addressed vault, text/PDF extraction (`unpdf`),
FTS5 search with citations, truthful vector-adapter boundary, owner-UI
endpoints + React Memory/Documents views. `pnpm check` green; 31 tests pass.
Backup/restore remains the outstanding Stage 1 item.
The 15 numbered design docs exist; architecture review corrections were applied.
Initial doc pass checked 146 relative links and rendered 8 Mermaid diagrams;
these are historical checks, not proof of subsequent changes or app correctness.

## Cline workers and how to resume supervision

Official CLI works through `npm exec --yes --package=cline@3.0.76 -- cline`.
Existing configured provider/model: DeepSeek / deepseek-v4-pro. Do not switch
models or scrape credentials. Worker calls use `--thinking low` for cost control.
Pass task text as a subprocess argument; piping through npm exec lost stdin.
CLI positional prompts auto-approve by default: scope each task precisely.
Never print full JSONL logs (large and include internal model transcripts).
Inspect `run_result` and completed tool/status metadata instead.

| Worker                | State at checkpoint                                                                 | Tool session | Files                                                                                                                     |
| --------------------- | ----------------------------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------- |
| Cleanup/specification | Completed and reviewed                                                              | 98935 exited | `/tmp/alter-ego-cline-task-01.jsonl`                                                                                      |
| Foundations           | RUNNING; root configs/shared package being written, no completed app checks yet     | 44665        | `/tmp/alter-ego-cline-task-02.jsonl`, corresponding `.stderr`; [task brief](tasks/02-foundations.md)                      |
| Provider spike        | ABORTED at 600-second limit; no final report and no validated chat/isolation result | 31284 exited | `/tmp/alter-ego-cline-provider.jsonl`, `.stderr`, `/tmp/alter-ego-provider-spike/`; [task brief](tasks/provider-spike.md) |
| Memory bank           | COMPLETED; seven continuity documents created, relative links checked               | 90450        | `/tmp/alter-ego-cline-memory-bank.jsonl`, `.stderr`; [task brief](tasks/memory-bank.md)                                   |

These tool session ids are useful in the same environment but are not Cline
conversation ids. Logs and files are the durable evidence if session polling
is unavailable. Do not launch an overlapping repository worker until the
foundations worker has finished. The memory-bank worker has completed. Root instructions and docs index now link this bank.

To inspect completion, parse JSONL and read only objects whose `type` is
`run_result` (`finishReason`, `text`). An `aborted` result is not success.
To monitor tools, select event `type=content_end`, `contentType=tool` and print
only `toolName`, timing and success metadata. Use Git status and files as evidence.
The active worker processes can continue while the owner switches model; if
terminated by the client, inspect partial changes and resume the task explicitly.

## Provider investigation: important unresolved issue

Installed Codex 0.163.0 reports logged in using ChatGPT. Official references:
https://developers.openai.com/codex/app-server and
https://developers.openai.com/codex/auth . App-server is the proposed supported
product integration. No separate paid API fallback is acceptable.
The spike achieved initialization but stalled on later reads; it did NOT prove
safe subscription-backed execution. Its temporary Python scripts mix `select`
with buffered `TextIO.readline`, a possible cause of missed buffered messages.
One event loop also handles any method before its server-request branch, making
that denial branch unreachable. Review/fix probe before trusting its results;
prefer a proper asynchronous line reader (Node readline) and bounded timeouts.
Do not treat read-only sandbox or a temporary working directory as prevention of
arbitrary reads. Need demonstrated tool restrictions and scoped context before
personal data reaches a provider. No credentials were copied into the repo.
No spike app-server/probe process remained in the spike working directory when
checked after timeout. Recheck if restarting it.

## Next actions for the new supervisor

1. Collect foundations/memory-bank results; inspect diffs and actual checks.
   Foundations task must fix review findings, test SQLite FTS/vector compatibility,
   produce a running NestJS/React shell, tooling/CI and a focused local commit.
2. Link this memory bank from root instructions and canonical docs index if not
   already linked. Update activeContext/progress after each verified stage.
3. Resume/fix provider spike independently in `/tmp`; report proof and limits.
4. Delegate next Cline-sized implementation stages: persistent memory/vault and
   retrieval; authority and workflows; functional UI/cases/drafts/chat; approved
   external-action adapters tested only on fixtures; installation/backup.
   Review migrations, real authorization boundaries, failures and recovery.
5. Keep lint/typecheck/test/build/docs checks meaningful and executed. Verify
   the app in a browser. Do not claim unrun checks, semantic quality from fake
   embeddings, or live integrations from mocks alone.
6. Have Cline create authorized private GitHub repo, push clean baseline and
   feature branch, open PR using its template, then review. No old remote rewrite.
7. Deliver V1 with exact run instructions, test evidence and honest limitations.
   Keep working until implemented; the model switch is not cancellation of V1.
