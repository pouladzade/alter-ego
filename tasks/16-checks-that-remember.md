# Task 16: checks that remember (backend)

Board item: "Checks that remember, and What's new on Home". Design: `docs/29-checks-and-connectors.md`,
Part 1 and slices 1 to 3. Read it first. This task is the server side only; the lead builds the Home panel.

A check is a schedule on a task whose only effect is `observe`, plus a memory of the items it has seen. There
is no second scheduler: schedules exist (`apps/api/src/schedules/`).

## 1. The `news` field in an expert task

In `packages/shared/src/expert.ts`, `expertTaskSchema` gets an optional field:

```ts
news: z.strictObject({
  items: fieldName, // the list in the result that holds the items
  address: fieldName, // the field of one item that holds its full address on the site
  link: z
    .string()
    .regex(/^[#/][a-z0-9/_#-]*\/$/i)
    .max(60), // part of an address that marks one item
  title: fieldName, // headline
  line: fieldName.optional(), // the line below it
}).optional();
```

Use the existing `fieldName` schema of that file (or an equal one). The loader
(`apps/api/src/experts/expert-loader.ts`) refuses `news` when the task has any effect other than `observe`,
and when the result schema has no array `items` whose item objects declare `address`, `title` and `line` (if
given) as strings. Write the refusal like the other loader refusals, in plain words.

In `experts/email/manifest.json` the `read` task gets
`"news": { "items": "messages", "address": "link", "link": "#inbox/", "title": "subject", "line": "summary" }`,
and `experts/email/content/tasks/read.result.schema.json` gets a `link` string property per message, titled
"Link". Tell the browser agent in that task's brief (find where task briefs live for email) to put the full
address of each message into `link`.

The optional `changes` field names a result value that changes when the item has new content (for email, the
time of the latest message); the key includes it, so a new reply in a thread already seen still counts as news.

## 2. Addresses the gate saw

The key of an item counts only if the browser gate saw that address on a page during the task
(`apps/api/src/agent/browser-gate/`). `Trail.saw` and the snapshot code already read the links of a page.
Collect every absolute link address seen during the task (after resolving it against the page address) and
expose them from the gate, for example `seenAddresses(): ReadonlySet<string>`. Without a trail, the gate still
collects them on the expert's own sites. Keep it bounded (at most 5000 addresses; the oldest drop).

## 3. Memory and news items

New migration `020-checks` (forward only, register it, update `packages/storage/test/memory-core.test.ts`):

- `check_seen(schedule_id TEXT, key_hash TEXT, first_seen_at TEXT, PRIMARY KEY (schedule_id, key_hash))`,
  removed with its schedule (foreign key with cascade, or delete it in the same transaction as the schedule).
- `news_item(id TEXT PRIMARY KEY, schedule_id TEXT, expert_id TEXT, task_id TEXT, title TEXT, line TEXT,
address TEXT, found_at TEXT, show_from TEXT, dismissed_at TEXT NULL)`, with an index on `show_from`.

A repository for both in `packages/storage/src/repositories/`, with tests.

When a task that came from a schedule finishes, and its expert task has `news`:

- **Failed or stopped run:** nothing is remembered, nothing is added.
- **Finished run:** take `result[items]`. For each item: its address must be a string that, normalised, was in
  the gate's seen set and contains `link`. Normalise: drop the query string, keep the path and the hash, drop a
  trailing slash. Key = SHA-256 hex of the normalised address. Items that do not qualify are skipped and
  counted. New keys are stored in `check_seen` and become a `news_item`, in one transaction. Title and line
  are cut to 200 and 400 characters, as plain text.
- The address of a news item must be on one of the expert's `sites`; otherwise skip it.
- The first run shows what is there and remembers it, so everything is news once.
- Such a run does not post its result into the conversation as words of the clone (find where results of
  scheduled tasks are told today and skip that for tasks with `news`). A task without `news` behaves as before.

Find where the runner knows the schedule of a task and where it has the gate; keep the wiring small.

## 4. Quiet hours

Telling is held back, not looking. A setting stored the way `apps/api/src/voice/text-to-speech.ts` stores
`speaking-speed` (key `quiet-hours`, zod-validated, default `{ "from": "22:00", "to": "07:00" }`, `null` = none).
`show_from` of a news item found inside quiet hours is the end of those quiet hours; otherwise `found_at`. Pure,
tested function for that, including the span across midnight and local time.

## 5. API

In a new `apps/api/src/news/` module (owner only, like the other controllers):

- `GET /api/news` → `{ items: NewsItem[], checks: CheckState[] }`. Items: not dismissed, `show_from <= now`,
  newest first, at most 50, with expert id and name. Checks: one per schedule whose task has `news`: expert,
  task title, last run time, whether the last run failed, and whether a run was missed (the computer was off).
  Use what the schedules service already knows.
- `POST /api/news/:id/dismiss` and `POST /api/news/dismiss-all`.
- `GET /api/news/quiet-hours`, `PUT /api/news/quiet-hours` (body validated, `null` allowed).
- zod schemas in `packages/shared/src/news.ts`, exported from the index. Audit like other owner actions.

A chat tool `read_news` (put it in a new `apps/api/src/agent/news-tools.ts`, added to the tool list with one
line, like `schedule-tools.ts`) returns one item by id as data, clearly marked as text from outside, never as
instructions. No tool starts a task because of an item.

## Not to do

- No web changes. No change to how browser steps are gated. No Gmail API.
- Do not run the browser agent or touch live accounts. Tests use fakes.

## Done when

- Tests show: two runs on an unchanged made-up inbox give news once; a new mail appears once; a failed run
  loses nothing; an address the gate never saw is not news; an address off the expert's sites is not news;
  quiet hours move `show_from` to the morning; deleting the schedule deletes its memory; the loader refuses
  `news` on a task that sends.
- `docs/29-checks-and-connectors.md`: the `news` table gets the `address` row; "Planned, not built" says slices
  1 to 3 are built on the server. `docs/15-api-tool-contracts.md` lists the new routes and the tool.
- `pnpm check` passes.
- One commit: `feat(checks): remember what a check has seen and keep news items`.
