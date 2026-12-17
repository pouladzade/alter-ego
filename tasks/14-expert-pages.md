# Task 14: expert pages built from JSON

Board items: the dashboard half of "Experts load from files…" and "Limits, settings and reports pages
are built from JSON". Contract: `packages/shared/src/expert.ts`. Rules: docs/28 section 9. Design:
`design/cortex/cortex-prototype.html` (open Experts), `components.md`, `styles/tokens.css`. The server
half is built at the same time in task 13, whose route table you code against.

## You own

`apps/web/src/experts/` with its own stylesheet imported there, and `apps/web/src/api/experts.ts`.
Not `App.tsx`, `sections.ts`, the rail, shared styles, `apps/api` or `packages`. `ExpertsView` is
already exported; task 12 places it. Until then, render it in a throwaway page outside the commit.

## Build

1. List: one card per expert with state, what runs, what waits, what is unclear.
2. Page with tabs: Start, Results, Limits, Settings, Reports, Permissions, Activity. Keep expert and
   tab in the hash as `#/experts/<id>/<tab>`. Leave out a tab that has nothing to show.
3. **One component per control and per block**, chosen by field type and `view`: text, long text,
   number, date, money, yes or no, choice, list, link, table, cards; number, limit, chart, table,
   cards, text. An unknown type shows a plain "not supported by this version" line, never a crash.
4. Start: form from the task's schema, checked through `/check` after a pause in typing, with the
   sentence of the core beside the button. Results: the task's result schema decides the display.
5. Limits: only the controls in `controls`, usage such as "12 of 20 today", the sentence of the
   server after saving, a stricter suggestion when there is one, and totals above the rows. Make
   clear that the total covers all experts. Loosening asks for one confirming click with the old and
   new value; tightening does not. Settings are visibly a separate thing.
6. Reports: month picker, entries covered, "recorded by the app" or "reported by the expert", unclear
   entries. Charts are plain SVG with readable axis labels, a tooltip on hover and focus, and a table
   view; one series uses one colour from the tokens. Tables sort, filter and download CSV; guard the
   CSV against formulas (`=`, `+`, `-`, `@` at the start of text).
7. Money is in minor units: format and parse with the currency's real number of decimals, never with
   floating-point arithmetic on the stored value.
8. Text from experts and websites is plain text. A link opens only when it is https on one of the
   expert's `sites`, with `rel="noreferrer"`; otherwise it is text.
9. Every page has loading, empty and error states.

**No expert name in this code.** Not jobs, not email, not shopping; only in test data.

## Done when

- Tests cover choosing controls, form values in and out, money, links, CSV, loosening against
  tightening, and the report figures shown. Test data comes from the real files in `experts/` and
  `apps/api/test/fixtures/experts/shopping`.
- All tabs of all three experts viewed with made-up data at 1440 and 360 px in light, dark and high
  contrast: no sideways page scrolling, visible focus, labels on every control, no console errors.
- `pnpm check` passes.

Commit: `feat(web): build expert pages from their files`.
