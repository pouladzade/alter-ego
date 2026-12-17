# Task 13: experts load from files

Board items: "Experts load from files and their forms are built from them" and the server half of
"Limits, settings and reports pages are built from JSON". Contract: `packages/shared/src/expert.ts`.
Rules: [docs/28](../docs/28-expert-specification.md) sections 2, 3, 5, 8, 9 and 11. Where this task
and docs/28 differ, this task wins for now.

## You own

`apps/api/src/experts/` (new), its module registration in `app.module.ts`, migration 015 and new
repositories in `packages/storage`, `experts/`, `apps/api/test/fixtures/experts/`, new tests.
Not the gate, not `AgentService`, not the runner, not the prompts, not `apps/web`. If you need a
change in `packages/shared/src/expert.ts`, do not make it; describe it in your note.

## Build

1. **Loader.** Reads an expert folder (`manifest.json` plus `content/`): container fields, strict
   schemas, every named file present, no path or symbolic link leaving the folder, size limits (1 MB
   per file, 10 MB in all), `instructions.md` present. Also check what one schema cannot: unique
   task and report ids; `exact`, `target` and report `task`, `columns`, `heading`, `details`, `link`
   and `by` name things that exist; `sum` and the like name a number. One readable message per
   problem. A bad expert is listed in the log and skipped; the app still starts.
2. **Built-in experts** `experts/jobs` and `experts/email` are loaded at start. Find the folder in a
   way that works from source and from the build. Write their `content/instructions.md` from what
   today's prompts already say; nothing reads them yet.
3. **Storage**, migration 015: expert (id, on), expert version (content hash), settings, limit rules.
   Seed one rule `*` / `outgoing` from the limits stored today, so the numbers stay the same. Built-in
   experts start on.
4. **One mapping file** between expert tasks and the four task kinds (docs/28 section 11), in both
   directions. It is the only code that may name an expert.
5. **Limit evaluator**: a pure function from rules, starting modes, suggestions and usage to
   `alone`, `ask`, `wait` or `refuse` with a plain sentence. Exactly the rules of docs/28 section 5:
   what "alone" needs, strictest wins, `outgoing` in addition, money never added across currencies,
   missing means ask. Do not connect it to the gate; the lead does that.
6. **Reports** computed by the core from ledger rows and task results of that expert only. Ledger
   blocks count confirmed rows; `unclear` is reported apart. Follow the six report rules in section 9.
   Without report files, a standard report.
7. **Routes** under `/api/experts`, with the same sign-in and CSRF protection as the other routes:

   | Route                         | Does                                                           |
   | ----------------------------- | -------------------------------------------------------------- |
   | `GET /`                       | `ExpertSummary[]`                                              |
   | `GET /:id`                    | `ExpertPage`                                                   |
   | `PATCH /:id`                  | Switch on or off; off refuses new starts                       |
   | `PUT /:id/settings`           | Validate against the schema, save, return `ExpertPage`         |
   | `PUT /:id/limits/:effect`     | Body `LimitValues`. Save the owner's rule, return `ExpertPage` |
   | `DELETE /:id/limits/:effect`  | Back to the start, return `ExpertPage`                         |
   | `POST /:id/tasks/:task/check` | `TaskCheck`, changes nothing                                   |
   | `POST /:id/tasks/:task`       | Validate, map, queue through the existing `AgentService`       |
   | `GET /:id/tasks`              | The expert's tasks, newest first, existing task shape          |
   | `GET /:id/reports/:report`    | `ReportData`, query `month=YYYY-MM`                            |

   Refuse a limit control the effect does not have. `commit` can never be alone. The row `outgoing`
   edits the rule for `*`, because it is one total over all experts. Audit every change of a limit,
   a setting or the switch.

## Done when

- The shopping fixture loads, shows its page description and its report, with files only. Its tasks
  cannot be started: no capability runs them yet, and the answer says so.
- Tests cover a good and a broken expert, every limit rule, reports against hand-counted rows, the
  routes, and an expert that asks for another expert's data.
- Queueing through `/api/experts` creates exactly the same task as today's route.
- `pnpm check` and `pnpm smoke` pass.

Commit: `feat: load experts from files`.
