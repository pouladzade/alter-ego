# Interaction and UI

Specification established 2026-12-12; reviewed 2026-12-17; frame and pages redesigned 2026-12-18
("Clear desk", [design/cortex/screens.md](../design/cortex/screens.md)).

## Structure

The app is one clone with experts, not one tool. Every thing has one place; nothing is shown
twice.

| Place         | What it contains                                                                                     |
| ------------- | ---------------------------------------------------------------------------------------------------- |
| **Home**      | The living core and one conversation                                                                 |
| **Experts**   | One space per installed expert: start, results, limits, settings, reports, access                    |
| **Knowledge** | Memory, About you, documents, cases, and the earlier chats                                           |
| **Control**   | The total of all experts, rules for all of them, the schedule, all tasks, activity, access, settings |
| **Needs you** | Only what waits for the owner's decision                                                             |

```mermaid
flowchart TD
    Rail[Rail on the left, every place] --> Needs[Needs you, with a count]
    Rail --> Home[Home: core, conversation, what needs you, today]
    Rail --> Experts[Experts: each one by name, then All experts]
    Experts --> Jobs[Jobs]
    Experts --> Email[Email]
    Experts --> Next[Any installed expert]
    Rail --> Knowledge[Knowledge: Memory, About you, Documents]
    Rail --> Control[Control: Limits, Rules, Schedule, History]
    Rail --> Settings[Settings, at the foot]
```

**The frame.** One rail on the left lists every place, so nothing is two clicks deep. Each installed expert
appears in it by name, with "working" while it runs a task. History holds Tasks, Log and Problems as tabs.
Experts, Knowledge and Control fold; a folded group still shows the open place and says what works or waits in it.
A button at the top hides the rail for more room, and the menu button in the header brings it back; both choices
are remembered. Every link and header control has a short help that shows on hover and on keyboard focus.
The header names the page on Home and shows the clone's state elsewhere, then sound, autopilot, Start and Stop, and
the account menu. Below 960px the rail becomes a drawer behind a menu button that also shows the count of what
needs the owner.

Pages of the first version that nothing new feeds (Cases, Earlier chats, Activity, Access) are not in the rail.
Settings lists them under Technical details as "Older pages", so what is stored in them stays readable until it has
moved (2026-12-18).

Rules for new screens:

- Home never gets forms, limits, or logs. Beside the conversation it shows only what waits for the owner
  and what got done today, each with a link to its full page. Work of one kind belongs to its expert.
- An expert's space is built from its file ([28](28-expert-specification.md), section 9). A new
  expert needs no new screen and appears on the Experts page by itself.
- What several experts use (About you, the total limit) has one page; the experts link to it.
- Technical details stay folded at the end of Settings.
- A form shows an error only after the owner typed something wrong or tried to send it.

## Views

**Sign in** — the core, one field, one button, and Stop, which works without signing in.

**Home** — the core, the state of the clone in words with the expert that works now, the conversation, and the message box with the microphone.
A column beside it shows what needs the owner (unclear results, questions, approvals), What's new (news from regular
checks: headline, one line, the expert and a link to the source, each cleared by hand; below it how each check last
went, failed, or was missed because the computer was off; hidden while no check exists) and Today: the outgoing
actions used against the total limit, the next rest, and what finished today. Below 1100px the column moves under
the conversation.
With something to read, the core gets smaller and the answer gets the room; the message box never covers it.
Home shows the latest exchange: the owner's last message and what came after it, with "Earlier messages" above
to open the rest; a new message folds it again. The Conversation screen keeps the whole conversation, with a line
between two days; it opens at the newest answer, and a long task never pushes it away.
Work that waits for the owner's yes sits right above the message box: the full draft (to, subject, message, or
what would be done) and two answers named for the work, such as "Send it" and "Don't send". The core gets smaller
so the draft and both answers fit on one screen. Only that click approves: a yes typed into the conversation
does not, and the clone says so and points to the buttons. "Ask me first" for a kind of work is set in the
expert's Limits (Ask), not written as a rule; a rule in words guides the clone but never holds a task. After a restart the clone reads the last messages again, so it remembers them too.
Answers show tables, lists and links. HTML stays text and pictures are never loaded, because a text can
come from a website. The clone answers in a few lines and goes into detail only when asked.

**Sound** (header of every page) — reads replies aloud, or not. Off ends at once what is being read. There is
one setting; Settings and the spoken command "mute" change the same one.

**Tasks** (Control) — what runs now, the queue, what finished, and a live timeline of every step
and error ([20](20-browser-agent.md)). Clicking a task opens its details with what was asked, the
result, the answers the agent chose itself, errors, cost, and "Run again". Start and Stop are in
the header of every page.

**New role** (Experts) — one short form: name, responsibilities, websites, what it may do, and how often a
day. The role then has its own space like every expert, with a **Role** tab to change or remove it.

**File** (a tab of every expert) — the real files of the expert in an editor, with what each one is for. Own
experts can be changed, taken back, and removed; every expert can be copied and downloaded.

**Install expert** (Experts) — choose or drop an `.expert` file, see what it asks for and what is in it, then
install ([28](28-expert-specification.md), section 8).

**Rules** (Control, and a tab of every expert) — sentences the clone follows, for all experts or for one,
marked "followed, not guaranteed" ([28](28-expert-specification.md), section 8).

**Schedule** (Control, and under the start form of every expert) — what happens by itself, in words ("Every
weekday at 09:00"), with the next time, how the last time went, a switch, Change and Delete. New ones come from
the conversation or from "At set times" in the start form ([07](07-agents-workflows.md), Scheduling).

**Problems** (Control) — what went wrong in the server, the page and the work of the experts, each problem once, with
a text to copy ([16](16-operations.md)).

**Model and account** (Settings) — how Claude Code is signed in, and the model for the conversation, for all
experts, or for one of them ([20](20-browser-agent.md)).

**Earlier chats** (Knowledge) — the older conversations of the Codex connection
([17](17-provider-execution.md)). It stays until its content moves into the one conversation.

**Cases** — goals and cases with state, progress, blocked reasons, and
pause/stop controls. A paused goal keeps its state and stops scheduling
([07](07-agents-workflows.md)).

**Approvals** — each pending approval shows exactly what would happen: payload
content (diff-style against the previous version), recipient, target, purpose,
and expiry. Actions: approve, reject, or edit (an edit creates a new snapshot
and requires a fresh decision). Expired or revoked approvals are visibly
invalid, not silently retried.

**Memory** — what the clone knows, one fact per row in plain words, with Change and Forget. A fact from a
document or a page waits under "Is this right?" until the owner says yes. What the owner adds counts at once.
Values from before stay behind the newer one, and forgotten facts can be used again
([03](03-memory-knowledge-graph.md)).

**Activity** — a timeline of runs, actions, disclosures, and questions, plus
usage accounting: elapsed time, provider usage, and blocked work
([01](01-product.md)).

**Settings** — accounts, active grants with purpose and expiry (revocable in
one action), provider authentication state, backup controls, and diagnostics.

### Planned views

Designed 2026-12-17, not built. Generated pages are specified in [28](28-expert-specification.md),
the vault, documents, and files in [26](26-file-system.md).

**Experts** — installed experts with on and off, version, last activity, and test result.
Installing is built, without the practice run. Task forms are generated from the expert's schema, so a new expert needs no new screen.
Each expert gets its own page, built from its file ([28](28-expert-specification.md), section 9), with five
places instead of one tab per part: **Work** (give it a task, with its activity beside it), **Results** (what it
did and its reports), **Rules and limits** (role, rules, limits, what it may use), **Settings**, and **Expert
file**. A link to one part opens its place and scrolls to it. Built 2026-12-18.

**Limits** — one table of experts and effects: alone, ask, or blocked, with counts, money,
and sites. What is used today is shown beside each limit. Only the owner can loosen one. Topic rules have
their own list, marked "followed, not guaranteed".
The total reads as one sentence with the numbers typed into it ("Your clone may take up to 20 outgoing actions a
day …"). Beside it, "What this means today" draws the day as cells with the rests marked and says how long the
rest of the day takes at least, from the numbers as typed, before saving. Built 2026-12-18.

**Vault** — passwords, cards, identity, deeds, and health, with a clear locked or open state,
expiry reminders, and where each item was used. Values stay hidden until the owner shows one.

**Documents** — by group, with the sharing rule, what is missing from a set such as a tax year,
and who received each document.

**Files** — the owner's own folders, with search, duplicates, photo and video rules, and an undo
list.

**Needs you** — one list of everything that waits for the owner: effects outside a limit,
a locked vault, proposed facts, site warnings, and questions.

## Interaction requirements

- The look is Cortex (`design/cortex/`, [UX notes](../design/cortex/ux-notes.md)); how UI work is done and which design
  skills coding agents use is in [10](10-engineering.md), section "Design and frontend work".

- Local desktop-first UI served by the application; usable on laptop screens.
  Phone access is a later authenticated client of the same installation
  ([02](02-architecture.md)).
- The UI reflects authority state: stale grants, failed dispatches, and
  pending handovers are visible, with no silent fallback anywhere.
- No telemetry. Logs and diagnostics redact personal content
  ([11](11-installation-operations.md)).

## Non-goals for the first release

No native mobile app, no multi-user interface, no marketplace of domains.
