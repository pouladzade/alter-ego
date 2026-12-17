# components.md — Cortex

## 1. Cortex field

The central neural sphere is the visual identity.

**Direction of 2026-12-17 (owner): a living core, animated like Siri.** `cortex-prototype.html` is the reference. A fluid sphere (WebGL) sits inside the existing 96-point mesh. The list under "Behavior" still names the events; the table says how the living core shows them. The static SVG stays as the fallback.

| State | Shown when | Motion |
|---|---|---|
| Ready | Connected, nothing to do | Slow breathing, dim |
| Listening | Microphone on | Waves follow the real voice level, cyan first |
| Thinking | The model is working | Fast swirl, sparks along the mesh |
| Working | A tool call runs | Steady flow, a pulse travels to the area in use |
| Speaking | A reply is read aloud | Waves follow the spoken voice, violet first |
| Needs you | Something waits for the owner | Slow, amber |
| Problem | A task failed | Slow, red |
| Not connected | No runtime | Grey, still |

- A small core sits in the header of every page and in every question only the core may ask.
- The state always comes from a real event and is also written as text.
- Reduced motion: one still frame per state. High contrast: mesh only. No WebGL: mesh only.

- Inline SVG, viewBox 0 0 800 520. Center (400,260), radius 136.
- 96 vertices on a Fibonacci sphere, rotated 18 degrees around Y and 12 around X, projected orthographically.
- Connect each vertex to its three nearest neighbors. Draw rear edges before front edges.
- Three offset rings at radii 136, 145 and 157. Domain pathways extend to the destination controls.
- The core halo is the only permitted decorative glow.
- The geometry is abstract, not a visualization of model neurons or hidden reasoning.

Orbit destinations: five areas in the new navigation (Work, Experts, Knowledge, Control, Needs you). Until it is built: Memory, Documents, Cases, Mail & Jobs, Approvals, Grants, Activity, Chat.

Destination buttons are real HTML links positioned over the decorative SVG: icon, text label, optional actual status, minimum 44px target. There is also an independent keyboard-accessible navigation menu. On mobile they reflow to two-column links.

Behavior:

- Idle: static sphere, "Agent idle".
- Running: violet perimeter, current task and step.
- Tool call: cyan pathway toward the relevant domain.
- Tool result: brief return trace to the core.
- Error: persistent marker on the affected domain.
- Stopping: "Stop requested"; no false idle state.
- Disconnected: "Agent state unavailable".

Each animated pathway represents an actual runtime event. Never synthesize fake agent activity. Animation uses duration-event (360ms). Reduced motion: static state transitions. High contrast: remove mesh and halo, retain meaning.

## 2. Shared interactive states

Default: stable geometry and explicit label. Hover: surface-hover. Focus: focus-ring with focus-offset. Active: surface-active. Disabled: text-muted and a visible reason. Loading: preserve dimensions, identify the pending action. Error: inline message explaining recovery. Static components have no artificial hover states.

## 3. Button

Optional icon + verb label. Height control, padding space-3, gap space-2, radius-sm. Primary: accent / on-accent. Secondary: surface-raised / border. Quiet: transparent / text. Destructive: danger / on-danger. Icon-only buttons need an accessible name. Examples: Add to queue, Save profile, Run again, Stop. Stop never requires confirmation.

## 4. Autopilot and execution controls

Persistent command rail: wordmark | agent state | autopilot switch | Start/Stop. Switch is switch-w x switch-h with a label, thumb position and explicit On or Off. Do not confuse enabled scheduling with active execution.

Pending: "Turning off..." / "Stop requested." Error: "Autopilot could not be changed. Last confirmed: On." Working now: task kind, target, confirmed current step, timing.

## 5. Status chips and task strips

Chip: 24px minimum height, space-1 / space-2 padding, text-xs, state-\* foreground on the matching background. Queued = queue icon, Running = running, Succeeded = success, Failed = failed, Cancelled = cancelled.

Task strip: strip-min minimum height, space-3 padding, kind icon, target, status, timestamp or outcome. One native button opens the detail. Task state and external outcome stay separate: "Failed · Submission unknown".

## 6. Timeline

Timestamp, actor, event icon, summary, disclosure. row-min height, space-2 / space-3 padding, timestamp in mono text-xs, summary text-base.

You = profile icon (owner message). Assistant = chat (reply). Agent = tool (tool call). Agent = result (tool result). System = activity (status). Error = error (failure and recovery).

Errors always expose the summary. Raw payloads are expandable, inert and redacted. Preserve scroll position during new events; show "Jump to latest" when needed. All / Errors only keeps the actual error count. The composer preserves the draft on error.

## 7. Drawer

Desktop: nonmodal, drawer-w, shadow-overlay. Mobile: full-screen detail beneath the command rail. Padding space-6 desktop, space-3 mobile. Close button, scrollable content, persistent Run again. Restore focus to the originating task. Global Stop remains available. Run again queues a new task; disable it when the external outcome is unresolved.

## 8. Tables and result cards

Table: row-min height, space-2 / space-3 cell padding, header text-sm, body text-base, horizontal dividers. Mobile: stacked labeled records.

Review table heading: "Answers the agent chose itself", with a warning icon and warning-tint background. Columns: Question | Answer chosen | Basis. Text: "Check these answers. The agent selected them without your explicit answer." Distinguish profile evidence, document evidence and agent inference.

Job results: role, company, location, outcome, link. Mail results: subject, contact, date, preview, link.

## 9. Fields and tabs

Label, hint, input, unit, validation message. Height control, padding space-3. Textarea minimum 120px, profile editor minimum 200px. Visible border and keyboard focus. Preserve data during loading and validation errors. Never use placeholders as labels.

Queue tabs: LinkedIn apply | LinkedIn search | Gmail send | Gmail read. Height touch-target, selected underline and aria-selected, arrow-key navigation.

## 10. Capacity meter

"3 of 20 applications sent", "Next allowed in 42 s", "Break in 12 min". Number in text-2xl mono, track meter-h, count and maximum exposed as progress. At cap: "Daily limit reached". Break: "On break · 04:32 remaining". Unknown: "Capacity unavailable. Check limits." Do not announce every countdown tick.

## 11. Toast

Icon, message, Close. Max width 360px, space-3 padding. Success may dismiss after six seconds. Persistent errors also exist in the relevant screen. Never cover Stop or keyboard focus.

## 12. Empty state

Neutral icon, specific heading, relevant action, space-8 padding. "No queued tasks" [Add task]. No decorative illustrations or promotional text.

## 13. Error block

Danger-tint background, semantic border, space-3 padding. Title, what happened, known outcome, recovery. Example: "Application outcome unknown" / "Chrome disconnected after Submit. The application may already have been submitted." / "Check LinkedIn before running this task again." Do not apologize, speculate about success, or offer a blind retry.
