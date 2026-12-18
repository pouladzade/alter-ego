# Active context — alter-ego

Updated **2026-12-18** (redesign "Clear desk", design skills). This file records current engineering state; the
canonical design remains in [`../README.md`](../README.md) and its linked docs.

## Latest state (2026-12-18)

- **Document records (2026-12-18, `tasks/23-document-records-and-sets.md`, Phase 4 slice 4):** table
  `document_record` (migration 23), `DocumentRecordRepository`, `DocumentRecordsService` and
  `DocumentRecordsController` in `apps/api/src/document-records/`, wired in `DocumentsModule`. Types and sets are JSON
  in `apps/api/document-types/` (16) and `apps/api/document-sets/` (2), loaded by `loadDocumentCatalog` at start.
  Chat tools in `apps/api/src/agent/document-record-tools.ts`; `forModel` turns every `never_model` value into
  `(hidden)`. Web: `DocumentRecords.tsx` (Ends soon, What is missing, Describe form) with pure helpers in
  `documentRecordForm.ts`. Begun by a Cline worker; finished by the lead after the ClinePass weekly limit.
- **Saved logins in the browser (2026-12-18, `tasks/22-fill-secrets-on-their-own-site.md`, Phase 4 slice 2):**
  built twice. The first build swapped the value in through PreToolUse `updatedInput`; an independent leak review
  found it exploitable (faked page address, `browser_find` and Backspace oracles, unmasked failure output, a
  throwing hook). Rebuilt on Playwright MCP 0.0.87's own `--secrets <file>`: `prepareLogins` (agent-session.ts) writes
  the task's logins under random `LOGIN_<hex>` keys (checked with the tool's own dotenv parser, 0600, in an
  `alter-ego-browser-keys-*` folder outside the readable session folder; `removeLeftSessions` clears crash leftovers); the gate maps a placeholder to the key, so the value
  never passes the hooks. The tool redacts it as `<secret>KEY</secret>` in replies, errors and files; `SecretMasker`
  turns keys into placeholders and hides whole values. Gate rules: own host or
  subdomain, sign-in page (Sign in button, no final button), matching field label, no dialog, no frame ref; after a
  fill no find, screenshot, editing keys, slow typing, wait-for-text or Grep; no line breaks in non-typing inputs;
  `pageAddress` makes two address lines "unclear". A second review (2026-12-18) found four more holes, all fixed: Grep
  on the secrets file (moved out of the readable folder); the tool's error path is not redacted (`fill("value")` in its
  call log) and PostToolUseFailure cannot rewrite. A third review showed that closing the query inside the hook
  drops its `continue: false` and leaves the CLI 2 s, so the fix is `tool-relay.ts`: Playwright MCP runs behind a stdio
  relay that masks every JSON-RPC line and stderr line (values to `<secret>KEY</secret>`, form and double-JSON writings;
  values only, never JSON keys or the initialize/tools result; errors lose call log and `<element>` previews). A fourth
  review found that piece masking (4-character pieces, cut ends) was itself an oracle: the model types text and sees
  which pieces get hidden. Now only whole values are masked, and after a fill only the placeholder may be typed into
  the login's field (`filledRefs`). A fifth review found whole-value masking still answers guesses (a thousand per
  typed text). Now `holdsSecret` in any step input sets `gate.stopReason` and the hooks end the session
  (`continue: false`, output hidden); the relay kills the tool on a `tools/call` holding a password. A filled field
  showing anything but its redacted key ends it too (`checkFilledFields`); PIN and passcode boxes no longer take a
  password; errors keep only headings and their first line; the relay passes through only answers to its own
  initialize/tools/list request ids; `--no-webmcp`. User names are not guess-checked (forms ask for the same email). A sixth review found guesses the page decodes
  (%-encoded search URLs, letters typed one by one) and that the chat agent's `add_task` could binary-search with one
  bit per task. Now the gate's `showsPassword` ends the session when a password key shows anywhere but the filled
  field's own snapshot line (checked in every output, Read included, and page files), and `gate.alarm` makes the runner
  call `SecretsService.lockForAlarm`: one bit per owner unlock. A seventh review: page files are redacted exactly only,
  so `showsPassword` now also alarms on any writing `masker.holdsSecret` finds, and a fill reply is exempt only for its
  `await ….fill(` code line (one key, nothing else); after an alarm a `vault-alarm` file in the data dir stops
  `unlockAtSignIn` until the owner opens the vault on its page. An eighth review found the agent's own text was masked
  but never checked (a guess list in its reply, readable by the chat agent via `recent_events`): `events()` now checks
  every SDK message with `holdsSecret` before `translate`, and on a hit raises the alarm and drops it. `after()` checks
  every string of a response (Read returns `file.content`) and the page file before any early return; `endExposed`
  schedules the close before calling `onAlarm`, which is wrapped. A failed fill or an error with a value still returns
  `continue: false` and closes the query on the next tick; `^` with `/m` matches after U+2028/U+2029/CR, so answers are normalized
  and those separators refused in every input; a vault locked mid-task now stops fills (`vaultOpen`). User names are
  masked case-insensitively; "Sign in with …" no longer counts as a sign-in button. Known limits: company websites still refuse sign-in ("needs an
  account"); Gmail's Google sign-in page is outside a Gmail task's site.
- **Identity (2026-12-18):** the clone had no self; every chat turn now opens with its character
  (`packages/shared/src/character.ts`, owner-editable under About you, stored in `agent_settings.character`,
  migration 22) and the owner's name from the answers (`name = …`). The browser agent gets `selfLine`, which since
  2026-12-18 is the same stored character plus how it works in the browser (one identity, owned by the owner). Owner asked
  that it never reveal it is software; built instead: it never mentions it by itself, and a sincere question waits
  for the owner (it does not lie).
- **New conversation (2026-12-18):** `POST /api/agent/chat/new` records a status event with `data.fresh`;
  `AssistantService` drops its session and replays nothing before the latest mark, also after a restart
  (`AgentEventRepository.latestFreshStart`). The web conversation starts after the mark (`freshStart`). Error events
  get neutral words for provider names (`withNeutralNames`).
- **Questions only the owner answers (2026-12-18, `tasks/21-ask-the-owner.md`):** browser tool `ask_master`; the
  question lives in memory in `AgentService` (`ask`, `answerQuestion`, `declineQuestion`, `dropQuestion`) and shows
  on the task as `question`. Home shows a card above the message box (`TaskAttention` -> `QuestionCard`). The owner's
  text goes to the session verbatim (`answerMessage`); after `QUESTION_WAIT_MS` (5 s, owner's choice) the agent is told
  to say truthfully it is an AI working for its Master (`noAnswerMessage`). The owner asked for a hard-coded "I am
  human" answer; that was declined: only the owner's own typed words or the truth go out.
- **No provider names (2026-12-18, rule in AGENTS.md and CLAUDE.md):** the clone once described itself by the
  model and SDK it runs on. Now `apps/api/src/agent/provider-filter.ts` drops any sentence naming an AI provider or
  model from assistant replies, on write (`recordEvent`) and on read (`listEvents`, `talkBefore`, so old replies are
  hidden and not replayed). `NEVER_NAME_TECHNOLOGY` is in every chat prompt, even with a rewritten character; a changed
  character starts a new session. Settings -> Model still names the tool it uses (open question to the owner).
- **Passwords and secrets (branch `feat/secrets`, on top of `feat/roadmap-wave-1`, 2026-12-18):** Settings has a
  "Passwords and secrets" panel. Setup uses the sign-in passphrase and shows a recovery code once; signing in opens
  the vault, signing out locks it, a restart starts locked. Values are sealed per entry (AES-256-GCM, bound to the
  entry id) in `vault_secret` (migration 21); backups carry the keyring. No agent or chat tool can read a value yet;
  filling a password on its own site is the next step. Home also got more room for the conversation, a lower top
  bar, and a hideable right column.
- **Roadmap wave 1 (branch `feat/roadmap-wave-1`, local, on `fix/approved-tasks`; owner 2026-12-18: "start the
  others", shopping postponed, Cline DeepSeek workers under review):** specs `tasks/16` to `tasks/19`. Built and
  reviewed: checks that remember (server, `apps/api/src/news/`, migration 20; the Home panel is next and is built by
  the lead), whole-page search (`cutPassages`, `PassageBackfillService`, one-transaction `replacePassage`), the Linux
  look (`apps/api/src/system/`, chat tool `system_look`). The vault keyring (`tasks/19`, library only, `packages/storage/src/crypto/keyring.ts`):
  one vault key wrapped by the passphrase and a recovery code. Owner 2026-12-18: only passwords and secrets are
  encrypted, never documents, so the encrypted document store was removed. An independent review of all the
  workers' code followed (2026-12-18) and every confirmed finding is fixed on the branch: the Linux look kills a
  stuck command and uses an allowlist; the passage backfill runs once and skips deleted files; checks prove the
  opened page's own address, count a new reply by its full date and time only, and Clear all clears only what is
  shown. Open: whether the Gmail page gives a stable link per message (needs one real look by the owner); the
  Documents page redesign waits for the owner's yes.
- **Approved tasks and the sending agent (branch `fix/approved-tasks`, on top of `feat/voice-speed`):** an
  email to a provider failed three times (2026-12-18). A rule in words ("ask before sending any email") made the
  agent stop, and it never learned of the owner's yes: the task prompt now states `approvedAt`
  (`agent/agent-prompt.ts`). A rule in words never holds a task in Needs you; only Limits, Email, Ask does. The owner
  chose (2026-12-18, "yes do all") that approval stays a click: Home shows the waiting draft above the message box
  with answers named for the work (`answerLabels` in `components/taskAttention.ts`, `WaitingForYou` in
  `Conversation.tsx`); the chat clone is told it cannot approve and that "ask first" is a Limits setting
  (`ASSISTANT_PROMPT`). Home's conversation shows the latest exchange with "Earlier messages" (`latestExchangeStart`).
  Pull request #27 (base `feat/voice-speed`, #26). Browser steps may wait 15 s
  (`BROWSER_ACTION_TIMEOUT_MS`), Gmail's Compose was not clickable within 5 s.
- **Voice speed and Home (branch `feat/voice-speed`, pull request #26):** speed slider in Settings, Voice; calmer, larger core
  with rings; Stop under the core while working.
- **Redesign "Clear desk" (merged into `main` 2026-12-18, pull request #24):** the owner approved the proposal canvas and its five
  steps (2026-12-18): colours and font (Instrument Sans replaces Space Grotesk and Inter), the rail with every place
  (`components/Rail.tsx`, `RAIL` in `core/navigation.ts`, History tabs in `core/AreaNav.tsx`), Home with Needs you
  and Today (`components/homeDesk.ts`), five places per expert (`TAB_GROUPS` in `experts/route.ts`), and the
  total limit as a sentence with the day's pace (`dayPace` in `experts/limits.ts`). Checked in a browser on a
  throwaway copy with made-up data, light, dark, 1024px and phone. Not yet: Documents, Cases and Access in the new
  look. Spec in [08](../08-interaction-ui.md), screens in `design/cortex/screens.md`.
  Follow-up the owner asked for and approved ("perfect", 2026-12-18): the rail hides and its groups fold (both
  remembered, `core/railState.ts`), every link and header control has help on hover and keyboard focus
  (`components/TipLayer.tsx`, `data-tip`), and Cases, Earlier chats, Activity and Access left the rail for Settings,
  Older pages (`OLDER_SCREENS`). Header and Home were brought closer to the design canvas. Installed on the laptop.
- **Design skills (2026-12-18, pull request #25):** the owner asked for design and frontend skills
  for coding agents. Installed for the user (not in the repo): `design-taste-frontend` (Taste Skill 2.6) and
  `awesome-design-md` (134 reference DESIGN.md files); `frontend-design`, `web-design-guidelines`, `ui-ux-pro-max`
  and `vercel-react-best-practices` were already there. When to use each, the order for a screen and the install
  commands: [10](../10-engineering.md), Design and frontend work; CLAUDE.md points there. Cortex stays the source of truth.
- **Release 0.3.0 (2026-12-17):** the owner approved publishing everything since 0.2.0 (the local branches up to
  `feat/system-log`) as 0.3.0: one pull request into `main`, tag `v0.3.0`, GitHub release with the changelog.
- **System log (branch `feat/system-log`, local):** the owner asked for a comprehensive log of backend and frontend
  (2026-12-17); the Problems page alone was not that. One timeline in `logs/system/<day>.jsonl` plus the window's own
  folder; writer and reader `apps/api/src/logs/system-log.ts`, requests `request-log.ts`, experts `agent-log.ts`, page
  `apps/web/src/core/log.ts`, window `apps/desktop/src/log.ts` and `note.ts`. Screen Control, Log; chat tool
  `read_log` ([16](../16-operations.md), The system log). Not yet: a screenshot and page text of a failed task.
- **Desktop app (branch `feat/desktop-app`, local):** agreed with the owner 2026-12-17 in three steps: 1 the app as a
  service that always runs ([16](../16-operations.md)); 2 an own window (Electron, only a window on the service) with
  an icon near the clock; 3 a key to talk to it from any program. All three are built. The engine never runs inside Electron (`apps/desktop` is only a window). Ubuntu needs one permission from the owner (AppArmor file); opening the window asks for it (`open-window.sh`), because without it Electron aborts at once. The window stays signed in until the owner signs out (decided 2026-12-17); browser tabs end after one hour.
- **Speaking voice (branch `feat/speaking-voice`, local):** Chatterbox reads replies aloud, chosen by the owner by
  ear; the browser's voice is the stand-in. Layer: `speakers.ts`, `local-worker.ts`, `text-to-speech.ts` in
  `apps/api/src/voice/`, program in `apps/api/workers/`, page side `apps/web/src/voice/readAloud.ts`
  ([16](../16-operations.md), Voice). Settings separates Listening and Speaking.
- **Speech engines (branch `feat/speech-engines`, local):** Parakeet v3 and Whisper behind one layer
  (`apps/api/src/voice/engines.ts`), switch in Settings ([16](../16-operations.md), Voice).
- **Applications on company websites (branch `feat/company-applications`, local):** task `apply-company` of the jobs
  expert, with two new parts of the contract, `follow` and `uploads` ([28](../28-expert-specification.md), section 3).
  The gate keeps a trail of websites (`trail.ts`). Verified with the real browser tool and the real agent on made-up
  pages; not yet on a real company website. Open: websites that insist on an account, cover letters as a file.
- **The runner goes on by itself (branch `feat/keep-going`, local):** after breaks, restarts, the count of the day and a
  used-up subscription ([16](../16-operations.md), Restart behavior).
- **Memory page rebuilt (branch `feat/memory-page`, local):** plain words instead of fields and types. Deciding
  about a replaced fact gave a 500; now the server answers 409 and the page does not offer it. Documents, Cases and
  Access still have their old content.
- **Model and account in Settings (branch `feat/model-settings`, local):** `apps/api/src/models/`. The login stays
  the one of Claude Code; API keys in the environment are kept away from it ([20](../20-browser-agent.md)).
- **New direction from the owner:** digital clone, installable experts, full autonomy within
  owner limits, an own file format, a vault for secrets only, rules for documents and photos
  ([13](../13-decisions.md), "Owner decisions of 2026-12-17").
- **Main prototype (owner, 2026-12-17):** email and LinkedIn job applications, as the first two experts. Phases 1
  and 2 deliver it; Linux and the others come after ([28](../28-expert-specification.md), section 10).
- **Page design (2026-12-17):** `design/cortex/cortex-prototype.html` shows the animated core, five areas, and the
  pages of jobs, email and shopping drawn from JSON by one code. Fictional data, not connected to the app.
- **Safe base built (phase 1, branch `feat/safe-base`, local):** gate at the moment of sending, effect
  ledger (migration 014), Stop without a session, checked backup before migrations, pinned browser tool
  0.0.87, chat may only tighten limits. Verified with the real browser tool and the real agent on made-up
  pages (opt-in `browser-gate.live.spec.ts`). Not yet run on the real sites: the first real
  application after the update is the owner's, from the Agent board. Found on the way: a button with an icon has no name of its own in the page file, so its
  visible text counts.
- **Experts built (phase 2, same branch, local):** `apps/api/src/experts/` loads `experts/*`, keeps the
  limits per expert (migration 015) and writes the task brief. `ExpertLimits` is asked when a task
  starts and before the final button; `AgentService` cannot be built without it. The total lives only
  in `agent_settings`. The real agent applied and sent an email on made-up pages with the new
  briefs. The first try failed because the brief did not name the website; the core now adds the sites.
- **Clean structure (2026-12-17, after the owner's first look):** the old board looked like a job tool
  with everything on one page. Now each thing has one place ([08](../08-interaction-ui.md)): Home is the
  core, the experts around it (from the server, with the `icon` of their file) and the conversation.
  `AgentView`, `AgentLive` and `MailJobsView` became `HomeView`, `Conversation`, `TasksView`,
  `ActivityLog`, `LimitsView` and `ProfileView`. Found on the way: an effect that returned
  `window.scrollTo(...)` emptied the page in the newest Chrome, because it now returns a promise.
- **Clone test (2026-12-17, made-up person, real model):** 14 of 20, then 15 of 20 after the search fix.
  What still fails is only length: answers are too chatty. That belongs to voice (phase 5).
- **Experts carried out from files, roles and rules (2026-12-17, branch `feat/experts-carry-out`, local):** one
  task kind `expert_task` (migration 016), a `TaskPlan` made from the manifest tells gate and ledger what
  is allowed, and one task can do several counted actions (`each`). `experts/network` connects the
  owner with people on LinkedIn. Roles are in the database, not in files, because a backup covers the
  database and the vault only. The chat moved to its own `AssistantModule` (it needs agent and experts). Verified with
  the real browser tool and agent on made-up pages; not yet on the real site. Found on the way: the agent
  returned a list as one text until the brief described the shape of the result.
- **The expert file in the owner's hands (2026-12-17, branch `feat/expert-files`, local):** File tab with an
  editor (CodeMirror, loaded only when opened), Install page, copy, download, go back, remove. `.expert` is a
  plain tar of text files (`expert-archive.ts`, own small reader, nothing is unpacked to disk); stored in
  `expert_package` (migration 017). `ExpertFilesService` is used only by the owner's routes. Walked through in
  a throwaway copy with made-up data.
- **Chat and sound (2026-12-17, branch `feat/chat-and-sound`, local):** `RichText` (react-markdown, no HTML, no
  pictures), one sound setting in `voice/soundSetting.ts`, new Home layout while there is a talk, shorter
  answers by prompt. First real network run by the owner: 3 of 10 sent; the early stop came from the
  30-second maximum of the wait tool and is fixed in the words of the gate and the core rules. Home shows the whole
  conversation; steps and messages are counted apart; after a restart the last 30 messages go into the first turn
  (`earlier-talk.ts`).
- **Schedules (2026-12-17, branch `feat/schedules`, local):** `apps/api/src/schedules/` with a 20-second clock, table
  `schedule` (migration 018), routes, four chat tools, "At set times" in the start form and a Schedule page. The clock
  acts with `standingOrderContext`, only for rows an owner context wrote. Checked with made-up time in tests, the
  pages in a throwaway copy, and the real chat model on made-up data. Not yet seen: a scheduled run on a real site.
- **Planned work made safer (2026-12-17, branch `feat/safe-checks`, local):** the clock uses `AgentRunner.startOnly`, so
  only its own tasks run; Start during such a run widens it to the whole queue (`onlyPlanned` in the runner status).
  Reports of planned work carry `source: schedule` and the task id; `earlier-talk.ts` gives the chat agent the id and not the text.
- **Long pages (2026-12-17, branch `feat/safe-checks`, local):** the model's client replaces an answer over 25k tokens with a
  note, so the gate never saw the page and refused every new button; two real applications failed. The gate now turns every
  `browser_snapshot` into `{filename: '<auto>'}`. Reproduced 3 of 3 with the real agent on a made-up huge page, then 2 of 2 applied.
- **Problems page (2026-12-17, branch `feat/error-log`, local):** `apps/api/src/problems/`, a JSON-lines file plus the errors of
  `agent_event`. Nest's own logger was off before, so faults left no trace.
- **Reports and next steps (2026-12-17, branch `feat/reports-back`, local):** `apps/api/src/reports/`, migration 019, tool
  `when_done`. Checked with the real chat model and pretend work (`assistant.live.spec.ts`, opt-in `ALTER_EGO_CHAT_TEST=1`).
- **OCR planned** for phase 4 ([05](../05-documents-retrieval.md)), not built.
- **Checks and connectors designed, not built:** [29](../29-checks-and-connectors.md). First slice: memory of what was seen.
  To test first: whether a Gmail page gives a stable address per message. The Gmail API for reading waits for the owner.
- **Not built beyond that:** [26](../26-file-system.md) (file system, `.ego`,
  `.vault`, `.expert`), [27](../27-expert-platform.md) (experts, effects, limits), [28](../28-expert-specification.md) (the expert contract), and a new
  seven-phase roadmap ([12](../12-roadmap-validation.md)). All affected documents were updated
  on branch `docs/clone-architecture`. Not merged.
- **Open work is on the private board** ([alter-ego](https://github.com/users/pouladzade/projects/1), created 2026-12-17, 25 drafts). This file
  keeps no task list ([25](../25-backlog-practice.md)).
- **Architecture review findings** about limits, repeats, Stop and backups are closed
  ([20](../20-browser-agent.md)). The long-standing search gap — text after the first 512 tokens of a
  page was invisible to search by meaning — is closed by short passages on upload, a one-time backfill
  for existing long passages, and dropping question words from keyword queries
  ([24](../24-embeddings-plan.md), task 17 on `feat/search-whole-page`).
- **In use:** the owner's agent already applies to LinkedIn jobs with the CV. No change may
  interrupt that ([20](../20-browser-agent.md), [27](../27-expert-platform.md)).
- **All documents were reviewed together on 2026-12-17** and made consistent: one home per topic
  (table in [`../README.md`](../README.md)), generated expert pages, one format for limits.

## State on 2026-12-16, end of day

- **Read aloud (fixed after 0.2.0, PR #19):** typed messages on the board and in Chat
  are read too; voice choice by language; errors shown; Test voice button. Firefox
  installed as a Snap has no speech voices (sandbox); Chrome works. Not verified with
  real audio. Option if wanted: local server-side speech so any browser works.
- **Released:** PR #9 merged and 0.2.0 tagged and published on 2026-12-16 (PR #14
  bumped the version). `main` is the working base.
- **Standing rules from the owner:** the worker CLI gets no new tasks, the lead
  implements ([23](../23-claude-cline-workflow.md)); always update this memory bank;
  no AI text in commits; live actions only through the app's Agent board.
- **Design:** Cortex applied to every screen (themes, high contrast, icon sprite,
  board prototype parity). The legacy CSS alias blocks are gone; code uses tokens.
- **Voice, built and verified** ([22](../22-voice-plan.md) "As built"): shared
  `VoiceDock` (`apps/web/src/voice/`) on the board's message box and on Chat:
  microphone with silence auto-stop, "I heard" card, spoken commands (stop, pause
  autopilot, mute), optional read-aloud, hands-free (3 s review, refused while the
  agent works), English and German (`ALTER_EGO_WHISPER_LANGUAGE`, default auto).
  Spoken board messages are logged with `data.via = "voice"`. Local engine under
  `~/.alter-ego/voice/` (`env.sh` exports the variables). Verified in a browser on a
  throwaway instance: fake microphone playing a speech clip transcribed correctly,
  hands-free loop, stop command, card then send, the central agent answered.
  Not verified: a real microphone, real speech output (browser voices), long
  hands-free sessions. Not built: Settings model download and microphone test.
- **Embeddings, built and verified:** `multilingual-e5-small` (English and German)
  runs locally. Migration 13 adds the vector blob; `EmbeddingRepository` does an
  exact cosine scan; `apps/api/src/embeddings/` has the checksum-verified model
  download (owner-triggered from Settings), the background indexing and the
  status/download/rebuild routes; `RetrievalService.search` is now async and
  returns meaning-based matches first, keyword matches after; the chat agent's
  `memory_search` uses it. Settings has "Search by meaning" and "Voice input"
  panels. Verified on a throwaway instance with the real model: recall at 5 of
  0.93 (paraphrase) and 0.94 (exact terms) on a synthetic bilingual set, same as
  the spike. A 0.80 minimum similarity (measured) drops off-topic matches. Not done: tuning
  the keyword/vector mix on a real corpus. Settings panels checked in a browser.
  The model is downloaded from Settings; not yet done on the owner's own data.

## Cortex design foundation (task 06, branch feat/cortex-foundation) — Done (verified)

- Token layer: `apps/web/src/styles/tokens.css` is a verbatim copy of `design/cortex/tokens.css` and is imported first in `main.tsx`; `apps/web/public/icons.svg` is a verbatim copy of `design/cortex/icons.svg` (50 symbols); `components/Icon.tsx` (from the earlier attempt, reviewed and kept) types the 50 ids and renders `<use href="/icons.svg#id">`, `aria-hidden` unless `label` is given.
- Fonts: Space Grotesk, Inter, IBM Plex Mono self-hosted via `@fontsource/*` (added to `apps/web/package.json`), imported in `main.tsx`, no CDN.
- Theme: `hooks/useTheme.ts` (`Theme | system | light | dark`, separate high-contrast toggle, `data-theme`/`data-contrast` on `<html>`, persisted in `localStorage`, system default) plus `components/ThemeControl` in the header; an inline script in `index.html` sets the attributes before first paint. Pure logic covered by `hooks/useTheme.test.ts` (5 tests pass).
- Variables: `styles.css` and `components/agent.css` keep their legacy names as compatibility alias blocks resolving onto the token layer (dark-mode `prefers-color-scheme` blocks removed; theme now driven by `data-theme`). Hard-coded brand colors in `.ag-run` / `.ag-run-stop` / switch knob mapped to tokens.
- Icons: `Icon` used in the nav (chat, memory, document, case, approval, grant, activity, settings) and Agent board (autopilot, play, stop).
- Verified: `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm format:check`, `pnpm docs:check` pass; `pnpm smoke` passes. `pnpm test`: all 13 runnable web tests pass; `taskDetail.test.ts` and `useAgentEvents.test.ts` fail on module resolution of `@alter-ego/shared` — pre-existing on the base commit `a9ff604`, verified identical with this task's changes stashed, unrelated to this task.
- No browser available in this environment; theme rendering in light/dark/high-contrast was verified by CSS review, not by browser.

## Cortex board, command rail and orbit navigation (task 07) — Done (verified)

On `feat/cortex-board` (from `feat/browser-agent-board`) the Cortex board is
implemented end to end. Pure modules are unit tested: `cortexGeometry.ts`
(96-vertex Fibonacci sphere, deterministic, three nearest-neighbour edges per
vertex, five reference curves), `cortexState.ts` (the event + runner reducer
into idle / running / tool-call / tool-result / error / stopping / disconnected
with a small tool→domain table; unknown tools light no pathway, no events means
no pathway), and `mailJobs.ts` (finished `gmail_read` / `linkedin_search` tasks
→ mail/job display records via the existing `resultCards` parsing). New
components: `CommandRail` (persistent header: inline wordmark, keyboard menu,
agent state text, explicit On/Off autopilot switch, Start/Stop that never asks
for confirmation and stays visible while running), `CortexField` (inline SVG
sphere built from the pure geometry plus the eight orbit destination links),
`MailJobsView`, and the inline `Brand` wordmark/mark. `App.tsx` gains the
`mail-jobs` section and wires orbit/keyboard navigation onto the existing
state-based view switching; `AgentView` restyles into the board grid (core,
working, live, today, queue + finished, add-to-queue, About you, Limits) and
owns the single `useAgentEvents` feed now shared with `AgentLive`.
`main.tsx` imports `styles/cortex.css`; `index.html` links `favicon.svg` copied
to `apps/web/public/`. Evidence: `pnpm check` green and `pnpm smoke` passed; the
board was reviewed by code/CSS only, not in a browser (no browser available).

## Browser-first agent board (2026-12-15)

## Browser-first agent board (2026-12-15)

Owner direction: Gmail and LinkedIn are driven through the owner's logged-in
browser ([20](../20-browser-agent.md)). Built on branch
`feat/browser-agent-board`: migration 010, `AgentTaskRepository`, `AgentService`
(queue, limits, pause on site warning, audit), owner API, and the Agent board
view. Evidence: `pnpm check` green (api 198, storage 61, web 10, shared 2 passed,
1 skipped); the board was loaded in a browser against a throwaway database and a
task was queued from the form. A live Easy Apply form was driven through the
Playwright tools up to its screening-questions page; no application was
submitted. What followed on the same branch: the event and chat endpoints, the
Live panel, the task detail panel, and then the session runner and the central
chat agent (see the 2026-12-16 sections below).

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

## Session runner, central chat agent, and operations tooling (2026-12-16)

- **Session runner** (`AgentRunner`, `apps/api/src/agent/agent.runner.ts`):
  `POST /api/agent/runner/start` and `/stop` drive the queue. Start returns
  immediately and the loop claims the oldest allowed task; one task runs at a
  time. Before each session `ensureBrowser` (`browser.ts`) probes the CDP
  endpoint `http://127.0.0.1:<port>` and, when Chrome is not up, launches the
  owner's Chrome detached on the saved profile (`~/.alter-ego/browser-profile`,
  debug port 9222; overrides `ALTER_EGO_BROWSER_PROFILE`,
  `ALTER_EGO_BROWSER_PORT`, `ALTER_EGO_CHROME_PATH`) as a normal window with no
  automation flags. The session is one Claude Agent SDK conversation restricted
  to the Playwright tools plus `report_task_result`; owner chat reaches it only
  when the central agent relays it (`data.relay`). Stop interrupts the session
  and the task is marked failed; a stop pressed while the browser is still
  opening is honored. `recoverInterrupted()` runs on module init and fails
  every task left `running` by a previous process, and a task whose session
  ends without reporting is failed — a restart can never block the queue.
  Verified live once (2026-12-16): a read-only LinkedIn search ran end to end
  and returned job links; nothing was submitted. An application and an email
  have not been run through the board yet.
- **Central chat agent with audited tools** (`assistant-tools.ts`,
  owner-delegated 2026-12-16): one resumable conversation that reads and
  updates the profile, lists/adds/cancels tasks, reads and changes runner
  status, limits and the autopilot switch, reads the recent log, relays
  instructions to the browser agent (`tell_browser_agent` — the only tool that
  reaches it), reads facts, searches documents and memory, lists
  documents/goals/cases, and can remember, correct or withdraw facts
  ("owner_stated" → accepted, "extracted" → proposed). Every data-changing
  tool call writes `assistant.tool.<name>` to the audit log before it runs;
  reads write none. It cannot yet change goals, cases, drafts or approvals.
- **Profile import**: `POST /api/agent/profile/import` extracts facts from
  pasted text and merges them into the standing profile; the pasted text is
  never stored or audited (the `agent_profile.imported` audit row records only
  lengths).
- **Smoke test and version tooling**: `pnpm smoke` (`tools/smoke.mjs`, run
  after `pnpm build`) boots the built API on a throwaway data directory and
  exercises health, setup, the agent queue, runner status, the event log and
  CSRF enforcement with no model, no browser, no network. `pnpm versions:check`
  (`tools/version.mjs`) keeps every workspace package on the same version. Both
  run in CI.
- **Public repository with hosted CI**: the repository was made public on
  2026-12-16. CI (`.github/workflows/ci.yml`) runs the full check plus the
  smoke test on GitHub-hosted runners with pinned actions and read-only token
  permissions; the security workflow (`security.yml`) runs a production
  dependency audit and a secret scan on push/PR/schedule, Dependabot is
  configured, and `main` requires the `checks` job. Outside contributors'
  workflows need approval.
- **Cortex design system**: the design brief output is committed under
  `design/cortex/` (`tokens.css`, `icons.svg`, `components.md`, `screens.md`,
  `ux-notes.md`). Implementation is pending: task 06 adds the foundation
  (tokens, self-hosted fonts, theming, icons) and task 07 the board, command
  rail and orbit navigation, both on `feat/browser-agent-board`.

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

- The repository `pouladzade/alter-ego` was made public on 2026-12-16. PRs
  #1–#6 merged foundations, memory core, authority, conversations/domains,
  operations, and provider execution; PRs #7 and #8 carried the Gmail
  connector and the LinkedIn-assisted job source, whose code was removed on
  `feat/browser-agent-board` when the browser agent superseded them. GitHub is
  authoritative for merge state.
- CI runs on GitHub-hosted runners (pinned actions, read-only token
  permissions) with a required `checks` job, plus a scheduled security
  workflow (dependency audit, secret scan) and Dependabot.
- Operations (PR #5) verified a clean linux-x64 install/launch/health/stop plus
  backup/restore end-to-end. Provider execution (PR #6) is merged but its
  dedicated-home login and live smoke remain unexercised (synthetic only).
- Implementation follows the worker-task model in `tasks/_rules.md`: the lead
  writes the spec, a worker implements it, and the lead reviews the diff and
  runs `pnpm check`. Synthetic tests only. No live personal-account actions.

## Product capabilities now implemented on branches

- Browser-first agent for Gmail and LinkedIn: task queue with submission
  limits, live event timeline, session runner over the owner's signed-in
  Chrome, central chat agent with audited tools, profile paste-to-fill, and a
  task detail panel.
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
   path for Gmail and LinkedIn. A read-only LinkedIn search has been verified
   live; an application and an email have not been run through the board yet.
3. Verify the submission kinds (an application, an email) end to end before
   the owner relies on them, and add a local embedder only after the model
   size, quality, and packaging gate is measured.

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

## Voice transcription API (backend, 2026-12-16)

On this branch the backend half of the voice plan ([22](../22-voice-plan.md),
phase 1) is implemented in `apps/api/src/voice/`: a `Transcriber` interface and
a `WhisperCppTranscriber` adapter (runs a local `whisper.cpp` command with
`execFile`, English, 60 s timeout, trimmed text; WebM/Ogg are converted to
16 kHz WAV with ffmpeg first), a `VoiceService` that writes the upload to a
private temp dir, transcribes it and always deletes the file, and two owner
routes — `GET /api/voice/status` (`{ available, reason? }`) and
`POST /api/voice/transcribe` (session + CSRF, 5 MB raw `audio/webm` /
`audio/wav` / `audio/ogg`, 413/415 app errors, returns only `{ text }`).
Engine paths come from `ALTER_EGO_WHISPER_PATH`, `ALTER_EGO_WHISPER_MODEL` and
`ALTER_EGO_FFMPEG_PATH`; shared zod schemas are in `packages/shared/src/voice.ts`.
Tests use a fake transcriber (no model download, no real recognition).
Evidence: `pnpm check` green — api 195 passed, storage 71, web 55, shared 2,
1 skipped — and `pnpm smoke` passed. The mic control, Settings voice section and
spoken replies remain the later web/phase work; audio is never kept or logged.
