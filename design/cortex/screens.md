# screens.md — Cortex

## Clear desk (2026-12-18)

Built in `apps/web`; the screens below this section are the earlier Agent board and stay as history. Light
surface #f5f6f3, raised white, one teal accent (#0a6b70 light, #5cc8cc dark), Instrument Sans for everything,
numbers in tabular figures. Every colour pair passes WCAG AA; the tokens are in [tokens.css](tokens.css).

### Frame and Home, 1440px

```text
+-------------+-------------------------------------------------------------+
| o alter-ego |  state  Problem      Sound   Autopilot [ ]   [Start]  (me)  |
|             +--------------------------------------+----------------------+
| Needs you 2 |                                      | Needs you            |
| Home        |            living core               | [card] [card]        |
| Experts     |        state in words                | Today                |
|  Email      |                                      | 6 of 20 outgoing     |
|  Jobs  work |   conversation ...                   | [meter]  rest at ... |
|  Network    |                                      | 14:02 Applied ...    |
|  All experts|   [message box            ] (mic)    | Everything in History|
| Knowledge   |                                      |                      |
| Control     |                                      |                      |
| Settings    |                                      |                      |
+-------------+--------------------------------------+----------------------+
```

Rail 248px, hidden with the button beside the name and shown again from the menu button; Experts, Knowledge and
Control fold. Every link has a short help on hover and keyboard focus. Side column 320 to 420px. Below 1100px the column goes under the conversation; below 960px
the rail is a drawer behind a menu button with the count of what needs the owner.

### An expert's page

Five places as tabs: Work, Results, Rules and limits, Settings, Expert file. A place with more than one
part shows each part under its own heading. Work has two columns: the task form and, beside it, the
activity of this expert.

### Limits

```text
Your clone may take up to [20] outgoing actions   | What this means today
a day and [any] a month, waits [60] seconds        | 6 used          14 left
between two, and rests [15] minutes after [10]     | [######....|..........]
in a row.                                          | The 14 left take at least ...
[Save]  Back to the start                          | Change a number and this changes
```

The numbers are typed into the sentence; the aside follows them before saving. A line between two cells
marks a rest.


## Agent board, 1440px

```text
+---------------------------------------------------------------------+
| alter-ego   [Menu]     Agent running       Autopilot [On]    [Stop] |
+--------------------------------------------+------------------------+
|                      Memory                | Live       All / Errors|
|          Chat o------ / \ ------o Docs     | 14:32:01 You           |
| Activity o------| core sphere |-----o Cases| 14:32:03 Assistant     |
|        Grants o------ \ / ------o Mail     | 14:32:05 Agent         |
|                    Approvals               | 14:32:06 Tool result   |
|                 Agent running              | ! Notice period missing|
|             Reading application            | [Message... ] [Send]   |
| Working now: Apply / Example GmbH   [Stop] |                        |
+-----------------+--------------------------+------------------------+
| Today 03 / 20   | Queue / Finished         | Add to queue           |
| meter, next 42s | task strips              | 4 tabs, form, [Add]    |
+-----------------+--------------------------+------------------------+
| About you [Expand]                  | Limits [Expand]              |
+-------------------------------------+------------------------------+
```

Desktop: core about 976px, Live 400px, gap 16px; the task dock below scrolls with the page.
Mobile (360px): command rail (menu, state, autopilot, Stop), Working now, capacity, core diameter 144px with two-column orbit links, Live, Queue, Finished, Add to queue, About you and Limits collapsed.

Primary actions: Stop / Start / Add to queue. Empty: "No task running." "No activity yet." Loading: "Checking agent state." Error: "Agent state unavailable."
About you: paste, Fill profile, editable text, Save profile. Limits: daily cap, pacing, work interval, break duration.

## Task detail

Desktop: board and Live stay visible, detail drawer on the right. Mobile: full-screen beneath the command rail with a Back control.
Order: header with status, Request, Timing, Outcome, Review table ("Answers the agent chose itself"), Results, Error, Activity, Model cost, [Run again]. The review table precedes technical logs. Show real model usage only. Run again only where safe.
Empty: "No result records." Loading: "Loading task details." Error: "Task details could not be loaded."

## Other screens

All use the same left nav on desktop (nav-w) and a single column on mobile.

| Screen      | Content                                                                           | Primary action        | Empty                         | Loading                           | Error                                                 |
| ----------- | --------------------------------------------------------------------------------- | --------------------- | ----------------------------- | --------------------------------- | ----------------------------------------------------- |
| Chat        | Centered reading-width conversation, sources, tool activity, composer             | Send                  | No messages yet.              | Assistant is preparing a reply.   | Message could not be sent. Draft preserved.           |
| Memory      | Search and review state, fact table, selected fact with source and history        | Add fact / Accept     | No facts recorded.            | Loading memory.                   | Facts could not be loaded. Try again.                 |
| Documents   | Search, file list with processing state, original vs extracted text, linked facts | Upload                | No documents in vault.        | Extracting text from CV.pdf.      | Extraction failed. Original file remains available.   |
| Cases       | Case list and state, goal, tasks and records, pending questions                   | New case (if built)   | No cases yet.                 | Loading cases.                    | Case records could not be loaded.                     |
| Approvals   | Pending / History, exact proposed effect, full payload, attachments               | Approve named effect  | No pending approvals.         | Recording approval.               | Request changed. Review updated request.              |
| Grants      | Resource, permission (Read, Process, Disclose, Act), purpose, validity            | Add grant             | No grants recorded.           | Loading grants.                   | Grant could not be revoked.                           |
| Activity    | Durable audit log, newest first, filters, selected event, linked task             | Inspect event         | No events match these filters.| Loading activity.                 | Activity could not be loaded.                         |
| Mail & Jobs | Tabs Mail / Jobs, search, recorded items only (no implied live sync)              | Queue send / search   | No mail/jobs retrieved yet.   | Loading recorded items.           | Retrieval failed. Prior records remain available.     |
| Settings    | Light / Dark, High contrast, Browser and runtime, Limits (same records as board)  | Contextual Save       | Browser not connected.        | Checking connection.              | Previous settings remain active.                      |
| Sign-in     | Core mark, password field; no private data or task counts while locked            | Sign in               | -                             | Signing in.                       | Password not recognized.                              |
| First launch| Steps: Local access, Browser, Model runtime, About you, Limits, Finish setup      | Continue / Finish     | -                             | Checking Chrome connection.       | Chrome is not connected. Open Chrome and retry.       |

First launch uses confirmed connection states only. Autopilot stays off and no tasks launch during setup.
