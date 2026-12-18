# Changelog

All notable changes are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[semantic versioning](https://semver.org/) ([release process](docs/10-engineering.md)).

## [Unreleased]

### Added

- Documents can say what they are: a **Describe** button stores the type, dates, period and the type's fields.
  **Ends soon** lists what ends within 90 days or has ended, and **What is missing** checks a German tax year
  or an apartment application against your confirmed documents. The clone can propose a description; it
  counts once you press **Confirm**. A field such as a permit number is never shown to the clone.
- Your clone can sign in with a login you saved under Passwords and secrets, without ever seeing it. The app
  types it in only on that login's own website and only into its sign-in fields, while the vault is open,
  and hides it again in everything the clone reads back and in the task's history. If typing it fails, the task
  stops before the clone could see it, and locking the vault stops any further sign-in at once. If a task's text
  ever matches a saved password, the task stops and the vault locks until you open it again.
- "New conversation" under the message box: the clone forgets the chat so far and starts over, also after a restart.
  What it saved in Memory stays, and History keeps every message.
- When someone asks whether they are dealing with a person or a program, or whether AI was used, the clone asks you
  on Home and gives exactly the words you write. Without an answer within 5 seconds of the card appearing it says truthfully that it is an AI
  working for you, and the application goes on. Once you start typing, it waits for you (up to 3 minutes). "Don't
  answer" sends nothing and ends the task.
  In the chat, when you ask it to answer such an email, it asks you what to say and sends your next message word
  for word; the app copies it, the clone does not retype it. That email waits for your button under the conversation.
- Your clone knows who it is: your digital clone, made by you, serving you alone, calling you Master; loyal,
  calm and direct. It reads this before everything it says and does, and the browser agent knows whose hands it
  is. You can rewrite it under About you ("Who your clone is").
- Your clone never names the technology it runs on. If a reply names one anyway, that sentence is left out before
  you see or hear it, and older replies are shown the same way. Error lines say "the model" instead. A rewritten
  character starts a fresh conversation.
- The browser agent is the same clone as the chat: it reads the character you keep under About you, so a change
  there reaches applications and emails too.
- Home gives the conversation more room: while you talk, the core is smaller and higher, its status line is
  smaller, and the conversation fills the column down to the message box. The top bar is lower.
- Home's right column (Needs you, What's new, Today) can be hidden like the menu. A button at the right edge brings
  it back and shows how many things wait for you.
- The clone can look at this computer: disk, memory, busy programs, failed services, recent errors, the log of one
  service, network, waiting updates and boot time. It picks from a fixed list of read-only looks, never types a
  command of its own, and changes nothing.
- Checks that remember: a regular look, such as reading email, remembers what it has seen and keeps only what is
  new, as news. An item counts only when the browser really saw its address on the expert's site. What is found
  during quiet hours (22:00 to 07:00 unless changed) waits for the morning. News is shown in "What's new" on Home, as plain
  text with a link to the message, and is cleared one by one or all at once. It is never told as words of the clone,
  and no item starts a task.
- Search by meaning reaches the whole page: documents are cut into short passages, also the ones you uploaded
  before. A plain question such as "What is my notice period?" now also finds matching words.

- Work that waits for your yes now shows under the conversation on Home, with the full draft and two buttons named
  for it, such as "Send it" and "Don't send". The same buttons are in Needs you. A yes typed into the chat does not
  approve; the clone points you to the buttons.
- The speed of the voice, in Settings, Voice: slower or faster, from 0.75 to 2 times, without a higher
  pitch. It holds for Chatterbox and for the browser's voice.
- Passwords and secrets are sealed with the vault key: set up once with your sign-in passphrase, open
  only for you (or with the one recovery code shown at setup), and kept as a list of names while locked.
  Each value is sealed for its own entry, backups keep the wrapped key, and no value ever reaches the
  database, the audit log or the app log.

### Changed

- A task you approved now tells the agent so. Before, a rule such as "ask before sending any email" made the agent
  stop even after your yes, because it never learned of it.
- Each click or screenshot in the browser may wait up to 15 seconds instead of 5, so heavy pages such as Gmail no
  longer fail at the Compose button.

- Home shows only the latest exchange of the conversation, with "Earlier messages" to open the rest.
- Home is closer to the design: a larger, calmer core with a few thin rings instead of a dense net, Watch every
  step and Stop under it while the clone works, and Send always ready. The page can no longer be pushed sideways.

- A new look, "Clear desk": light and calm, one teal colour for what you can do, one font (Instrument Sans) for
  everything, also in dark and high contrast.
- One list of every place on the left: what needs you, Home, each expert by name with "working" when it runs,
  Knowledge, Control and Settings. On a phone it opens from the menu button. Tasks, Log and Problems are together
  under History.
- The list can be hidden for more room and shown again, and its groups fold; both are remembered. Every place and
  every button at the top explains itself when you point at it or reach it with the keyboard.
- Cases, Earlier chats, Activity and Access left the list: nothing new uses them. They are under Settings, Technical
  details, Older pages, so what is in them can still be read.
- The top bar and Home follow the design: the page name, framed buttons, a large line for the state, the
  conversation without a box, a message bar with Send, and times on the 24-hour clock.
- Home shows beside the conversation what needs you and what got done today, with how much of the day's limit is
  used and when the next rest comes.
- An expert's page has five places instead of ten tabs: Work, Results, Rules and limits, Settings, Expert file.
- The total limit reads as one sentence you type the numbers into, and shows what it means for today before you
  save: how many are left, where the rests fall, and how long the rest of the day takes at least.

## [0.3.0] - 2026-12-17

### Added

- A system log, Control, Log: everything the server, the pages, the window, the voice and the experts did and
  noticed, with how long it took, in one timeline. Filter by level, part, period and words, follow it live, copy
  what is shown. A crash of the window, also one before it opens, is in it with its last lines. The clone can read it
  when you ask why something failed. It stays on your computer for 14 days.
- A window of its own, without a browser, and an icon near the clock that shows whether the clone is ready, working,
  needs you, or has a problem. The first time, it asks for the permission that Ubuntu wants for it.
- A key to talk from any program, Ctrl+Alt+Space: press, speak, and hear the answer.
- The app always runs: it starts when you sign in, starts again after a crash, and needs no open window.
  Updates are built beside it and take over between two tasks.
- With the sound on, reports are read aloud too when an expert has finished, on every page, not only answers.
- A natural voice for replies, Chatterbox, on your own computer, in English and German. It starts after the
  first sentence. Choose between it and the browser's voice in Settings; if it fails, the browser's voice goes on.
- Settings, Voice now shows Listening and Speaking as two separate parts.
- A second speech engine, Parakeet: faster and better at understanding what you say, on your own computer.
  Choose between Parakeet and Whisper in Settings. If one fails, the other takes the sentence.
- Applications on company websites: choose your CV once under Jobs, Settings, and the clone follows a job without
  Easy Apply to the website of the company, fills in the form and uploads that CV. It makes no accounts, gives
  away no other file, and never applies twice to the same job.
- Model and account in Settings: see which login and model the clone uses, and choose a model for the
  conversation, for all experts, or for one. The clone always uses your subscription; an API key that lies
  around is never used.
- The clone tells you when work is done: one message in the conversation with what worked and what did not, a
  short note on the desktop, and a number in the browser tab.
- The clone goes on by itself. Ask it to apply to five jobs, and it searches, chooses, applies and reports,
  without you asking again.
- Problems page: everything that went wrong in the server, the page and the work of the experts, with a text to
  copy. A fault in one screen no longer empties the whole page.
- Schedules: tell the clone what to do regularly, such as "every morning at 9, look for new jobs", or choose
  "At set times" when you start a task. Control has a Schedule page with the next times. Afterwards the clone
  says in the conversation how it went. Planned work does only its own task; what you left in the queue waits for
  Start.
- Sound on or off in the header of every page. Off stops the voice at once.
- Network: an expert that finds relevant people on LinkedIn and connects you with them. It chooses the
  people itself, inside your limits, and never asks the same person twice.
- New roles: give the clone a new responsibility on the Experts page or in the conversation. Each
  role has its own page, limits, and switch.
- Rules in your own words, for one expert or for all of them.
- See the real file of every expert in an editor, download it, copy it, and change your own. Mistakes are
  shown while you type, and you can go back to the version before.
- Install an `.expert` file or a folder. You see what it asks for first, and it starts switched off.
- New experts run from their files alone. The conversation can start the tasks of every expert.
- Experts: jobs and email now run from files in `experts/`. Each has a page drawn from its own
  JSON with a start form, results, limits, settings, reports, permissions and activity, and can be
  switched off.
- Limits for each expert, on top of the one total. When a rule asks first, only that task waits; the
  owner sees what would go out and allows it, or cancels it.
- A living core that shows what the clone is doing, and five areas: Home, Experts, Knowledge,
  Control, and Needs you.
- `pnpm clone-test`: 20 questions that measure how well the clone knows its owner.
- Limits are checked at the moment of sending, on the real page, not only when a task starts.
  Reading tasks cannot send or change anything.
- Every application and email is written down before it is sent. The same job or the identical
  email is refused. An unclear result is never repeated; the task details ask "Was it sent?".
- An automatic, checked backup before every database update.
- Stop works without signing in and from a second tab. Closing the app stops the agent.

### Changed

- Home holds only the core and one conversation. Forms, results and limits are
  on the page of their expert; the queue and the log are in Control; "About you" is in Knowledge.
  The mixed "Mail & Jobs" screen is gone.
- A new sign-in page. Forms show an error only after something was typed wrong or sent.
- Stopping the app works while it is open in a browser.
- Opening another page no longer shows an empty window in the newest Chrome.
- The chat can make limits stricter but not looser, and cannot turn autopilot on.
- Failed and unclear attempts count against the daily limit.
- The browser tool is pinned to one exact version and installed with the app.
- Agent sessions no longer load personal connectors or built-in tools, and delete their page
  files when they end.

### Documentation

- New direction and design: installable experts, full autonomy within owner limits, a sealed
  vault for secrets, rules for documents and photos, and the `.ego`, `.vault`, and `.expert` file formats, with a seven-phase
  roadmap. Email and LinkedIn job applications are the main prototype. A specification every expert must follow, including pages, limits, and reports built from
  JSON. All documents reviewed together and given one home per topic.
  Each document says which of its parts are built.

### Fixed

- The clone no longer stops in the middle of a list. It goes on by itself after a break, after a restart of the app,
  the next morning when the count of the day is used up, and when your subscription opens again. Home shows when.
- An agent that stops before its task is finished is told to go on, instead of the task being given up.
- Memory: a fact that was replaced by a newer one no longer gives an error, and a fact you add counts at once. The
  page shows facts in plain words, with Change and Forget.
- Applications no longer stop on very long pages with "not in the latest snapshot". The check now always knows
  the whole page.
- Home keeps the whole conversation instead of only the last question. Long tasks no longer push messages
  away, long answers are no longer cut, and the clone remembers the conversation after a restart.
- Answers of the clone show real tables, lists and links instead of their signs, and the message box no
  longer covers them. The clone also answers in fewer words.
- Reading aloud leaves out formatting signs, addresses and tables. Every sound switch changes the same
  setting.
- A task with several actions no longer stops early because of the pause between two of them.
- Questions with a question mark or extra words now find facts and documents. Before, every word had
  to match.
- Uploading a deleted document again brings it back instead of hiding it.
- A stored dark theme no longer flashes light while the page loads.
- Read replies aloud now also reads the reply to messages typed in Chat and on the
  agent board, not only spoken ones. It picks an installed English or German voice,
  waits for the browser's voice list, and shows why speech failed. New Test voice button.

## [0.2.0] - 2026-12-16

### Added

- Search by meaning: a local multilingual embedding model (English and German),
  downloaded on request with checksum verification, indexes documents in the
  background; search returns meaning-based matches first. Settings show the state.
- Voice for the agent and Chat: push-to-talk with automatic stop, English and German,
  local transcription with whisper.cpp, an "I heard" check before sending, spoken
  commands (stop, pause autopilot, mute), optional spoken replies, hands-free mode,
  audio never stored.
- Browser-first agent for LinkedIn and Gmail: task queue, submission limits (daily
  cap, pacing, breaks), autopilot switch, automatic pause on a site warning.
- Agent board as the landing view, with Start and Stop, a live timeline of every
  agent step and error, an owner chat box, task strips and a task detail drawer
  (what was asked, result, answers the agent chose itself, errors, activity, cost,
  "Run again").
- Session runner that drives the owner's own signed-in Chrome profile, relays
  owner instructions into the running session, recovers tasks left running by a
  restart, and honors Stop at any moment.
- Central chat agent with audited tools over the app's data: profile, tasks,
  runner, limits, activity log, memory facts, documents, goals and cases. Every
  data-changing tool call is written to the audit log first.
- Standing owner profile and "paste anything to fill my profile".
- Event log with live Server-Sent Events stream and chat endpoint.
- Smoke test (`pnpm smoke`), workspace version tooling (`pnpm versions:check`),
  security workflow (dependency audit, secret scan), Dependabot configuration.
- MIT license; design brief for the interface and theme work.
- Local voice transcription: `GET /api/voice/status` and
  `POST /api/voice/transcribe` (owner session + CSRF, 5 MB raw audio) using a
  local `whisper.cpp` process (English) with configurable executable, model,
  and ffmpeg paths ([docs/22-voice-plan.md](docs/22-voice-plan.md)).

### Changed

- CI runs on GitHub-hosted runners with pinned actions and read-only token
  permissions.
- The repository is public; outside contributors' workflows need approval.

### Fixed

- A stop pressed while the browser was still opening is now honored.
- An event-stream read failure ends the stream cleanly instead of risking a crash.

### Removed

- The superseded OAuth and API integrations for Gmail and LinkedIn: the
  "Mail & Jobs" screen and its routes, the Gmail OAuth flow and its loopback
  callback route, the Gmail API client, the encrypted at-rest refresh-token
  store, and the mail/jobs integration services. Gmail and LinkedIn now run
  only through the browser agent
  ([docs/20-browser-agent.md](docs/20-browser-agent.md)). Database tables and
  migrations are unchanged.

## [0.1.0]

Initial implementation: foundations, memory core, authority, conversations and
domains, operations, provider execution, and the first Gmail and LinkedIn
connector.
