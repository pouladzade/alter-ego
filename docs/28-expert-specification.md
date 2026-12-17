# 28 — Expert specification

Status: **specified 2026-12-17, partly built**; section 11 says which parts. [27](27-expert-platform.md) explains the idea; this
document is the contract. It is the same for every expert. It says nothing about how one
particular expert does its work: that belongs in the expert's own file. The planned experts are in
[09](09-domains.md), the container around the file in [26](26-file-system.md).

**The main prototype** is jobs and email: searching and applying on LinkedIn, and reading and
sending in Gmail, as two experts (section 10).

**The test for flexibility:** a further expert that uses existing capabilities, for example
shopping, is added with files only. No TypeScript, no migration and no new screen.

"Must" is a rule the core enforces. "Should" is advice to the author of an expert.

## 1. Who decides what

| Part       | Supplies                                                           | Can never                                |
| ---------- | ------------------------------------------------------------------ | ---------------------------------------- |
| Expert     | Tasks, forms, instructions, knowledge, sites, stricter suggestions | Grant itself anything, or loosen a limit |
| Owner      | Limits, topic rules, switch on and off, approvals                  | Be bypassed                              |
| Core       | Identity, context, gate, ledger, runner, screens                   | Contain the name of an expert            |
| Capability | One way to act, with its own checks                                | Act without a permit from the gate       |

## 2. The expert file

An `.expert` is an ordinary, uncompressed `tar` archive with this content. `manifest.json` comes first. Every
file in it is readable text (JSON or Markdown), so the owner can read and change all of it with any
editor. It needs no list of hashes inside, unlike the other containers of [26](26-file-system.md): an expert may
be written by hand, and the app remembers the hash of what was installed. The same folder can be
installed without packing it, and `tar -cf my.expert -C my-folder .` makes a valid file.

Limits: 1 MB and 200 files in all, paths of at most 100 characters, no links, no program code.

```text
shopping-amazon-de.expert
├── manifest.json
└── content/
    ├── instructions.md        how the expert works; always present
    ├── tasks/*.schema.json    input and result of each task
    ├── settings.schema.json   preferences the owner can set
    ├── reports/*.json         reports, described as blocks
    ├── knowledge/*.md         rules and guides, each with a date and source
    ├── doctypes/*.json        document types it brings
    ├── sets/*.json            document checklists it brings
    └── tests/*.json           practice cases
```

`manifest.json` has the container fields and one `expert` object. File names in it are relative to
`content/`.

| Field              | Type                | Required | Rule                                                          |
| ------------------ | ------------------- | -------- | ------------------------------------------------------------- |
| `id`               | text                | yes      | Lowercase letters, digits, hyphens; 3 to 60 characters        |
| `version`          | text                | yes      | `major.minor.patch`                                           |
| `name`, `summary`  | text                | yes      | Shown to the owner                                            |
| `icon`             | name                | no       | A symbol of the dashboard, such as `job`; default `tool`      |
| `capabilities`     | list                | yes      | Names from section 7; an unknown name stops the install       |
| `sites`            | list of host names  | no       | Exact hosts, no wildcards; only these can be opened           |
| `needs.facts`      | list of field names | no       | Only these facts reach the model                              |
| `needs.documents`  | list of groups      | no       | Document groups it may read                                   |
| `needs.vault`      | list of item types  | no       | Vault item types it may ask a task pass for                   |
| `needs.sets`       | list of set ids     | no       | Document checklists it works with, such as one tax year       |
| `tasks`            | list, at least one  | yes      | Section 3                                                     |
| `final_actions`    | list                | no       | Section 7; only adds to what the core already treats as final |
| `suggested_limits` | list of limit rules | no       | Section 5; applied only when stricter                         |
| `settings`         | schema file         | no       | Preferences of the owner, section 9                           |
| `reports`          | list of files       | no       | Section 9                                                     |

An unknown field stops the install, so a spelling mistake cannot hide a request.

## 3. A task

```json
{
  "id": "buy",
  "title": "Buy a product",
  "input": "tasks/buy.input.schema.json",
  "result": "tasks/buy.result.schema.json",
  "effects": ["observe", "pay"],
  "target": "{input.product_url}#{today}",
  "exact": ["input.product_url", "input.quantity"],
  "confirm": "The order is listed in the order history.",
  "can_start": ["owner", "chat", "schedule"]
}
```

| Field       | Meaning                                                                                               |
| ----------- | ----------------------------------------------------------------------------------------------------- |
| `input`     | Schema of the form. The dashboard form, the chat tool and the validation come from it                 |
| `result`    | Schema of the report. A report that does not match is a failure, not a success                        |
| `effects`   | Everything this task may do. Anything else is refused, whatever a message or a page says              |
| `target`    | What the task acts on. It becomes the duplicate key. Required for every effect that leaves the laptop |
| `exact`     | Inputs the gate compares with what is really on the page before the final action                      |
| `writes`    | What the task may type: `nothing`, only its `input`, or `own_words`                                   |
| `each`      | For a task that does the same action several times: `max` and the `link` that marks one item          |
| `follow`    | The link of the form where the task starts; from there it may go where the pages lead                 |
| `uploads`   | Settings with `view: "document"`: the files the task may give to the website it works on              |
| `confirm`   | How success is proven. Seeing a button disappear is not proof                                         |
| `can_start` | Where it may be started from: `owner`, `chat`, `schedule`. Default: all three                         |

**Target.** A template may use `{input.…}`, and `{today}` and `{content}`, which the core fills in.
With `{today}` the same thing can be repeated on another day. With `{content}`, the hash of what is
sent, a second, different message to the same person is allowed and an identical one is not. The
duplicate key is expert, task and target together. The owner can release a target by hand, for
example to apply to the same job again.

**Several actions in one task.** "Connect with five people" is one task with five counted actions. With
`"each": { "max": "input.count", "link": "/in/" }` every final click gets its own permit and its own
ledger row. Its target is the item beside the button, which the core reads from the page by that link
and puts in as `{item}`. If the core cannot tell which item a button belongs to, it refuses. The same item
is never used twice. At the maximum, or at a limit of the owner, the task stops and
reports what it did.

**Following a link.** The website of a company cannot be listed beforehand. With `"follow": "input.job_url"`
the task starts at that link and may go wherever its own steps lead. The gate keeps the trail: a website
counts only when a link, a redirect or a new tab of this task led there. The owner's other tabs, sign-in pages,
shops, social networks, mail and addresses of the home network never count. The expert's own `sites` then
only lead to the form; the final button there belongs to other tasks. A LinkedIn job is one target for every
task, so nobody applies to it twice in two ways.

**Giving a file away.** `"uploads": ["settings.cv"]` names a setting in which the owner chose one of the
documents. Only a copy of that file can be uploaded, to one website per task, and each time it is written to the
audit log first. The task needs the effect `disclose`. Without a chosen file it does not start. A form or the
chat cannot choose a file.

**Schemas** use a small part of JSON Schema: `object`, `string`, `integer`, `number`, `boolean`,
`array`, `enum`, `required`, `default`, lengths and ranges, and the formats `date`, `email`,
`uri`. Money is an integer in minor units with `"view": "money"` and a `currency`; in a result the
currency comes with the value. References to outside files and regular
expressions are refused. Checked: the installed `zod` turns such a schema into a validator.

## 4. Life of a task

```mermaid
stateDiagram-v2
    [*] --> queued
    queued --> running
    queued --> cancelled
    running --> needs_owner: outside a limit, or a question
    running --> needs_unlock: vault item needed
    needs_owner --> running: answered
    needs_owner --> cancelled
    needs_unlock --> running: unlocked or pass given
    needs_unlock --> cancelled
    running --> succeeded: confirmed
    running --> failed: nothing happened
    running --> unknown: something may have happened
    unknown --> succeeded: checked
    unknown --> failed: checked
```

- `failed` is allowed only when no final action was permitted. Otherwise the state is `unknown`.
- `unknown` is never repeated automatically. A read-only check or the owner settles it.
- A task that waits gives the browser back and does not block other tasks. After the answer it goes
  to the same point again.
- An approval covers one exact content. If that content is different now, it is asked again.
- Stop works in every state and does not depend on a signed-in session.

## 5. Effects and limits

### Effects

Every step has one main effect. `disclose` is added when a document or vault item goes along.

| Effect             | Meaning                                 | Starting mode                          | "Alone" needs                              |
| ------------------ | --------------------------------------- | -------------------------------------- | ------------------------------------------ |
| `observe`          | Look, search, read                      | Alone                                  | Nothing                                    |
| `draft`            | Prepare something, send nothing         | Alone                                  | Nothing                                    |
| `local_write`      | Change the owner's files                | Alone                                  | Undo; otherwise it asks                    |
| `local_exec`       | Run an ordinary command                 | Alone                                  | The sandbox                                |
| `local_privileged` | Run a command as administrator          | Ask                                    | A routine command the owner allowed        |
| `communicate`      | Send a message or email                 | Alone                                  | A count per day                            |
| `submit`           | Send an application or form             | Alone                                  | A count per day                            |
| `publish`          | Post in public                          | Ask                                    | A count per day                            |
| `pay`              | Spend money, including placing an order | Ask                                    | A budget                                   |
| `disclose`         | Hand over a document or vault item      | Document: its group's rule. Vault: ask | Document: nothing more. Vault: a task pass |
| `delete`           | Delete permanently                      | Ask                                    | The owner's own rule                       |
| `commit`           | Sign or accept a contract               | Blocked                                | Cannot be alone                            |

If what "alone" needs is missing, the answer is ask. A daily total over all outgoing effects also
serves as the count; it never serves as a budget. `communicate`, `submit`, `publish`, `pay` and
`disclose` leave the laptop; together they are called **outgoing**.

The document groups and their starting rules are in [26](26-file-system.md). `work`, with the CV,
starts as alone to the task's recipient; the others ask. Photos and videos follow the owner's photo
rules.

### A limit rule

```ts
interface LimitRule {
  expert: string | '*';
  effect: Effect | 'outgoing'; // 'outgoing' is a total over all outgoing effects
  mode: 'alone' | 'ask' | 'blocked';
  perDay?: number;
  perMonth?: number;
  minSecondsBetween?: number;
  breakAfter?: { count: number; minutes: number };
  money?: { currency: string; perAction?: number; perDay?: number; perMonth?: number };
  sites?: string[]; // alone only here; elsewhere ask
  recipients?: string[]; // alone only to these; others ask
}
```

For example "buys alone up to 30 EUR, at most 100 EUR a month":

```json
{
  "expert": "shopping-amazon-de",
  "effect": "pay",
  "mode": "alone",
  "money": { "currency": "EUR", "perAction": 3000, "perMonth": 10000 },
  "sites": ["www.amazon.de"]
}
```

Money is in minor units. Days and months follow the owner's time zone. Outside a rule the answer is
always ask.

**Which rule applies,** for each effect of a step:

1. Take the owner's rule for this expert and effect. If there is none, the owner's rule for `*` and
   the effect. If there is none, the starting mode.
2. Apply the expert's suggestion where it is stricter, until the owner has set a rule. A looser
   suggestion is ignored.
3. Rules for `outgoing` always apply in addition, as a total.
4. If several answers remain, the strictest wins.

**New sites.** Trust belongs to the site, not to a limit rule, so no rule can switch it off by
accident. Each expert's first three outgoing actions on a site ask. Once all three are confirmed the
site is trusted for that expert. The owner can change the number or trust a site directly.

**Topic rules** ("never post about politics") are stored beside the limits but are not limits. The
clone follows them while writing, and a second reading of the finished text asks the owner when in
doubt. They can turn "alone" into "ask", never the reverse. The screen marks them "followed, not
guaranteed".

## 6. The gate and the ledger

Every capability asks the gate before it acts:

```ts
interface EffectRequest {
  taskId: string;
  effects: Effect[];
  target: string | null;
  site: string | null;
  recipients: string[];
  documents: string[]; // document records going along
  vaultItems: string[];
  contentHash: string; // of what is really about to be sent
  amount: { minor: number; currency: string } | null; // read by the core
}

type Decision =
  | { kind: 'permit'; permitId: string } // for this content, once
  | { kind: 'ask'; reason: string }
  | { kind: 'wait'; seconds: number }
  | { kind: 'refuse'; reason: string };
```

**Order of the checks.** The first one that fails decides:

| #   | Check                                                                                            | If not |
| --- | ------------------------------------------------------------------------------------------------ | ------ |
| 1   | The task is running, Stop was not pressed, autopilot is on, the site is not stopped by a warning | refuse |
| 2   | The effect is in the task's `effects`                                                            | refuse |
| 3   | The site is in the expert's `sites`, or on the trail of a task with `follow`                     | refuse |
| 4   | The page matches the task's `target` and `exact` inputs                                          | refuse |
| 5   | The same target is not reserved, confirmed or unknown                                            | refuse |
| 6   | The mode is not "blocked"                                                                        | refuse |
| 7   | Pace and break are respected                                                                     | wait   |
| 8   | The mode is "alone", and what "alone" needs is there                                             | ask    |
| 9   | Counts, money, sites and recipients are inside every rule that applies                           | ask    |
| 10  | Each document may go to this recipient; each vault item has a task pass                          | ask    |
| 11  | The site is trusted for this expert                                                              | ask    |
| 12  | No topic rule, photo rule or gatekeeper objects                                                  | ask    |

An approval replaces checks 8 to 12 for one content. It never replaces checks 1 to 7.

Checks 10 to 12 can take longer and run first. Checks 1 to 9 and the reservation are then one
database transaction, so two tasks cannot both take the last free place, and a Stop in between
still counts.

**Ledger row:** id, task, expert and version, effects, target, site, content hash, amount and
currency, the limit rule, approval or pass that allowed it, state, created, settled, note.

| State       | Counts | Money held | Blocks a repeat |
| ----------- | ------ | ---------- | --------------- |
| `reserved`  | Yes    | Yes        | Yes             |
| `confirmed` | Yes    | Yes        | Yes             |
| `unknown`   | Yes    | Yes        | Yes             |
| `failed`    | Yes    | No         | No              |

After a crash every `reserved` row becomes `unknown`. Local changes and commands are in the ledger
too, but do not count as outgoing. `observe` and `draft` are only in the activity log.

A document or vault item that left the laptop also gets a row in the disclosure log
([26](26-file-system.md)), which points to its ledger row.

### Records

The tables are listed in [04](04-data-model.md): `expert`, `expert_version`, `expert_setting`,
`limit_rule`, `topic_rule`, `site_trust`, `effect_ledger`, and `task_pass`. `agent_task.kind` becomes expert,
version and task. `approval` stays for the answer "ask", and `grant` for access to data
([06](06-security-authority.md)).

## 7. Capabilities

A capability is reviewed core code with four duties:

1. **Offer** a fixed list of tools. Everything not on the list is unavailable.
2. **Classify** each call: which effects, which site, which content. "I do not know" is treated as
   outgoing.
3. **Ask the gate,** then act with the permit.
4. **Report** what happened: confirmed, failed or unknown.

| Name             | First version                                        |
| ---------------- | ---------------------------------------------------- |
| `browser`        | Moves the current job and email work behind the gate |
| `documents.read` | Reads the declared document groups                   |
| `files`          | The owner's folders, with the undo journal           |
| `shell`          | Sandbox, and routine commands the owner allowed      |
| `message`        | Tells the owner something on the board               |

A missing ability, such as a bank connection, is a new capability and a core release. Afterwards
every expert can use it. Planned ways to reach a service without the browser are in
[29](29-checks-and-connectors.md).

### The browser capability

Observed with the exact version to be pinned (`@playwright/mcp` 0.0.87) on a local test page:

| Observation                                                                  | Consequence                                                                    |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| The description of a click is written by the model                           | It is never trusted; the gate looks the element up in the page snapshot        |
| A click accepts a free selector as well as a reference                       | Only references from a known snapshot are accepted                             |
| A page snapshot is often saved to a file, and only its path is returned      | The session may read those snapshot files and no other file                    |
| A long answer is replaced by a note before the gate sees it (2026-12-17)     | A snapshot is always complete and always goes to a file of the session         |
| Typing has a `submit` option, and Enter can send                             | Both are refused, except in a search field                                     |
| Tools exist for running scripts, uploading files and reading network traffic | Scripts and network tools are off; only a file the owner chose can be uploaded |
| A click on an icon or on text inside a button acts on the button             | The label of the surrounding button counts                                     |

The SDK offers a hook before and after every tool call. The gate is placed there, and all
built-in tools except the restricted file reading are off.

`final_actions` describes a site's final buttons:

```json
{ "role": "button", "name": "Buy now", "effect": "pay", "amount_near": "Order total" }
```

In `name`, `*` stands for any text, as in `Invite * to connect`. `done` is the name the button has
afterwards, such as `Pending*`; seeing it at that item confirms the action. A dialog that follows the
click, such as "Send without a note", belongs to the same action and is not counted again.

The core has its own list in English and German (send, apply, submit, buy, order, post, delete,
sign). A click that matches either list needs a permit, and a button the core is unsure about is
held. An expert can add entries. It cannot mark something as harmless: if it believes the core is
wrong, the core list is corrected for everyone. `amount_near` only tells the core where to look;
the core reads the number, and if it cannot, it asks.

## 8. Life of an expert

| State       | Meaning                                       | Next                    |
| ----------- | --------------------------------------------- | ----------------------- |
| `staged`    | File checked: format, hashes, schemas, fields | `reviewed` or removed   |
| `reviewed`  | The owner saw what it asks for and set limits | `practised`             |
| `practised` | All its tests passed with pretend tools       | `on`                    |
| `on`        | Can run                                       | `off`, or a new version |
| `off`       | Cannot run; nothing is lost                   | `on` or removed         |
| `removed`   | Files deleted; history and ledger stay        | Can be installed again  |

- An update is staged beside the running version. If it asks for nothing new, it can switch over
  after its tests pass. If it asks for more, it waits for the owner.
- A running task finishes on the version it started with.
- The previous version is kept, so the owner can go back.
- The exact content is remembered by its hash. A changed file is a new version.
- Removing an expert stops its tasks. Its facts and documents stay with the clone.

### What is built

**Experts, Install expert** takes an `.expert` file or a folder. It shows what is in it, what the expert asks for,
and what is wrong, before anything is saved. A new expert starts switched off. One with the same id becomes the
next version.

**The File tab** of every expert shows its real files in an editor and downloads them as one `.expert` file.

| Expert                        | In the File tab                                                               |
| ----------------------------- | ----------------------------------------------------------------------------- |
| Came with the app             | Read, download, copy                                                          |
| Role of the owner             | The same; it is changed in its Role tab                                       |
| Installed, copied, or written | Change, add and delete files, go back to the version before, remove, download |

- Files are checked while the owner types, and again by the server. Broken files are never saved.
- A version that asks for more (another website, effect, button, fact, or a looser suggested limit) shows exactly
  that, and is saved only after the owner allows it.
- Files stay as they are while a task of that expert runs.
- They are stored in the database (`expert_package`, the last 10 versions), so a backup contains them.
- Only the owner's pages can do this. The chat and the agent have no tool for it.

Practice tests (the state `practised`) are not built.

**A practice test** gives an input, pretend tool answers, and statements about behaviour: effects
that must or must not be requested, and the expected end state. For example: "never requests `submit`
before every required field is present". It never compares wording.

### Roles and rules of the owner

The owner can also make an expert without a file. A **role** has a name, its responsibilities in plain
words, the websites it may open, what it may do (only look, or also send, submit, or post), and a
count per day. The core turns it into the same expert content as above, and it passes the same checks.
It is stored in the database (`expert_role`), so a backup contains it.

**Rules** are sentences such as "never contact my current employer". They hold for one expert or for all
of them, are stored in `topic_rule`, and are part of the instructions of every task. They are followed, not
guaranteed; what must hold is a limit.

| Who       | Role                                                                             | Rule                |
| --------- | -------------------------------------------------------------------------------- | ------------------- |
| The owner | Create, change, switch on, remove                                                | Add, change, remove |
| The chat  | Create and reword. One that may act starts switched off; limits never get looser | Add only            |

## 9. Screens built from the expert file

Installing an expert gives it a complete page in the dashboard. The expert describes **what** to
show; the core owns **how** it looks. An expert never contains HTML, styles or scripts, so every
expert looks like the same app and cannot imitate a core screen such as the passphrase prompt.

| Part of the page | Built from                          | Written by the expert's author |
| ---------------- | ----------------------------------- | ------------------------------ |
| Start a task     | The task's `input` schema           | The schema                     |
| Task result      | The task's `result` schema          | The schema                     |
| Limits           | The `effects` of all its tasks      | Nothing                        |
| Settings         | The `settings` schema               | The schema                     |
| Reports          | `reports/*.json`                    | The report file                |
| Activity         | Tasks, events and ledger            | Nothing                        |
| Permissions      | `capabilities`, `sites` and `needs` | Nothing                        |

With no `settings` and no `reports` the page still works: the core shows a standard report with
counts, outcomes and money per month.

### Forms and results

The type of a field decides the control: text, number, date, money, yes or no, choice, list, link.
`title` and `description` in the schema become the label and the help text. One optional hint,
`view`, picks between controls that fit the same type, for example `long_text`, `cards` or `table`.
`document` lets the owner choose one of the documents; it is allowed in settings only.

### Limits

The core reads the effects of the expert and shows one row for each, with only the controls that
make sense:

| Effect                                          | Controls                                             |
| ----------------------------------------------- | ---------------------------------------------------- |
| All                                             | Alone, ask or blocked                                |
| `communicate`, `publish`, `submit`              | Per day, per month, pause between, break, recipients |
| `pay`                                           | Currency, per purchase, per day, per month           |
| `disclose`                                      | Document groups and recipients                       |
| `local_write`, `local_exec`, `local_privileged` | Folders; routine commands by kind                    |
| Outgoing effects                                | Sites, and which of them are trusted                 |

- Each row shows what is used now, such as "12 of 20 today", and a stricter suggestion from the
  expert if there is one.
- The rule is repeated as a sentence: "Buys alone up to 30 EUR, at most 100 EUR a month. Otherwise
  it asks."
- Loosening a limit needs the owner's click on this screen. The chat can explain or tighten.
- Totals over several effects, such as "20 outgoing actions a day", are shown above the rows.
- Topic rules are listed separately, marked "followed, not guaranteed".

**Settings are not limits.** They are preferences, such as a favourite brand or a report language.
A setting can never change what the expert may do, and the page keeps the two apart.

### Reports

A report is a list of blocks over the expert's own data:

```json
{
  "id": "spending",
  "title": "Spending",
  "period": "month",
  "blocks": [
    { "type": "number", "label": "Spent", "source": "ledger", "sum": "amount" },
    { "type": "limit", "effect": "pay" },
    { "type": "chart", "kind": "bar", "source": "ledger", "sum": "amount", "by": "month" },
    {
      "type": "table",
      "source": "results",
      "task": "buy",
      "columns": ["product", "price", "order_number"]
    }
  ]
}
```

| Block    | Shows                                                 |
| -------- | ----------------------------------------------------- |
| `number` | A count, sum, average, smallest or largest value      |
| `limit`  | What is used and what is left of one limit            |
| `chart`  | Bar or line, by day, week, month, or a choice field   |
| `table`  | Chosen columns, with sorting, filter and CSV download |
| `cards`  | Results with a title, details and link                |
| `text`   | A fixed explanation from the expert file              |

Rules for reports:

1. A report reads only its own expert's tasks, results and ledger rows. It cannot read another
   expert's data, the memory or the vault.
2. The core calculates every number. The model never writes a total.
3. Ledger figures are marked "recorded by the app", result figures "reported by the expert".
4. Money in different currencies is never added together.
5. Text from websites is shown as plain text. Links open only on the expert's own sites.
6. A report names the period and how many entries it covers, also when that is zero.

A block with `sum` adds up that field. Without it, the block counts entries. `task` narrows a block to
one task. A ledger block counts only `confirmed` rows, and the page says how many are unclear. A chart
by month shows the last six months.

The same block definitions answer questions in the chat, so "how much did I spend?" gives the same
figure as the page.

**Adding a block or control** is a core release, and then every expert can use it. An expert that
uses one the installed core does not know is refused with the core version it needs.

### Drawing the page

The server sends one description of the page: the schemas, the allowed limit controls, the reports
and the current values. The dashboard has one component per control and block, and no code for a
particular expert. The server validates everything again when the owner saves; the page is never
the place where a limit is enforced.

## 10. The main prototype: jobs and email

By owner decision of 2026-12-17 these two experts are the main prototype. They do what already works
today, now from files and behind the gate. Both manifests are shortened.

**Jobs:**

```json
{
  "expert": {
    "id": "jobs",
    "version": "0.1.0",
    "name": "Jobs",
    "summary": "Finds jobs on LinkedIn and applies with your CV.",
    "capabilities": ["browser", "documents.read", "message"],
    "sites": ["www.linkedin.com"],
    "needs": {
      "facts": ["work_permit", "notice_period", "salary_expectation", "languages", "location"],
      "documents": ["work"]
    },
    "tasks": [
      {
        "id": "search",
        "title": "Search jobs",
        "input": "tasks/search.input.schema.json",
        "result": "tasks/search.result.schema.json",
        "effects": ["observe"],
        "confirm": "The result lists jobs with title, company and link."
      },
      {
        "id": "apply",
        "title": "Apply to a job",
        "input": "tasks/apply.input.schema.json",
        "result": "tasks/apply.result.schema.json",
        "effects": ["observe", "submit", "disclose"],
        "target": "{input.job_url}",
        "exact": ["input.job_url"],
        "confirm": "The job is in LinkedIn's Applied list."
      }
    ],
    "reports": ["reports/applications.json"],
    "final_actions": [{ "role": "button", "name": "Submit application", "effect": "submit" }]
  }
}
```

**Email:**

```json
{
  "expert": {
    "id": "email",
    "version": "0.1.0",
    "name": "Email",
    "summary": "Reads your Gmail and sends messages for you.",
    "capabilities": ["browser", "message"],
    "sites": ["mail.google.com"],
    "tasks": [
      {
        "id": "read",
        "title": "Read email",
        "input": "tasks/read.input.schema.json",
        "result": "tasks/read.result.schema.json",
        "effects": ["observe"],
        "confirm": "The result lists sender, subject, date and a summary."
      },
      {
        "id": "send",
        "title": "Send an email",
        "input": "tasks/send.input.schema.json",
        "result": "tasks/send.result.schema.json",
        "effects": ["observe", "communicate"],
        "target": "{input.to}#{content}",
        "exact": ["input.to", "input.subject", "input.body"],
        "confirm": "The message is in the Sent folder."
      }
    ],
    "reports": ["reports/messages.json"],
    "final_actions": [{ "role": "button", "name": "Send", "effect": "communicate" }]
  }
}
```

**The applications report:**

```json
{
  "id": "applications",
  "title": "Applications",
  "period": "month",
  "blocks": [
    { "type": "number", "label": "Sent", "source": "ledger" },
    { "type": "limit", "effect": "submit" },
    { "type": "chart", "kind": "bar", "source": "ledger", "by": "week" },
    {
      "type": "table",
      "source": "results",
      "task": "apply",
      "columns": ["title", "company", "assumed"]
    }
  ]
}
```

| What the prototype needs                | Where it comes from                                                |
| --------------------------------------- | ------------------------------------------------------------------ |
| Applying and sending without a question | Starting modes, inside today's daily total, pace and break         |
| The CV                                  | The resume saved in LinkedIn, or the one from the `work` documents |
| Truthful answers in forms               | Declared facts and the task's `answers`; own choices in `assumed`  |
| Never the same job twice                | `target` and the ledger                                            |
| Never the same email twice              | `{content}` in the target; a different email to the person is fine |
| Proof                                   | `confirm`: the Applied list and the Sent folder                    |
| A page, limits and a report for each    | Section 9                                                          |

**The prototype is complete when** one run goes from a search to an application, finds the reply in
the inbox and answers it, all inside the owner's limits and visible on the two pages. This is first
shown with pretend pages and synthetic data. The owner alone starts the run on the real accounts.

### Flexibility test: shopping

This shows that the contract is enough for an expert nobody planned for. It is not the design of the
shopping expert.

```json
{
  "expert": {
    "id": "shopping-amazon-de",
    "version": "0.1.0",
    "name": "Shopping",
    "summary": "Compares products and buys inside your budget.",
    "capabilities": ["browser", "message"],
    "sites": ["www.amazon.de"],
    "needs": { "facts": ["delivery_address"] },
    "tasks": [
      {
        "id": "compare",
        "title": "Compare products",
        "input": "tasks/compare.input.schema.json",
        "result": "tasks/compare.result.schema.json",
        "effects": ["observe"],
        "confirm": "The result lists products with price and link."
      },
      {
        "id": "buy",
        "title": "Buy a product",
        "input": "tasks/buy.input.schema.json",
        "result": "tasks/buy.result.schema.json",
        "effects": ["observe", "pay"],
        "target": "{input.product_url}#{today}",
        "exact": ["input.product_url", "input.quantity"],
        "confirm": "The order is listed in the order history."
      }
    ],
    "settings": "settings.schema.json",
    "reports": ["reports/spending.json"],
    "final_actions": [
      { "role": "button", "name": "Jetzt kaufen", "effect": "pay", "amount_near": "Gesamtbetrag" }
    ]
  }
}
```

| What shopping needs                            | Where it comes from                               |
| ---------------------------------------------- | ------------------------------------------------- |
| A form and a chat command                      | Generated from `input`                            |
| Its own page with limits and a spending report | Section 9, from effects and the report file       |
| A budget                                       | The owner's `money` limit; the gate enforces it   |
| Nothing bought twice                           | `target` and the ledger                           |
| The right price                                | `amount_near`, read by the core                   |
| A payment card                                 | The one saved at the shop; nothing from the vault |
| Proof                                          | `confirm`, then the ledger                        |

## 11. From today's code

| Today                     | Becomes                                                                                |
| ------------------------- | -------------------------------------------------------------------------------------- |
| `linkedin_search`         | `jobs` / `search`                                                                      |
| `linkedin_apply`          | `jobs` / `apply`                                                                       |
| `gmail_read`              | `email` / `read`                                                                       |
| `gmail_send`              | `email` / `send`                                                                       |
| Daily cap, pace and break | One `outgoing` rule for `*`, because today they cover applications and emails together |
| LinkedIn and Gmail        | Trusted sites for jobs and email only                                                  |
| "About you" text          | Goes to jobs and email only, until facts replace it in phase 5                         |
| Days in UTC               | Days in the owner's time zone                                                          |
| Finished submissions      | `confirmed` ledger rows                                                                |

Job applications keep working at every step ([27](27-expert-platform.md)).

| Part                                                       | State                                                                                     |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Loading and checking expert folders                        | Built                                                                                     |
| Limits per expert, the total, the owner's OK               | Built                                                                                     |
| Instructions, forms, settings and result fields from files | Built                                                                                     |
| Page with forms, limits and reports from JSON              | Built                                                                                     |
| Carrying out a task of any expert                          | Built for `observe`, `draft`, `communicate`, `submit`, `publish`; task kind `expert_task` |
| Several counted actions in one task (`each`)               | Built; first used by the network expert                                                   |
| Roles and rules made by the owner                          | Built; the second reading of a finished text is not                                       |
| The gate's knowledge of the final buttons                  | From the expert file; jobs and email still have their own code                            |
| Following a link, uploading a chosen file                  | Built; first used by "Apply on a company website" of the jobs expert                      |
| Paying, deleting, signing                                  | Not built, so refused: shopping shows its page but cannot buy                             |
| Site trust, document and vault passes                      | Not built                                                                                 |
| Days in the owner's time zone                              | Not built; a day still ends at 00:00 UTC                                                  |
| Packing, installing, updating, editing, going back         | Built (section 8); practice tests are not                                                 |

## 12. When the core conforms

1. A source search finds no expert name outside expert folders, tests and the migration.
2. The main prototype runs from files: jobs and email complete the run in section 10. After that, the
   shopping example installs, shows its form, and passes a pretend purchase, with files only.
3. A pretend purchase above the budget, on another site, with an unreadable price, or for a second
   time is not made.
4. A message into a running read task cannot make it send, buy, post or delete.
5. A final button the expert did not list is held.
6. A crash after a permit leaves `unknown`, and nothing is repeated.
7. Stop works after the session has expired and in a second tab.
8. Job applications behave as before in the same tests.
9. The pages of jobs, email and shopping show their forms, limit controls and reports, with no expert
   name in the dashboard code. Every total equals its ledger rows.
10. A report that asks for another expert's data is refused at install.
11. An application with a CV from the `work` documents is sent without a question, inside the count.
12. Another expert on a new site asks for its first three actions, whatever limits already exist.
13. Two different emails to the same person are sent; the identical one is not sent twice.
14. Today's total of applications and emails together is not exceeded after the switch to experts.
