# Design brief

> Used on 2026-12-16 for the current look and kept as a record. It predates the expert pages, the
> vault, and the Limits screen; those are in [08](08-interaction-ui.md) and
> [28](28-expert-specification.md), section 9.

Brief for a designer (human or model) to define the interface, theme, color sets
and icons. It uses only fictional sample data. The two-phase flow keeps the first
answer short: three directions first, the full set of files after one is chosen.

```text
ROLE
You are a senior product designer (UI, UX, visual identity, iconography). Design
the interface for a local-first web app. Be opinionated and specific. Do not
give generic advice, and do not write marketing copy.

THE PRODUCT
"alter-ego" is a private personal assistant that runs on the owner's own laptop
(single user, loopback web app, no cloud account). It remembers facts about the
owner, keeps their documents, and acts for them through a browser agent that
applies to LinkedIn jobs and reads and sends Gmail inside the owner's own signed-in
Chrome. One central chat agent can read and change all the data, and the owner
can do everything by hand too ("two doors": chat or manual screens). The owner
sets limits (daily cap, pacing, breaks), can stop the agent at any time, and
sees every step and every error. Trust, control and legibility matter more than
decoration. The owner is technical, works in it for hours, and wants to see what
the agent is doing at a glance.

SCREENS (design all of these)
1. Agent board (landing): big autopilot on/off switch; "Working now" bay with
   Start/Stop; Live panel (a timeline of agent steps: owner message, assistant
   reply, tool call, tool result, status, error; filters All / Errors only;
   chat box at the bottom); Queue and Finished lists of task strips (kinds:
   LinkedIn apply, LinkedIn search, Gmail send, Gmail read; statuses: queued,
   running, succeeded, failed, cancelled); "Today" capacity meter (e.g. 3 of 20
   sent, next allowed in 42 s, break countdown); Add-to-queue form (4 tabs);
   "About you" (paste anything to fill a profile, then an editable profile
   text); Limits form.
2. Task detail drawer: what was asked, timing, result summary, a table
   "Answers the agent chose itself" (must feel like "please check these"),
   result cards (jobs or mails), error block, per-task activity timeline, model
   cost, "Run again".
3. Chat (full page), Memory (facts with history and review state), Documents
   (vault, upload, search), Cases, Approvals, Grants, Activity (audit log),
   Settings, sign-in and first-launch setup.

TECH CONSTRAINTS (your output must fit these)
- React 19 + Vite, plain CSS files, no CSS framework, no runtime UI library.
- Theming by CSS custom properties on :root and [data-theme="dark"]. Light and
  dark are both required, plus one high-contrast variant.
- Fonts: free to self-host (OFL or similar) or system stacks. No CDN links.
- Icons: inline SVG only, 24x24 grid, one consistent stroke weight, currentColor.
- Works from 360 px to 1920 px wide. Desktop-first.
- Accessibility: WCAG AA (4.5:1 text, 3:1 UI), visible keyboard focus, status
  never conveyed by color alone, prefers-reduced-motion respected.
- Current look, for reference only (you may replace it): "flight-strip" board
  style, navy / orange / green / red, condensed display font, monospace labels.

WORK IN TWO PHASES. Stop after phase 1 and wait for my choice.

PHASE 1 (short, under 700 words): propose THREE clearly different visual
directions. For each: a name, a one-sentence idea, 6 named hex colors (light
and dark), the font pairing, the signature element, a tiny ASCII wireframe of
the Agent board, and one honest risk. Then give your recommendation and why.
Do not produce code in phase 1.

PHASE 2 (after I choose): deliver these files as separate code blocks, compact,
no commentary between them:
1. tokens.css - all design tokens as CSS variables: color roles (surface,
   surface-raised, border, text, text-muted, accent, success, warning, danger,
   info, focus ring, plus a state color for each task status), type scale,
   spacing scale, radii, shadows, motion durations and easings. Light, dark and
   high-contrast. Include contrast ratios in comments for each text/background
   pair.
2. icons.svg - an SVG <symbol> sprite of 40 to 50 icons with ids: autopilot,
   play, stop, pause, queue, done, failed, cancelled, running, apply, search,
   mail-send, mail-read, job, chat, memory, document, case, approval, grant,
   activity, settings, profile, limit, clock, break, warning, captcha, link,
   copy, retry, close, expand, collapse, filter, upload, download, lock,
   shield, cost, error, info, success, plus any you think are missing.
3. components.md - for each component (button variants, switch, status chip,
   task strip, timeline row per event type, drawer, table, form fields, tabs,
   meter, toast, empty state, error block): anatomy, states (default, hover,
   focus, active, disabled, loading, error), spacing and sizes in tokens, and
   microcopy rules.
4. screens.md - for each screen above: layout at 1440 px and 360 px as ASCII
   wireframes, content hierarchy, primary action, empty / loading / error
   states.
5. ux-notes.md - the 10 UX decisions that matter most (for example: how the
   "agent is acting on my behalf" state is made unmistakable, how errors stay
   visible, how the owner stays in control), each with the reason.

RULES
- Real copy, plain verbs, sentence case. Errors say what happened and how to fix
  it, never apologize, never vague. No emojis in the UI.
- Do not invent features. Design only what is listed. Flag anything that seems
  missing as a question at the end.
- Spend boldness in one place (the signature element); keep the rest quiet.
- Be compact: no preamble, no recap, no repeating my brief.
- Use only fictional sample data (names like "Alex Example", "Example GmbH").
```
