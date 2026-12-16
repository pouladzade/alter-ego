# Task 03: Agent board live timeline and chat panel

Depends on task 02. Read `_rules.md` first. Read
`apps/web/src/components/AgentView.tsx` and `agent.css` fully before editing
and keep their look (flight-strip style: navy, orange, green, red; condensed
display font; mono labels). Scoped class prefix `.ag-`.

## Goal

Add a "Live" panel to the Agent board: a timeline of what the agent is doing
(with errors clearly visible) and a chat box to talk to it.

## Do

1. New component `apps/web/src/components/AgentLive.tsx` (plus styles appended
   to `agent.css`), rendered by `AgentView.tsx` beside or under the "Working
   now" bay. Keep `AgentView.tsx` changes small.
2. Data: `EventSource('/api/agent/events/stream')` for live events. On open
   error, fall back to polling `fetchAgentEvents(lastId)` every 2 s. Keep at most
   500 events in memory (drop the oldest). Put the stream/fallback logic in a
   hook `useAgentEvents()` in `apps/web/src/components/useAgentEvents.ts` so it is
   testable. Close the EventSource on unmount.
3. Timeline rows by `type`:
   - `owner`: right aligned, orange. `assistant`: left, navy.
   - `tool`: compact mono line `tool name` with input shown collapsed (click to
     expand the `data` JSON).
   - `tool_result`: indented, muted, summary only, expandable details.
   - `status`: centered small caps divider.
   - `error`: red block, full text, never collapsed. A red count badge in the
     panel header shows errors in the visible window.
     Auto-scroll to the newest row unless the owner scrolled up; show a "Jump to
     latest" button then. Filter chips: All, Errors only.
4. Chat box at the bottom: multi-line textarea, Enter sends, Shift+Enter new
   line, Send button disabled while empty or sending. Calls `sendAgentChat`.
   On failure show the error text under the box, keep the typed text.
5. Empty state: "Nothing yet. When the agent starts, every step shows up here."
   Plain wording, no emojis. Buttons and errors use plain verbs.
6. Accessibility: the timeline is `role="log"` with `aria-live="polite"`,
   buttons have labels, visible keyboard focus, respect
   `prefers-reduced-motion`. Works down to a 360 px wide screen.

## Tests

Vitest tests (see `apps/web/src/api/*.test.ts` for style; add
`@testing-library/react` only if already a dependency, otherwise test the hook
logic and pure helpers like `trimEvents` and `isNearBottom` as plain functions):
trimming to 500, fallback to polling when `EventSource` errors, ordering, error
count.

## Done when

`pnpm check` passes. Also run the web app (`pnpm --filter @alter-ego/web dev`)
and look at it in a browser at 1280 px and 360 px wide; say in your note that you
did, and what you saw.
