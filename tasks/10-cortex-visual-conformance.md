# Task 10: make the real board match the Cortex prototype

Branch: the one you were given. Source of truth for how it must look:
`design/cortex/board-prototype.html` (open it; compare side by side with the app
running from `pnpm build` and `node apps/api/dist/main.js` on a temp
`ALTER_EGO_DATA_DIR`, first-launch setup creates a passphrase). Also
`design/cortex/components.md` and `screens.md`. Task 07 built the structure; the
look still mixes in the old "flight strip" styling. Fix only presentation and
markup placement. No API, schema, behavior or dependency changes.

## Defects seen in screenshots (1440 and 360 px, light and dark)

1. **Duplicate navigation.** The old left sidebar (Agent, Chat, Memory, ...) is
   still shown next to the orbit links and the rail Menu. The prototype has no
   sidebar: navigation is the orbit links plus the keyboard Menu in the rail.
   Remove the sidebar (and its layout gutter) on every width. The Menu must list
   every view including Settings and Mail & Jobs.
2. **Old styling bleeds in.** Remove the legacy look from the board: dashed
   "Working now" box, uppercase letter-spaced mono panel headings ("LIVE",
   "TODAY", "QUEUE", "FINISHED", "ADD TO QUEUE", "WORKING NOW"), the uppercase
   "START" button, the boxed capacity cells. Use the prototype's panels
   (`--surface-raised`, `--border-subtle`, `--radius-lg`), `h2` in the display
   font, sentence case, and the prototype's button, chip, tab and field styles.
3. **Capacity meter.** Replace the row of empty boxes with the prototype's
   number plus progress bar (`role="progressbar"`), "Next allowed" and "Break in"
   lines, and the cap and break states from components.md section 10.
4. **Core readout.** The "Agent idle" heading overlaps the Memory orbit link at
   1440 px. Place the readout below the sphere like the prototype
   (`.core-readout`), and remove the extra "Agent board" heading inside the core
   (keep one visually hidden `h1`).
5. **Command rail at 360 px.** The wordmark is covered by the autopilot switch and
   the Start button wraps. Use the prototype's mobile rail: row 1 menu + wordmark
   - agent state, row 2 autopilot switch + Start/Stop. The old top tab strip
     (Agent, Chat, Memory ...) must not appear on mobile.
6. **Order at 360 px.** Match the prototype: Working now, Today, core with the
   two-column orbit links, Live, Queue/Finished, Add to queue, About you, Limits.
   Queue and Finished must be one panel with strips and status chips, not loose
   text. Their empty texts follow screens.md.
7. **Icons in the old nav** sit above the labels; they disappear with the
   sidebar, but check every remaining `Icon` use is inline with its label.
8. **Wordmark color.** Use `currentColor` from the theme text color in the rail
   (it renders saturated blue in light mode now); the prototype uses the text
   color.
9. Check light, dark and high contrast (set `data-theme` and `data-contrast` on
   `<html>`) at 1440 and 360 px, keyboard focus visible on every control, and no
   horizontal scrolling at 360 px.

## Done when

`pnpm check` and `pnpm smoke` pass, nothing in `board` markup still uses the old
heading or dashed-box classes, and your final note lists each numbered defect
with how you fixed it. One commit:
`fix(web): align the board with the Cortex prototype`.
