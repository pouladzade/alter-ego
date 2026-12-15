# Browser-first agent

Settled by the owner on 2026-12-15 ([13](13-decisions.md)). Gmail and LinkedIn
are operated through the owner's logged-in browser instead of OAuth or APIs.
The application is the **control plane**; a browser agent does the clicking.

## How it fits together

- The owner logs into Gmail and LinkedIn once in a normal browser. The agent
  drives that session with the Playwright browser tools. No tokens are stored
  by this application.
- The application holds a **task queue** and **limits**
  (`agent_task`, `agent_settings`, migration 010). Task kinds: `linkedin_search`,
  `linkedin_apply`, `gmail_read`, `gmail_send`.
- The agent claims one task at a time, performs it in the browser, and reports
  success or failure. Every transition is written to the audit log.
- The owner works in the **Agent board** (default view): master pause switch,
  today's capacity, the queue, finished tasks, an add-task form, limits, and a
  **Live** panel with the agent's activity timeline and an owner chat box.

## Limits (enforced in `AgentService`, not by agent goodwill)

Limits apply to submissions (`linkedin_apply`, `gmail_send`); reads are not
rate limited here.

| Limit                | Default | Behavior                                              |
| -------------------- | ------- | ----------------------------------------------------- |
| Per day              | 20      | No new submission after the cap; resets at 00:00 UTC. |
| Between submissions  | 60 s    | A claim is refused until the gap has passed.          |
| Break after N in row | 10      | Then a break of `break_minutes` (default 15).         |
| Site warning         | —       | Reporting a warning or CAPTCHA pauses everything.     |

Only one task runs at a time. A blocked submission does not hold up reads
queued behind it.

## Live timeline and chat

The board's Live panel shows every agent step as a timeline: owner messages
right-aligned, agent text left-aligned, tool calls as compact mono lines with
expandable input, tool results indented with expandable details, lifecycle
changes as centered dividers, and errors as red blocks that are never
collapsed. The panel header counts the errors in view, and the timeline can be
filtered to errors only. New rows are followed automatically unless the owner
has scrolled up, in which case a "Jump to latest" button appears.

Events arrive over the SSE stream; if the stream cannot be opened, the panel
falls back to polling the event endpoint every two seconds. At most 500 rows
are kept, dropping the oldest.

The chat box at the bottom sends an owner message to the agent; Enter sends
and Shift+Enter inserts a new line. A failed send shows the error under the
box and keeps the typed text.

## Screening questions

A `linkedin_apply` task carries `answers` supplied by the owner. A question not
covered by them must **fail the task**; the agent never guesses legal or
financial answers (work permit, salary, language level).

## Verification

Outcomes are confirmed from page state (for example the job appearing in
LinkedIn's Applied list), never from text matching.

## Status

Built and tested: schema, repository, `AgentService` limits (13 unit tests),
owner API (`/api/agent/tasks`, `/api/agent/settings`), the event endpoints
(`GET /api/agent/events?afterId=&taskId=&limit=`, `POST /api/agent/chat`, and
`GET /api/agent/events/stream` — a Server-Sent Events stream that flushes
events after `Last-Event-ID`, polls every 500 ms, pings every 15 s, and clears
its timers on disconnect), and the Agent board (checked in a browser against a
throwaway database), including its Live panel: an activity timeline fed by the
SSE stream with a two-second polling fallback (capped at 500 rows, oldest
dropped), never-collapsed error rows plus a red error count in the panel
header, All/Errors-only filters, stick-to-bottom scrolling with a
"Jump to latest" button, and an owner chat box (Enter sends, Shift+Enter adds
a line; failed sends keep the typed text). **Not built yet:** the agent-side
endpoints (claim, complete, fail) and their authentication, the agent
runbook, and removal of the older OAuth/API code.
