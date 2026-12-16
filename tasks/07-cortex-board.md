# Task 07: Cortex board, command rail and orbit navigation

Branch: `feat/browser-agent-board`. Run after task 06 is committed.

Source of truth: `design/cortex/components.md` (sections 1, 3 to 7, 10),
`screens.md` (Agent board) and `ux-notes.md`. Read them first. Tokens, icons and
theming already exist from task 06; use them, add no raw colors.

## Do

1. **Command rail** (persistent header on every authenticated view): wordmark,
   agent state text, autopilot switch with explicit On/Off label, Start/Stop
   button. Stop never asks for confirmation and stays visible while a task runs.
   Use the real runner status and settings endpoints already used by
   `AgentView.tsx`. Pending and error copy exactly as in components.md section 4.
2. **CortexField component** (`components/CortexField.tsx`): inline SVG built as
   in components.md section 1 (96-vertex Fibonacci sphere, projection, three
   nearest neighbours, rear edges first, rings, halo). Geometry is computed by a
   pure function in `cortexGeometry.ts` with unit tests (vertex count, all
   points inside the radius, deterministic output, every vertex has edges).
3. **Real-event states only.** A pure reducer `cortexState.ts` turns the agent
   events from `useAgentEvents` and the runner status into one of: idle,
   running, tool-call (with a target domain), tool-result, error (with domain),
   stopping, disconnected. Map tool names to domains with a small table; unknown
   tools light no pathway. Never animate anything that has no event behind it.
   Unit-test the reducer, including "no events means no pathway".
4. **Orbit destinations**: Memory, Documents, Cases, Mail & Jobs, Approvals,
   Grants, Activity, Chat as real `<a>`/router links (44px minimum target, icon
   plus text label) positioned around the sphere, plus the independent
   keyboard menu in the rail. Two columns below 960px. Reuse the app's existing
   view switching; do not invent routes.
5. **Board layout**: sphere with state text and "Working now" block, Live panel
   at the right (existing `AgentLive`), capacity meter ("3 of 20 applications
   sent", next allowed, break), queue and finished lists as task strips with
   status chips, add-to-queue tabs, About you and Limits collapsible. Follow
   the 1440px and 360px layouts in screens.md. Keep all existing behavior,
   handlers and tests; adjust tests only for changed markup.
6. **Motion**: pathway animation uses `--duration-event`; reduced motion and
   high contrast behave as components.md says (no mesh, no halo in high
   contrast).

7. **Mail & Jobs view** (the old OAuth screen was removed in task 05): a new
   `MailJobsView` for the orbit destination, as in `screens.md` ("Mail & Jobs"
   row). It shows only what the browser agent actually retrieved: read the
   `result`/`details` of finished `gmail_read` and `linkedin_search` tasks that
   the existing task API already returns (inspect `apps/web/src/components/taskDetail.ts`
   for how results are parsed and reuse it). Tabs Mail / Jobs, search box over the
   loaded records, selected item panel, and "Queue send" / "Queue search" actions
   that open the existing add-to-queue form on the board. No new API routes. Empty
   text: "No mail/jobs retrieved yet." Add a pure, tested function that turns tasks
   into display records.

## Do not

- No API, schema or migration changes. No fake or demo activity.
- Do not remove the task detail drawer; restyle it with the new tokens and keep
  "Answers the agent chose itself" before technical logs.
- No `any`, no `!`, no `eslint-disable`; no new dependencies.

## Done when

- `pnpm check` and `pnpm smoke` pass.
- Final note lists exactly what you could not verify visually.
- One commit: `feat(web): add the Cortex field, command rail and orbit navigation`.

## Visual reference

`design/cortex/board-prototype.html` is a working HTML prototype of this board
(open it in a browser; it has light, dark, high-contrast and agent-state
previews). Match its structure, spacing, orbit link positions (percentages of the
800x520 viewBox) and states. Port `generateCortexGeometry` from it to
`cortexGeometry.ts` in TypeScript (keep the algorithm and constants, make it pure
and typed). Brand assets: `design/cortex/wordmark.svg` (command rail, sign-in),
`mark.svg` (compact nav) and `favicon.svg` (copy to `apps/web/public/` and link in
`index.html`). Remove the "Preview only" bar; it is not part of the product.
