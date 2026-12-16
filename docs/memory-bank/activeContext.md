# Active context — alter-ego

Updated **2026-12-16**. This file records current engineering state; the
canonical design remains in [`../README.md`](../README.md) and its linked docs.

## Browser-first agent board (2026-12-15)

Owner direction: Gmail and LinkedIn are driven through the owner's logged-in
browser ([20](../20-browser-agent.md)). Built on branch
`feat/browser-agent-board`: migration 010, `AgentTaskRepository`, `AgentService`
(queue, limits, pause on site warning, audit), owner API, and the Agent board
view. Evidence: `pnpm check` green (api 198, storage 61, web 10, shared 2 passed,
1 skipped); the board was loaded in a browser against a throwaway database and a
task was queued from the form. A live Easy Apply form was driven through the
Playwright tools up to its screening-questions page; no application was
submitted. Not built: agent-side claim/complete/fail endpoints and auth, and
the agent runbook.

Event and chat endpoints: `GET /api/agent/events` (query values
validated: `afterId`/`limit` non-negative integers, `taskId` a string; bad
values are standard `VALIDATION` errors), `POST /api/agent/chat` (session +
CSRF protected like the other owner routes, body validated with
`agentChatInputSchema`, returns the created `AgentEvent`), and
`GET /api/agent/events/stream` (Server-Sent Events: flushes events after
`Last-Event-ID` (or `afterId` query), polls `listEvents` every 500 ms, sends
`: ping` every 15 s, and clears all timers on client disconnect). The polling
pump lives in `apps/api/src/agent/event-stream.ts` as an injectable class over
`{ list, send, schedule }` and is unit tested with fake timers (initial flush,
poll cadence, ping cadence, stop leaves zero timers). The web API client gains
`fetchAgentEvents(afterId?)` and `sendAgentChat(message)`; no board UI yet.
Evidence: `pnpm check` green — api 213 passed, storage 71, web 12, 1 skipped.

The board's **Live panel** is implemented: `AgentLive` renders the agent event
timeline next to the "Working now" bay, fed by `useAgentEvents`
(`apps/web/src/components/useAgentEvents.ts`): an `AgentEventFeed` opens
`EventSource('/api/agent/events/stream')` first and, on a stream/connection
error (or a server `event: error` frame), closes the stream and falls back to
polling `fetchAgentEvents(lastId)` every 2 s; frames are zod-validated, ids
deduplicated/ordered, the window is capped at 500 rows (oldest dropped), and
stop() closes the stream and clears pending timers. Timeline rows by type:
owner right/orange, assistant left/navy, tool as a collapsed mono line
(expandable input JSON), tool_result indented/muted with expandable details,
status as centered small-caps dividers, errors as never-collapsed red blocks;
a red badge counts errors in the visible window; All/Errors-only filter
chips; stick-to-bottom auto-scroll with a "Jump to latest" button when the
owner scrolls up; the log is `role="log" aria-live="polite"`. The chat box
(multi-line textarea, Enter sends, Shift+Enter new line, Send disabled while
empty/sending, `sendAgentChat`, failure keeps the typed text and shows the
error under the box) and the empty state use plain wording. Feed logic and
helpers (`trimEvents`, `isNearBottom`, `errorCount`) are unit tested with
faked stream/fetch/schedule deps (streaming order, malformed frames, fallback
polling cadence and last-id handoff, cap). A pre-existing narrow-screen
overflow was fixed in `styles.css` (the nowrap nav forced the layout grid
wide; the sidebar/main grid items now get `min-width: 0` at ≤640 px), and
`vite.config.ts` pre-bundles the workspace shared package
(`optimizeDeps.include`) so the dev server resolves its CommonJS named
exports. Evidence: `pnpm check` green (api 214 passed, storage 71, web 25,
shared 2, 1 skipped); the panel was exercised in a browser at 1280 px and
360 px against a throwaway database: chat round-trip, Shift+Enter, failed
send keeps text, tool/tool_result expansion, error badge, filters, jump to
latest, SSE delivery of synthetic events, and the live fallback (API killed →
polling note shown → API restarted → new event arrived via polling).

The board's **task detail panel** is implemented: every strip (queued, running,
finished) is a keyboard-focusable button that opens a right-hand drawer
(`TaskDetail`, `role="dialog"` labelled by its heading; Esc and a Close button
close it, focus moves to Close on open and returns to the strip on close).
Strips show the task identity (apply: job title and company, falling back to
the link host; send: recipient and subject; search: keywords and location;
read: the query) plus, for finished tasks, the outcome, the duration
(`finishedAt - startedAt`, like `2m 41s`) and the first error line for
failures. The drawer sections, each only when it has content: header (kind
label, status chip, copyable task id), timing (local created/started/finished
plus duration), what was asked per kind (including the owner's extra answers
as a two-column table), result (`summary` prominently; the "Answers the agent
chose itself" table with the note "Check these. They were not in your
profile."; card lists for every array-of-objects result key with the common
fields first and the rest as small key/value text; label/value rows for the
remaining keys; a collapsed pretty-JSON raw result), the full error plus its
error events for failures, the task's activity timeline (shared `EventRow`
component extracted from `AgentLive`, loaded with `fetchAgentEvents` filtered
by `taskId`/`limit` and polled every 2 s with `afterId` while the task runs,
with a final fetch when it finishes), the summed `data.costUsd` estimate, and
actions (Run again for failed/cancelled tasks via a zod-validated payload
rebuild, Cancel for queued; a failed call shows under the buttons and keeps
the panel open). Pure helpers live in `taskDetail.ts` (`formatDuration`,
`taskTitle`, `taskSubtitle`, `assumedAnswers`, `resultCards`, `resultRows`,
`eventCost`, `taskRerunInput`); they tolerate missing/malformed untrusted data
and are unit tested. Verified in a browser at 1280 px and 360 px against a
throwaway database on port 3199 (strips; panels for a succeeded, failed,
queued and cancelled task; Esc plus focus return; Run again creating a
same-payload task; Cancel; drawer full width with no horizontal overflow at
360 px). Evidence: `pnpm check` green (api 245 passed, storage 71, web 60,
shared 2, 1 skipped).

## OAuth/API integrations removed (2026-12-16)

Task 05 (`tasks/05-remove-oauth-integrations.md`, on
`feat/browser-agent-board`): the superseded OAuth/API path was removed end to
end — `apps/api/src/integrations/` (OAuth flow, loopback callback controller,
Gmail API client, PKCE, transport, mail/jobs services, controller, module),
its registration in `app.module.ts` and the global-prefix exclusion in
`main.ts`, the "Mail & Jobs" web screen (its view component, the
`api/integrations` client and its test, the nav entry and route), and every
test that covered only the removed code (gmail-api, gmail-oauth,
oauth-callback, integrations e2e, message-id, key-provider, redact,
secret-key). Storage tables, migrations, and
repositories are unchanged; the shared mail schemas stay because the storage
repositories import their types. Docs 18/19 now mark the connector as
superseded and the changelog records the removal. Evidence: `pnpm check` green
(api 170 passed, storage 71, web 55, shared 2, 1 skipped) and `pnpm smoke`
passed.

## Repository and review state

- The private repository is `pouladzade/alter-ego`. PRs #1–#6 merged
  foundations, memory core, authority, conversations/domains, operations, and
  provider execution. PR #7 (`feat/v1-gmail`) contains the Gmail connector and
  LinkedIn-assisted job source; inspect GitHub for its current merge state.
- Operations (PR #5) verified a clean linux-x64 install/launch/health/stop plus
  backup/restore end-to-end. Provider execution (PR #6) is merged but its
  dedicated-home login and live smoke remain unexercised (synthetic only).
- Cline does implementation work; Codex supervises architecture, security,
  tests, and PR review. Synthetic tests only. No live personal-account actions.

## Product capabilities now implemented on branches

- Owner setup and sign-in, scoped grants, exact approvals, audit, lease fencing,
  and stale draft invalidation.
- SQLite identity, claims with provenance and temporal validity, relationships,
  a private document vault, PDF/text extraction, and FTS5 search.
- Durable local chat, goals, job/email cases, versioned drafts, checkpoints,
  questions, approvals, and activity views. Chat and job/email drafts support
  bounded provider runs (Codex app-server) once case-scoped grants are given;
  without a grant the run is blocked and reported truthfully.
- Backup/verify/restore and retention in the operations branch. Backup uses a
  staged publish, verifies manifests, keeps active backup pins, and supports an
  optional passphrase. It releases its own pin inside the published SQLite
  snapshot (the snapshot is taken while the pin is active), so a restored
  database never carries an unreleased pin that would block retention; the live
  pin is released in a `finally` after all blobs are copied. Restore stages data
  before replacing an offline target and is fenced by an interprocess lifecycle
  lock (held by the API for its whole process lifetime) so it cannot overwrite
  an alive-but-idle installation.

## Current gates

1. Provider execution (Stage 4A, merged via PR #6) is implemented and hardened
   after supervisor review: the Codex app-server adapter now uses a
   fresh random permission-profile id and a persistent isolated `CODEX_HOME`
   (no inherited config/MCP/auth) and requires a stable case-scoped
   `read` + `process` grant before any case data or memory enters the provider
   context (blocked run + zero case data otherwise, with an owner API/UI grant
   path). Memory authorization is **claim-granular** (`resourceKind = claim` on
   the specific claim ID): the owner grants per-claim access and a subject-level
   grant no longer unlocks sibling claims on the same subject. The adapter fails
   closed on unexpected config files or symlinks in the isolated home, verifies
   the effective `config/read` against the measured Codex 0.177.4 shape
   (`mcp_servers` empty, nested `features.*=false`, `web_search=disabled`,
   `default_permissions`, `permissions.<profile>.network.enabled=false`, and the
   expected `permissions.<profile>.filesystem` grants/denies — blocking as
   unproven on any missing field or unexpected read/write grant), and collapses
   nested filesystem denies to minimal roots. `grantCaseAccess` prevalidates
   every selected claim before creating any grant so an invalid claim leaves no
   partial case-processing grants. The JSON-RPC client rejects initialize errors, never
   fabricates completion on exit/timeout, and records usage only when the model
   and both token counts were observed. Automatic memory extraction is not
   implemented and is reported truthfully. Browser/email dispatch remain
   disabled; dedicated-home login and live smoke remain unexercised.
2. The Gmail connector was removed (2026-12-16); the browser agent is the only
   path for Gmail and LinkedIn. Browser/email action adapters and
   reconciliation still need verification on synthetic fixtures before
   dispatch is enabled.
3. Implement and verify external browser/email action adapters and
   reconciliation on synthetic fixtures before enabling dispatch. Add a local
   embedder only after the model size, quality, and packaging gate is measured.

The Gmail connector + LinkedIn-assisted job source were built on
`feat/v1-gmail` and its follow-up branches, hardened through a supervisor
review pass (OAuth PKCE with a one-time state, passphrase-derived at-rest
keys, mailbox validation, `rfc822msgid` reconciliation, HTTPS-only LinkedIn
links), and **removed on 2026-12-16**: the browser agent superseded them
([20](../20-browser-agent.md), [18](../18-gmail-linkedin.md)). The storage
tables and migrations remain; the mail/job repositories are
unused-but-harmless.

The **Gmail UI completion slice** is implemented on
`feat/v1-gmail-linkedin-ready` (synthetic tests only, no live account):

- Mailbox search (`GET /api/integrations/gmail/search`) now returns
  `{id, threadId, subject, from, date}` hits — the real client fetches bounded
  per-message metadata — so the owner selects a recognizable message instead of
  copying raw Gmail message/thread ids. The raw-id import form was removed from
  the UI.
- The Mail & Jobs view covers the whole local slice: secret-key
  setup/unlock/lock panel (password fields, booleans only in responses; setup
  refuses replacement, wrong unlock passphrase is a typed 401 and leaves state
  unchanged), connection panel, mailbox search & owner-selected import, and a
  reply pipeline (draft → submit → exact-payload approve/reject inline →
  explicit act+disclose authorize → dispatch → reconcile of unknown outcomes).
  Nothing auto-sends; a dispatch without a connected account is blocked
  truthfully and leaves the action unchanged.
- Fixed a pre-existing UI gap: after a page reload the in-memory CSRF token was
  lost and every POST failed with 403 "missing CSRF token"; the app now
  re-fetches the session-bound token from `/api/auth/csrf` once the session is
  confirmed.
- Verified: `pnpm check` green; a live browser session exercised secret-key
  setup/lock/wrong-passphrase/unlock, connection configuration with PKCE
  authorization URL, the reply pipeline through approve/authorize with scoped
  act+disclose grants, and the truthful no-connection dispatch block (zero
  dispatch rows, action left in `Approved`). Success/reconcile paths are
  covered by the synthetic e2e suite with the fake Gmail client. This slice
  was removed on 2026-12-16 together with the connector.

V1 is **not complete**. There is no live provider login/smoke yet, and Gmail
and LinkedIn run only through the browser agent. See
[`progress.md`](progress.md) for stage and validation-gate status.

## LinkedIn-assisted job application V1 slice (2026-12-14)

On `feat/v1-gmail-linkedin-ready` (synthetic tests only, no live account):

- The misleading `attemptedAt`/`preparing` job-source semantics are gone.
  Migration `009-jobs-application-assist` rebuilds `job_source` with
  owner-supplied `posting_text`/`company`/`location` and separate stage
  timestamps (`prepared_at`, `handed_off_at`, `submitted_at`, `confirmed_at`,
  `abandoned_at`), mapping legacy rows (details recovered from the linked case
  payload where present).
- `prepare` opens a jobs case whose payload carries the real posting text,
  company, location, and source link — it composes no placeholder draft.
  `POST /api/integrations/jobs/:id/draft` generates a tailored
  `job_application` draft through the existing provider draft service under
  the claim-granular grant gate (owner-selected profile facts only, prompt
  forbids invented applicant facts); a blocked/unavailable provider yields no
  draft and is reported truthfully, and the manual compose path (existing
  domains draft endpoint) is always available. Provider job drafts pin the
  LinkedIn source link as their `target` in the approved snapshot.
- Strict staged transitions, each guarded in SQL and validated in the service:
  `prepared` → `handed_off` (requires a reviewed, approved, non-stale draft) →
  `submitted_by_owner` → `confirmed`; `abandoned` only before submission.
  Invalid transitions (double prepare, handoff without a reviewed draft,
  confirm straight after handoff, abandon after submission) are rejected and
  tested at both the repository and service levels.
- The Mail & Jobs UI covers the whole slice: registration with posting
  text/company/location (alert sources are chosen from imported messages),
  prepare, provider generation with claim checkboxes and truthful blocked
  status, inline manual compose, draft revise/submit/approve review path, and
  handoff → submitted → confirmed/abandon controls.

### Supervisor review fixes (2026-12-14)

Applied to `feat/v1-gmail-linkedin-ready` after the review findings:

- **Per-run context filtering.** `ProviderService.runDraft` accepts the
  selected claim ids for job runs; `assembleContext` then includes EXACTLY the
  selected claims (each with a fresh read + process grant check, any failure
  blocks the whole run) instead of every previously granted claim. Generic
  provider routes (chat, `POST /api/provider/draft` without a selection) keep
  the previous behavior. Tested with two successive `generateDraft` runs
  selecting different claims — the first selection's claim is absent from the
  second provider request (asserted on the adapter request itself and the
  draft).
- **Handoff requires the latest revision.** `handOff` checks
  `drafts.latestByCase(...)`: kind `job_application`, status `approved`, not
  stale. An older approved revision no longer counts while a newer `editing`
  revision exists (tested: revise after approve blocks handoff; approving the
  latest unblocks it).
- **Alert sources carry a pasted job URL.** `job_source.job_url` (migration
  `009`, in place — unpublished) stores an owner-pasted HTTPS `linkedin.com`
  URL required for `linkedin_alert` sources (validated by the same
  `isLinkedInUrl` guard; the imported-message provenance stays in `ref`).
  `prepare` pins `jobUrl ?? ref` as the case `sourceRef`, so the approved
  draft target and the UI handoff link are clickable for alert sources too.
  Legacy rows recover `job_url` from the case payload only when it is a valid
  HTTPS LinkedIn URL.
- **Posting text bounded + untrusted.** `postingText` is capped at 20,000
  characters in both the registration schema and the jobs case-payload schema
  (UI textarea `maxLength` matches), and the provider prompt labels the
  posting text as untrusted owner-supplied data that must never be treated as
  instructions.
- **Owner setup guide.** New `docs/19-google-cloud-setup.md` (Google Cloud
  personal-mode Desktop OAuth client, Gmail API enablement, the two requested
  scopes, local connection, dedicated Codex-home login; current official
  Google links; explicitly states no real accounts were connected in
  development). Linked from the docs index, `18-gmail-linkedin.md`, and the
  Mail & Jobs UI (the API serves `docs/` under `/docs` so the link resolves —
  verified in a live browser session).
- **Approval UI thread display.** The reply pipeline approval step now fetches
  cases and shows the pinned Gmail thread id and in-reply-to RFC Message-ID
  alongside recipient, subject, and body before the owner approves.

Owner activation gates remain: provider dedicated-home login/live smoke, Gmail
OAuth activation, and any live account use are unperformed.
