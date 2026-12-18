# 29 — Checks and connectors

**Slices 1 to 3 are built** (planned with the owner 2026-12-17, built 2026-12-18), with "What's new" on Home. Open: whether the Gmail page gives a stable link per message. The clone
looks at things regularly and tells the owner only what is new. Later it can also reach some services without
the browser. The browser stays the main way to act.

The order of work is in [12](12-roadmap-validation.md). The contract for experts, capabilities, gate and ledger
is in [28](28-expert-specification.md); this document adds to it and does not replace it.

## What is missing today

Schedules are built ([07](07-agents-workflows.md), Scheduling). A task that only looks, such as "Read email", can
already run every morning, and the gate refuses every sending step in it. Three things are missing:

| Missing                 | What happens today                                                                 |
| ----------------------- | ---------------------------------------------------------------------------------- |
| Memory of what was seen | The same emails can be reported at every run                                       |
| A place for news        | Results land in the conversation, one message per run, also when nothing is new    |
| A cheap way to look     | Each look is a full model session in the browser, and only one task runs at a time |

The third one is the reason for connectors. An hourly look at the mail is 24 sessions a day, and applications wait
behind them.

## Part 1: Checks

A check is a schedule on a task that only looks, plus a memory of what it has seen. There is no second scheduler.

```mermaid
flowchart LR
    S[Schedule] --> L[Look: task with effect observe only]
    L --> N{Seen before?}
    N -->|yes| D[Nothing happens]
    N -->|no| I[News item]
    I --> H[What's new on Home]
    H -->|the owner decides| T[A normal task, inside the limits]
```

### What the expert file says

A task whose only effect is `observe` may name the list in its result that holds the items:

```json
"news": { "items": "messages", "address": "link", "link": "#inbox/", "title": "subject", "line": "summary" }
```

| Field     | Meaning                                                                                                         |
| --------- | --------------------------------------------------------------------------------------------------------------- |
| `items`   | The list in the result                                                                                          |
| `address` | The field of one item that holds its full address                                                               |
| `link`    | Part of the address that marks one item, as in `each`                                                           |
| `title`   | The field shown as the headline                                                                                 |
| `line`    | The field shown below it                                                                                        |
| `changes` | A value that changes when the item has new content, such as the time of the latest message; the key includes it |

The loader refuses `news` on a task with any other effect. A task without `news` can still be scheduled; its result
is told in the conversation as today.

### Remembering

- The key of an item is its address on the site. It counts only if the gate saw that address on a page during the
  task. A key that only the model wrote is not trusted.
- The core keeps a hash of the key per schedule, not the content.
- The first run shows what is there and remembers it. Later runs show only what is new.
- A run that failed remembers nothing, so nothing is lost. Deleting the schedule deletes its memory.
- If a site has no stable address for an item, the task cannot have `news`. A wrong "nothing new" is worse than no
  check. Whether the Gmail page gives one is the first thing to test.

### What's new

A short list on Home: the headline, one line, which expert found it, and a link to the source. Links may only
lead to the sites of the expert. It says when each check last ran, and says so clearly when one failed or the
computer was off. An empty list is one line, not a page.

**Quiet hours** hold back telling, not looking. What is found at night is shown in the morning.

### Text from outside

An email can contain sentences written to mislead the clone. A check that only looks is not enough protection,
because its text travels on to a chat agent that can start tasks. So:

1. News is text on a screen. It is drawn without formatting or pictures.
2. It is never put into the conversation as words of the clone. The chat agent gets the id of an item and reads it
   with the `read_news` tool, as data.
3. If items are ranked or summarised together, a session without any tools does it.
4. No task starts because of an item. The owner starts it, or has set a limit for exactly that kind of task.

What remains: when the owner asks about an item, the chat agent reads hostile text in the same turn in which it
can act. The limits, the gate and the ledger are what bounds the damage. That is stated, not solved.

## Part 2: Connectors

A connector lets a capability reach a service without the browser. Experts never see the difference: they declare a
capability such as `mail.read`, and the core decides how it is served.

### Rules

1. **Looking needs no model.** Plain code asks the service what is new since last time. The model is called only when
   there is something new to summarise. This is what makes a check every few minutes affordable.
2. **The core classifies, never the connector.** What a tool does is written down in reviewed core code, or by the owner
   for an added server. What the connector says about itself is a hint. Unknown counts as outgoing, as in
   [28](28-expert-specification.md), section 7.
3. **One gate.** A connector that can do more than look asks the same gate with the same `EffectRequest`, and is written
   in the same ledger. Limits count per effect, so ten messages are ten, whichever way they went.
4. **The service enforces it too, where it can.** Access that the service itself limits to reading is preferred over access
   that only our code limits.
5. **Secrets live in the vault** ([26](26-file-system.md)). There is no second store. The vault locks after 15 minutes, so an
   unattended check needs a standing pass: the same packet as a task pass, for one secret, one service and
   reading only, until the owner ends it. After a restart nothing runs until the owner signs in.
6. **The shared interface comes with the second connector.** `TaskGuard.permit` already separates limits and ledger from the
   browser. The browser code is not rebuilt in advance, because job applications depend on it.

### First two

| Service         | Way                             | Good                                       | Price                                                                                                                              |
| --------------- | ------------------------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| Gmail, reading  | Gmail API with `gmail.readonly` | Google itself refuses sending and deleting | The owner creates a Google Cloud project once. In "Testing" status the sign-in ends after 7 days, so another status must be tested |
| Google Calendar | Secret address in iCal format   | Read only, no sign-in                      | Whoever has the address can read the calendar, so it is a secret                                                                   |

Checked in Google's documentation on 2026-12-17 ([tokens](https://developers.google.com/identity/protocols/oauth2),
[scopes](https://developers.google.com/workspace/gmail/api/auth/scopes),
[apps without verification](https://support.google.com/cloud/answer/13464323),
[calendar](https://support.google.com/calendar/answer/37648)).

Sending email stays in the browser. LinkedIn stays in the browser completely.

**Not chosen for Gmail:** IMAP with an app password. It opens more than reading, only our code would hold it back, and Google
[advises against it](https://support.google.com/accounts/answer/185833).

### MCP servers

An MCP server is a program by someone else. A pinned version and a checksum prove that it did not change. They do
not stop it from reading the owner's files or using the network, and the gate sees only the calls that go through
it. So:

- It runs in the sandbox of the shell capability (phase 3), with only the folders and hosts the owner allowed.
- The owner adds it, sees every tool, and sets the effect of each. New or changed tools are off until reviewed.
- A server that runs somewhere else cannot be pinned or put in the sandbox. It gets only what the owner would send to that
  company anyway.
- It is built when a wanted service has no simpler way, not before.

### Left out

| Idea                               | Why not                                                                                                  |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Webhooks                           | The app accepts connections from this computer only. Opening it to the internet costs more than it gives |
| Wrapping the browser first         | Risk for job applications without any gain the owner can see                                             |
| A risk class declared by a tool    | The tool would decide about its own limits                                                               |
| A second scheduler or secret store | One exists, the other is planned                                                                         |

## Build slices and gates

| Slice                      | After                | Gate                                                                                                                      |
| -------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| 1. Memory and "What's new" | Phase 2              | Two runs on an unchanged made-up inbox give news once; a new mail appears once; a failed run loses nothing                |
| 2. Text from outside       | With slice 1         | A planted email never starts a task and never appears as words of the clone                                               |
| 3. Quiet hours             | With slice 1         | Found at night, told in the morning, once                                                                                 |
| 4. Gmail reading           | Phase 4 (vault)      | A look with nothing new calls no model; sending with the same access is refused by Google; the sign-in survives two weeks |
| 5. Calendar                | Slice 4              | Appointments of today appear with a link; the address appears in no log and no export                                     |
| 6. MCP servers             | Phase 3, when needed | A hostile test server reads no file and reaches no host outside its list; an unknown tool is refused                      |

## Open for the owner

1. **Gmail API for reading.** It changes the decision of 2026-12-15, "no Gmail OAuth/API" ([13](13-decisions.md)). Needed before
   slice 4; slices 1 to 3 do not depend on it.
2. **Quiet hours.** Proposed: 22:00 to 07:00.
3. **Autopilot off.** Proposed: checks stop too, as today, so that one switch stops everything.
4. **Missed checks.** Proposed: made up once, as for every schedule.
5. **Which MCP servers,** if any, when slice 6 comes.
