# Task 02: HTTP endpoints for events and chat

Depends on task 01 (merged or already on the branch). Read `_rules.md` first.

## Goal

Let the web app read the event log live and send chat messages.

## Do

In `apps/api/src/agent/agent.controller.ts` add, all owner session protected like
the existing routes (use `ownerContextFor`):

- `GET /agent/events?afterId=&taskId=&limit=` returns `AgentEvent[]`. Validate
  query values: `afterId` and `limit` non-negative integers, `taskId` a string.
  Bad values give the standard validation error (`validation(...)` from
  `../errors`).
- `GET /agent/events/stream` Server-Sent Events. Headers
  `Content-Type: text/event-stream`, `Cache-Control: no-cache`,
  `Connection: keep-alive`. Behaviour:
  1. Read `Last-Event-ID` header (or `afterId` query) as the starting id.
  2. Send all events after it immediately as `id: <id>\nevent: agent\ndata: <json>\n\n`.
  3. Then poll `listEvents` every 500 ms and send new ones. Send a comment line
     `: ping\n\n` every 15 s. Stop and clear timers when the client disconnects
     (`req.on('close')`). Never leave a timer running after close.
     Keep the polling logic in a small injectable class
     (`apps/api/src/agent/event-stream.ts`) that takes `{ list, send, schedule }`
     so it can be unit tested with fake timers, without HTTP.
- `POST /agent/chat` body `{ message }`, validated with `agentChatInputSchema`.
  Calls `AgentService.chat`. Returns the created `AgentEvent`.
  Check the CSRF behaviour for `POST` by reading how other POST routes are
  protected and do not weaken it. `EventSource` sends cookies but no custom
  headers, which is fine for GET.

Update `apps/web/src/api/agent.ts` with `fetchAgentEvents(afterId?)` and
`sendAgentChat(message)`. Do NOT build the UI here.

## Tests

- Unit test for `event-stream.ts` (fake clock: initial flush, polling, ping,
  stop on close, no timers left).
- Controller-level tests following the existing API test style (find how other
  controllers are tested in `apps/api/test/`): 401 without a session, validation
  errors, chat creates an event, list honours `afterId`.

## Done when

`pnpm check` passes.
