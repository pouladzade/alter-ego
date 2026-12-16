# Task 04: task detail panel on the Agent board

Read `_rules.md` first. Read `apps/web/src/components/AgentView.tsx`,
`AgentLive.tsx`, `useAgentEvents.ts` and `agent.css` fully before editing. Keep
the look (flight-strip style, `.ag-` prefix). Do NOT restart or touch any running
server and do NOT use the real data directory: tests and checks only.

## Goal

The owner wants far more detail about each task. Today a task strip shows almost
nothing and cannot be opened. Add a detail panel that opens when a strip is
clicked (queued, running or finished).

## Do

1. **Strips** (all racks): show the useful identity instead of a generic label:
   apply = job title and company (fall back to the link host); send = recipient
   and subject; search = keywords and location; read = the query. Finished
   strips also show the outcome (succeeded / failed / cancelled), the duration
   (`finishedAt - startedAt`, like `2m 41s`) and, for failed, the first line of
   the error. The whole strip is a button (keyboard focusable) that opens the
   panel.
2. **Panel** `apps/web/src/components/TaskDetail.tsx` (new), opened as a
   right-hand drawer (`role="dialog"`, `aria-modal`, labelled by its heading).
   Esc and a Close button close it; focus moves to Close on open and returns to
   the strip on close. Sections, in order, each only when it has content:
   - **Header**: kind label, status chip, task id (small, copyable text).
   - **Timing**: created, started, finished (local time) and duration.
   - **What was asked**: apply: job link (opens in a new tab with
     `rel="noopener noreferrer"`), title, company, and the owner's extra answers
     as a two-column table. send: to, subject, full body. search: keywords,
     location, Easy Apply only yes/no. read: query and max messages.
   - **Result**: `result.summary` prominently. Then, if `result.assumed` is a
     non-empty array of `{question, answer}`, a table titled "Answers the agent
     chose itself" with the note "Check these. They were not in your profile."
     Then any array of objects in the result (for example `jobs_with_links`,
     `jobs_without_links`, mails) as a list of cards showing the common fields
     `title`, `company`, `location`, `link` (a link), `from`, `subject`, `date`,
     `note`, plus the remaining fields as small key/value text. Then every other
     result key as label/value rows. Finally a collapsed "Raw result" showing
     pretty JSON.
   - **Error** (failed tasks): the full error text in a red block, then the
     error events recorded for this task.
   - **Activity**: the task's events using the same row rendering as the Live
     panel. Extract the row component from `AgentLive.tsx` into a shared
     `EventRow.tsx` and reuse it in both places, no copy. Load with
     `fetchAgentEvents` filtered by `taskId` (extend the function in
     `apps/web/src/api/agent.ts` with an optional `taskId` and `limit`; the API
     already supports `taskId`, `afterId`, `limit`). While the task is running,
     poll every 2 s with `afterId` and append, stopping on close or when the
     task finishes (one last fetch at the end).
   - **Cost**: sum of numeric `data.costUsd` over the task's events, shown as
     "Model cost (estimate) $0.12" only when greater than zero.
3. **Actions**: failed and cancelled tasks get a "Run again" button that
   creates a new task with the same kind and payload (`createAgentTask`) and
   closes the panel. Queued tasks get the existing cancel action. Show an error
   under the buttons if the call fails and keep the panel open.
4. Pure helpers in `apps/web/src/components/taskDetail.ts` with unit tests:
   `formatDuration(startIso, endIso)`, `taskTitle(task)`, `taskSubtitle(task)`,
   `assumedAnswers(result)`, `resultCards(result)`, `resultRows(result)`,
   `eventCost(events)`. Handle missing and malformed data without throwing
   (results are untrusted JSON).
5. Accessibility and layout: visible focus, reduced motion respected, readable at
   360 px wide (drawer becomes full width), long text wraps, no horizontal
   overflow.

## Tests and checks

Vitest tests for every helper (empty, malformed, normal). Then `pnpm check`
must pass. Also run the web build against a throwaway database on port 3199
(not 3000, not the real data dir: set `ALTER_EGO_DATA_DIR` to a new empty temp
folder) and look at the board in a browser at 1280 px and 360 px with at least
one finished task, one failed task and one queued task (create them through
the board forms; for finished/failed you may insert rows with a small script
against the temp database only). Say in your note what you saw. Stop only the
server you started, by its process id.

## Done when

`pnpm check` passes, the commit has a plain message with no AI text, and the
panel works as described.
