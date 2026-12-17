# Task 12: the animated core and the new navigation

Board item: "The animated core runs in the real app". Design: `design/cortex/components.md`
section 1 (state table), `ux-notes.md`, and the working reference
`design/cortex/cortex-prototype.html`. The design is decided; do not invent another one.

## You own

`apps/web/src/App.tsx`, `sections.ts`, `components/{CommandRail,AgentView,CortexField}.tsx`,
`components/cortex*.ts`, `styles/cortex.css`, and new files under `apps/web/src/core/`.
Not `apps/web/src/experts/`, not `apps/api`, not `packages`.

## Build

1. `apps/web/src/core/LivingCore.tsx` with its drawing code in a plain TypeScript module: the fluid
   WebGL sphere of the prototype inside the existing 96-point mesh. Hand-written WebGL, no new
   dependency. Two sizes: large on the board, small in the header of every other page.
2. States: ready, listening, thinking, working, speaking, needs you, problem, not connected. One pure,
   tested function derives the state from what the app already knows (runner status, events, pending
   approvals, tasks with an unclear result, voice). Extend `cortexState.ts`; keep its rule that an
   unknown tool lights nothing. Never show a state that has no real cause. If the app cannot know a
   state yet, leave it out and say so in your note. The state is always also written as text.
3. While the owner's microphone is on, or a reply is read aloud, the waves follow the real level
   where the existing voice code gives access to the audio. Do not open the microphone for this.
4. Fallbacks: reduced motion shows one still frame per state; high contrast, no WebGL or a lost
   context shows the mesh only. Stop drawing when the page is hidden or the core is not visible.
   Release the context on unmount, also under React strict mode. Cap the pixel ratio at 2.
5. Navigation with five areas. Every existing screen stays reachable with its own heading:

   | Area      | Screens                                     |
   | --------- | ------------------------------------------- |
   | Work      | Agent board (start page), Chat, Mail & Jobs |
   | Experts   | `ExpertsView`                               |
   | Knowledge | Memory, Documents, Cases                    |
   | Control   | Grants, Activity, Settings                  |
   | Needs you | Approvals                                   |

   The orbit around the core shows the five areas. "Needs you" shows a count only from real data.
   An area with several screens has a second row of links. Put area and screen in `location.hash`,
   so reload and Back work; leave everything behind `#/experts` to `ExpertsView`. The pathway of a
   tool call points at the area that contains the tool's screen.

6. Remove code and CSS that this replaces. Start, Stop and autopilot stay on every page.

## Done when

- Tests cover the state function and the hash routing, including unknown hashes.
- Viewed at 1440 and 360 px in light, dark and high contrast, and with reduced motion: no sideways
  scrolling, visible focus, no console errors, no horizontal clipping of the rail.
- `pnpm check` and `pnpm smoke` pass.

Commit: `feat(web): add the living core and the five areas`.
