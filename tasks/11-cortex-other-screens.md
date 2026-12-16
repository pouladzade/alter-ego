# Task 11: apply the Cortex design to every other screen

Source of truth: `design/cortex/` (`screens.md` table and wireframes,
`components.md`, `tokens.css`, `ux-notes.md`) and the finished board
(`apps/web/src/components/AgentView.tsx`, `styles/cortex.css`) as the style
reference. Presentation and markup only: no API, schema, behavior or dependency
changes, and keep every existing test passing (adjust tests only for changed markup).

## Fix first

At 360 px the command rail clips on the right ("Agent idle" and the Start button
are cut off). Make the mobile rail fit: row 1 menu + wordmark + short agent state,
row 2 autopilot switch + Start/Stop, nothing wider than the viewport.

## Screens to convert

Chat, Memory, Documents, Cases, Approvals, Grants, Activity, Mail & Jobs
(restyle only), Settings, sign-in, first-launch setup, and the task detail drawer.
For each: use `.panel`, `.btn`, `.chip`, `.field`, `.tab`, table and empty-state
styles from `cortex.css` (move shared pieces into a common stylesheet instead of
copying), display-font sentence-case headings, tokens only (no raw colors), and
the empty, loading and error texts from `screens.md`. Remove the legacy
compatibility aliases from `styles.css` and `agent.css` once nothing uses them,
and delete dead CSS. Sign-in and first launch show the wordmark and the mark and
no private data. Settings gets the theme and high-contrast controls (reuse the
existing `ThemeControl`/`useTheme`) in a "Display" section. The task detail drawer
keeps "Answers the agent chose itself" before technical logs and gets the warning
treatment from `components.md` section 8 and the error block from section 13.

## Check at the end

Build, run on a temp `ALTER_EGO_DATA_DIR`, and look at every screen at 1440 and
360 px in light, dark and high contrast; no horizontal scrolling, visible focus on
every control. If you cannot run a browser, say so and list what you could not see.

## Done when

`pnpm check` and `pnpm smoke` pass. One commit:
`feat(web): apply the Cortex design to the remaining screens`.
