# Browser-first agent

Settled by the owner on 2026-12-15 ([13](13-decisions.md)). Gmail and LinkedIn
are operated through the owner's logged-in browser instead of OAuth or APIs.
The application is the **control plane**; a browser agent does the clicking.

**Experts.** Jobs and email are two experts in the folder `experts/`. The agent gets its
instructions, the form, the websites and the result fields of a task from there; the core adds only
the rules that hold for every expert ([27](27-expert-platform.md)). The four task kinds below are
still the names in the queue (mapping in [28](28-expert-specification.md), section 11). Every other
expert uses the one kind `expert_task`, and its file tells the gate what it may do. This
document describes what is built today.

**Network** is the first expert built only from files. "Connect with people" looks for people who
fit the owner's goals, chooses them itself, and clicks Connect, without a note. It starts with at most 15 a
day, inside the one total. Every person is written down before the click and never asked twice. The
first real run (2026-12-17, started by the owner) sent 3 of 10 invitations, all shown as pending, then stopped early: one
wait of the browser tool lasts at most 30 seconds, the pause between two actions was longer, and the agent
gave up. It is now told how to wait and to go on; the test with the real agent uses a pause of 75 seconds.
The German button names are not confirmed yet. An unknown button is refused, not guessed.

## How it fits together

- The owner logs into Gmail and LinkedIn once in a normal browser. The agent
  drives that session with the Playwright browser tools. No tokens are stored
  by this application.
- The application holds a **task queue** and **limits**
  (`agent_task`, `agent_settings`, migration 010). Task kinds: `linkedin_search`,
  `linkedin_apply`, `gmail_read`, `gmail_send`.
- The agent claims one task at a time, performs it in the browser, and reports
  success or failure. Every transition is written to the audit log.
- The owner starts work on the page of an **expert** or in the conversation on **Home**. The header
  has autopilot, Start, and Stop. **Control, Tasks** shows the queue, finished tasks, and every
  step ([08](08-interaction-ui.md)).

## Limits (checked at the moment of sending)

Limits apply to everything that goes out (`linkedin_apply`, `gmail_send`, and each action of an
`expert_task`); reads are not rate limited here.
They are checked twice: when a task starts, so no hopeless task begins, and again right before
the final button is pressed. The second check decides.

**The gate** (`apps/api/src/agent/browser-gate/`) sits before and after every tool call of the
browser session:

- It looks the element up in the page the browser tool wrote down. The description the model
  gives is never used.
- A reading task cannot send, apply, delete or change anything, whatever it was told, also by a
  message into the running task.
- A sending task gets its own final button only: on the page of its own job, or after exactly
  the recipient, subject and text of the task were typed. Final buttons are recognized in
  English and German.
- An `expert_task` gets only the final buttons and effects of its own file, for the item beside the button.
  It types only what the file allows.
- Only the websites of the task's expert can be used, except for a task that follows a link (below). Scripts,
  network tools, shortcuts, and Enter in a form are off. Uploads are off unless the owner chose a file for the task.
- What cannot be checked is refused. If a tool ever runs without its check, the session ends.

**Applications on company websites.** "Apply on a company website" of the jobs expert is for jobs without Easy
Apply. The owner chooses the CV once, under Jobs, Settings. The task opens the job, follows "Apply" to the
website of the company, fills in the form as a guest, uploads that CV, sends once, and reports success
only when the website says that it got the application.

- It goes only where its own steps lead (`trail.ts`); the owner's other tabs stay closed to it.
- "Apply" opens the form. Once something is filled in, the same word sends it and needs a permit.
- It makes no account, signs in nowhere, and types no password or card number. A website that insists on an
  account is reported, not used.
- The CV goes to one website per task. The timeline and the audit log say to which.
- Tested with the real browser tool and the real agent on made-up pages (2026-12-17), not yet on a real company
  website. Unusual forms, such as buttons without a name, are refused and reported.

**The ledger** (`effect_ledger`, migration 014) gets a row before the button is pressed:

| State       | Meaning                              | Counts | Blocks the same one again |
| ----------- | ------------------------------------ | ------ | ------------------------- |
| `reserved`  | Allowed, result not known yet        | Yes    | Yes                       |
| `confirmed` | Seen in the Applied list or in Sent  | Yes    | Yes                       |
| `unknown`   | Pressed, but the result was not seen | Yes    | Yes, until the owner says |
| `failed`    | Certainly not sent                   | Yes    | No                        |

The same job, or the identical email, is refused when it is added to the queue. For an unclear
result the task details ask "Was it sent?". Only the owner can answer. Earlier applications were
carried over; a failed one that had already pressed a final button counts as unclear.

**Stop** works without a session, also on the sign-in page and from a second tab. It can only end
work. Closing the app stops the agent too.

**Only the owner loosens a limit,** on the board. The chat can make limits stricter and turn
autopilot off; it cannot raise them or turn autopilot on. It can start the tasks of every expert, add a
rule, and create or reword a role; a new role that may act waits until the owner switches it on
([28](28-expert-specification.md), section 8).

**What stays partial.** The gate sees the page as of the last step. A site can change a button in
between, or use words for "send" that the list does not know. If a task reports success without
a permit, it is still counted and written to the audit log ([27](27-expert-platform.md)).

**Two layers of limits.** The table below is the one total for everything that goes out. It has a
single place in the database, so every page always shows the same numbers.
Each expert can have stricter rules of its own ([28](28-expert-specification.md), sections 5 and
6). Both are checked when a task starts and again before the final button; the strictest answer
counts.

| Answer of a rule | What happens to the task                                                    |
| ---------------- | --------------------------------------------------------------------------- |
| Ask              | Only this task waits for the owner's OK. Other tasks go on.                 |
| Count used up    | It goes out the next morning by itself. The owner can allow it earlier.     |
| Pause or break   | It goes out when the time is over. An OK does not shorten it.               |
| Blocked, or off  | It does not run. An OK does not help; the owner changes the rule or switch. |

An OK is for one task and its exact content. The chat can see why a task waits, but has no tool to
give the OK.

| Limit                | Default | Behavior                                                            |
| -------------------- | ------- | ------------------------------------------------------------------- |
| Per day              | 20      | No new submission after the cap; resets at 00:00 UTC.               |
| Between submissions  | 60 s    | Refused until the gap has passed.                                   |
| Break after N in row | 10      | Then a break of `break_minutes` (default 15); it goes on by itself. |
| Site warning         | —       | Reporting a warning or CAPTCHA pauses everything.                   |

Only one task runs at a time. A blocked submission does not hold up reads
queued behind it.

## Saved logins

A task may sign in with a login saved under Settings, Passwords and secrets. The task's instructions
name the saved logins whose site belongs to the task, names and sites only. The agent types
`{{secret:NAME|username}}` and `{{secret:NAME}}`, each alone in its field. The gate
(`apps/api/src/agent/browser-gate/secret-fill.ts`) turns the placeholder into a random key of the
browser tool's secrets file, and the tool types the value; the value never passes through the app's
hooks or reaches the agent. It is allowed only on the login's own site, on a sign-in page with nothing to
send, and only in the matching sign-in field. After a fill the gate switches off whatever could read
the value piece by piece (page search, pictures, editing keys, typing letter by letter, waiting for text,
Grep), and the app hides any trace of it in what the agent reads back and in everything it records. A
placeholder anywhere else is refused, and so is pressing Enter with it. The secrets file lies in a folder
of its own that the agent cannot read or search. The browser tool does not hide values in its error
messages, so when a task has logins it runs behind a relay
(`apps/api/src/agent/browser-gate/tool-relay.ts`) that hides them, however escaped,
in every message the tool sends back, and leaves the call log and element previews out of its errors,
where a value could be cut. Only whole values are hidden: hiding a piece would tell the agent, which can
type any text and see it come back, which pieces a value holds. Hiding a whole value would still answer a
guess, so a saved password may show only as its key in the field the gate filled or in the code line of
its own fill: anywhere else in what comes back, in any writing the masker would hide, (a search address the page decoded, letters typed one by one) it ends the session with the
output hidden and locks the vault, so no task gets a login again until the owner opens it on its page (signing in does
not open it after an alarm). A step that
holds a saved password ends the session the same way (the gate, and the relay before the tool sees it),
and so does a login field that shows only a part of its value. Every message of the session, the agent's own
text included, is checked before it is stored, so no record ever holds a password hidden in place. Pages may not add tools
of their own (`--no-webmcp`). After a fill, nothing but the placeholder
may be typed into the login's field, so no part of it can be left to read. As a second safeguard, a fill that fails, or an error that still
holds a value, ends the session. Line and paragraph separators are refused in every step and count as spaces when the gate reads an
answer, so typed text cannot pose as the page address. While the vault is locked, also when it is locked
during a task, nothing is filled and the agent reports that it must be opened. Specification: `tasks/22-fill-secrets-on-their-own-site.md`.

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

The owner writes standing answers once in Knowledge, About you (work
permit, start date, languages, salary, location). The agent fills every form
from, in order: the task's own `answers`, that profile, what LinkedIn already
holds (resume, saved answers) and the job posting. It does not stop to ask.
Where a question is not covered exactly it picks the truthful option closest to
what the owner stated, and lists every answer it chose itself in the task
result under `assumed`, so the owner can review them afterwards. The one hard
line: it never invents experience, employers, degrees, skills or legal facts
the owner has not stated; a required question that can only be answered that
way fails the task with the question named.

## Central agent: two doors onto the same data

Every operation has two doors: **manual** (the board and its forms) and **AI**
(the chat box, answered by the central agent). Both call the same service
methods with the owner's own authorization context, so limits, validation and
audit logging apply identically and the screens always show what the agent
changed. The agent is one resumable Claude Agent SDK conversation. Its tools
(`apps/api/src/agent/assistant-tools.ts`) are: read and update the profile,
list, add and cancel tasks, runner status, start and stop, read and change the
limits and autopilot switch, read the recent log, and `tell_browser_agent`,
which relays an instruction to the browser agent while it works. It also uses the experts, writes down rules,
makes roles, and plans what should happen regularly ([07](07-agents-workflows.md), Scheduling). Only that last
tool reaches the browser agent; plain chat never does. Replies, tool calls and
errors appear in the same live timeline as the browser agent's steps (replies
carry `source: assistant` and no task id).

Outward actions stay behind the queue: the chat agent queues an application or email and the
runner sends it under the limits. The chat agent can tighten the limits but not loosen them.

**Memory and documents (owner-delegated, decided 2026-12-16).** The chat agent
acts as the owner, not through per-claim grants. It can read facts, search
documents and memory, and list documents, goals and cases. It can remember a
fact (`memory_add_fact`; "owner_stated" facts become accepted, "extracted" ones
stay proposed), correct one (the old value is kept as history) and withdraw
one. Every tool that changes data or acts writes an `assistant.tool.<name>`
entry to the audit log before it runs; reads write none. It cannot yet change
goals, cases, drafts or approvals: those still need the manual screens.

## How the owner hears about it

Built 2026-12-17 (`apps/api/src/reports/`).

- **In the conversation,** when work has ended: one message for everything that belongs together, with what worked,
  what did not and why, and what still waits. If other work goes on, after ten minutes at the latest. Code
  writes it, not the model. After Stop there is none.
- **On the desktop,** a short note without names or content, also when the page is closed, when work has ended or
  something needs an OK. Settings has a switch. The browser tab shows how many messages are new.
- **Going on by itself.** A turn of the chat agent ends with its answer. With `when_done` it writes down what to do
  once named tasks have ended ("apply to five of the jobs it found"), in the table `follow_up`. Then it gets one more
  turn, marked as coming from the app. At most five such steps follow one message of the owner. Stop ends them;
  while autopilot is off they wait.
- Text in a report can come from a website or an email. The chat agent gets the ids of the tasks, not the text.

## Routes

All routes are owner-session protected; unsafe methods also need the CSRF token. The one
exception is Stop, which accepts any request from this app's own page.

| Route                                                 | Purpose                                                          |
| ----------------------------------------------------- | ---------------------------------------------------------------- |
| `GET/POST /api/agent/tasks`, `POST .../:id/cancel`    | List, queue, cancel tasks                                        |
| `POST /api/agent/tasks/:id/approve`                   | The owner allows one task that a limit holds                     |
| `POST /api/agent/tasks/:id/settle`                    | The owner says whether an unclear one was sent                   |
| `GET/PATCH /api/agent/settings`                       | Autopilot switch, limits, profile                                |
| `GET/POST /api/problems`, `POST .../seen`             | What went wrong, and what the page reports                       |
| `GET/PUT /api/reports/desktop`                        | Whether a note appears on the desktop when work has ended        |
| `GET/POST /api/schedules`, `PATCH/DELETE .../:id`     | What happens by itself at set times                              |
| `GET /api/agent/runner`, `POST .../start`, `.../stop` | Runner status, start, stop                                       |
| `GET /api/agent/events`, `GET .../events/stream`      | Event log (filters `afterId`, `taskId`, `limit`) and live stream |
| `POST /api/agent/chat`                                | Owner message to the central agent                               |
| `POST /api/agent/profile/import`                      | Paste text, merge the extracted facts into the profile           |

## Verification

Outcomes are confirmed from page state (for example the job appearing in
LinkedIn's Applied list), never from text matching.

## Status

Built and tested: schema, repository, `AgentService` limits, the owner API for
tasks and settings, the event log with its endpoints and live stream, the
session runner (`GET /api/agent/runner`, `POST /api/agent/runner/start` and
`/stop`), and the Tasks page with its live timeline. Start and Stop are in the header.

**How a run works.** Start claims the oldest allowed task, opens the owner's own
Chrome on the saved profile (`~/.alter-ego/browser-profile`, debug port 9222,
override with `ALTER_EGO_BROWSER_PROFILE`, `ALTER_EGO_BROWSER_PORT`,
`ALTER_EGO_CHROME_PATH`) and starts one Claude Agent SDK session that drives it
through the Playwright tools. The session may use only those tools and a
`report_task_result` tool; others are not pre-approved, but the session does not yet
switch the built-in tools off explicitly. Every step is written to the
event log, owner chat messages are relayed into the session, and a task whose
agent ends without reporting is marked failed. Tasks left running by a crash are
marked failed on the next start. The session uses the installed Claude Code
(`ALTER_EGO_CLAUDE_PATH`, default `claude` on PATH) and its existing login;
the owner picks the model in Settings, and `ALTER_EGO_AGENT_MODEL` sets the standard one
(default `claude-sonnet-5-5`).

**Model and account.** `apps/api/src/models/` keeps the choice: the chat, all experts, and single experts. It
holds from the next message and the next task. Settings asks Claude Code how it is signed in and what it offers;
no model is asked for that. Claude Code gets its environment without `ANTHROPIC_*` and `CLAUDE*` variables,
except where its login is, so an API key never replaces the subscription. If Claude Code itself is signed in
with an API key, Settings says so.

**Verified live (2026-12-16):** a read-only LinkedIn search ran end to end
against the signed-in browser and returned job links; that run submitted nothing.
**Not built yet:** job search results and mail previews on the board. The older OAuth/API code was removed on
2026-12-16; the board is now the only path for Gmail and LinkedIn.

**In use (owner, 2026-12-17):** the agent applies to LinkedIn jobs for the owner through the
board and sends the CV with them, using the resume saved in LinkedIn. This is the behavior the
new design must keep ([27](27-expert-platform.md)). Sending an email through the board has not
been reported yet.
