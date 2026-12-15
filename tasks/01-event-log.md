# Task 01: agent event log (storage + shared schema + service)

Branch: stay on `feat/browser-agent-board`. Read `_rules.md` first.

## Goal

Persist agent events so the board can show a timeline and errors, and so the
runner (written by the lead later) can record what it does.

## Do

1. `packages/shared/src/agent.ts`: add `agentEventTypeSchema`,
   `agentEventSchema` and types `AgentEventType`, `AgentEvent` exactly as in
   `_rules.md`. Also add `agentChatInputSchema = z.object({ message: z.string().trim().min(1).max(4000) })`.
   They are already exported through `packages/shared/src/index.ts` if that file
   does `export * from './agent'`; check.
2. `packages/storage/src/migrations/011-agent-events.ts`, register it in
   `migrations/index.ts`:
   ```sql
   CREATE TABLE agent_event (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     task_id TEXT,
     at TEXT NOT NULL,
     type TEXT NOT NULL CHECK (type IN ('owner','assistant','tool','tool_result','status','error')),
     text TEXT NOT NULL,
     data TEXT
   );
   CREATE INDEX idx_agent_event_task ON agent_event (task_id, id);
   ```
   Name: `agent-events`, version 11. Update `memory-core.test.ts` expectations.
3. `packages/storage/src/repositories/agent-event.repository.ts`
   (export from `packages/storage/src/index.ts`, add to
   `apps/api/src/storage/storage.module.ts` providers and exports like
   `AgentTaskRepository`):
   - `append(input: { taskId: string | null; type; text; data?: Record<string, unknown> | null; at: string }): AgentEvent`
   - `list(options: { afterId?: number; taskId?: string; limit?: number }): AgentEvent[]`
     ordered by id ascending, `limit` default 200, max 1000. `afterId` returns
     events with `id > afterId`.
   - `latestId(): number` (0 when empty).
   - `pruneOlderThan(iso: string): number` deletes rows with `at < iso`, returns
     the count.
     `text` is capped at 2000 characters on append (truncate and add `…`). `data`
     JSON is capped at 16 KB serialized: if larger, store `{"truncated":true}`.
4. `apps/api/src/agent/agent.service.ts`: add
   - `recordEvent(type, text, options?: { taskId?: string | null; data?: ... }): AgentEvent`
     (internal, no owner check; the runner calls it). Uses the injected clock.
   - `listEvents(ctx, { afterId, taskId, limit })` owner-only (use the same
     `requireOwner` pattern as `list`).
   - `chat(ctx, message): AgentEvent` owner-only. Appends an `owner` event and
     returns it. Also writes an audit entry like the other owner methods.
5. Tests: `packages/storage/test/agent-event.repository.test.ts` and extra cases
   in `apps/api/test/agent.service.test.ts`: append/list order, `afterId`,
   `taskId` filter, truncation of long text and big data, prune, owner-only
   rejection for `listEvents` and `chat`.

## Not in this task

No HTTP endpoints (task 02), no UI (task 03), no runner.

## Done when

`pnpm check` passes and the new tests cover everything above.
