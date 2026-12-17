# Rules for worker tasks

You are implementing one task spec. The lead reviews every diff.

1. Read `CLAUDE.md`, `AGENTS.md` and `docs/README.md` first. Follow them.
2. Do only what the spec says. Do not touch files outside the listed ones
   without writing why in your final note.
3. **Never add any AI-related text** to commit messages, code comments, docs,
   branch names or PR text. No `Co-Authored-By`, no "Generated with", no model
   names. Commit messages are plain: `feat(scope): what changed`.
4. Do not push, merge, tag, publish or deploy. Commit locally on the branch you
   were given. Do not create other branches.
5. TypeScript strict. No `any`, no non-null assertions (`!`), no
   `eslint-disable`. Validate external input with the zod schemas in
   `packages/shared`.
6. Migrations are forward-only. Never edit migrations that exist already. Add a new one
   and register it in `packages/storage/src/migrations/index.ts`.
7. Update the hard-coded migration expectations in
   `packages/storage/test/memory-core.test.ts` when you add a migration (title
   range, count, version list, name list).
8. Write tests for new logic. Use `openDatabase(':memory:')` plus
   `runMigrations(db, allMigrations)` as in `apps/api/test/agent.service.test.ts`.
9. Before you say you are done, run `pnpm check` from the repo root. It must
   pass (lint, typecheck, test, build, format:check, docs:check). Paste the
   final summary lines in your note. If it fails and you cannot fix it, say so
   plainly. Do not claim success.
10. Never touch live accounts (LinkedIn, Gmail) and never run the browser
    agent. These tasks are plain code and tests.
11. Final note format: files changed, what you did, `pnpm check` result,
    anything you were unsure about.
12. Agent pacing (for context only, the lead implements it): 5-15 s between page
    loads, about 1 minute after each submission, 10-15 minute break after every
    10, stop for the day on any warning.

## Shared contract: agent events

Every step the browser agent takes, and every owner chat message, is one
row in `agent_event`. Tasks 01-03 all use this shape (defined in task 01, in
`packages/shared/src/agent.ts`):

```ts
agentEventTypeSchema = z.enum([
  'owner', // chat message typed by the owner
  'assistant', // text the agent wrote
  'tool', // agent called a tool: text = tool name, data = input
  'tool_result', // tool output: text = short summary, data = details
  'status', // lifecycle: started, paused, stopped, task claimed/finished
  'error', // anything that went wrong: text = readable message
]);
agentEventSchema = z.object({
  id: z.number().int(), // autoincrement, defines order
  taskId: z.string().nullable(),
  at: z.string(), // ISO timestamp
  type: agentEventTypeSchema,
  text: z.string(),
  data: z.record(z.unknown()).nullable(),
});
```
