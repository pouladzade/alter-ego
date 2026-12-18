# Operations implementation (Stage 5)

Established 2026-12-13. This document records what the installer, launcher,
operations CLI, backup/restore, and retention actually implement in V1, and the
honest limits that remain. It complements the intended behavior in
[11 — Installation and operations](11-installation-operations.md); nothing here
claims a capability that has not been tested.

## Installer and launch (Linux-first)

- `tools/install.sh` installs a **bundled, pinned Node.js LTS** runtime into a
  local `.runtime/` directory (not a system/global install) and builds the
  application, including the native `better-sqlite3` and `sqlite-vec`
  extensions via the workspace `allowBuilds` config. No global developer Node
  setup is required. The bundled runtime pins **Node.js 22.24.0** (the latest
  "Jod" LTS), because the pinned package manager (`pnpm` 11.9.0) requires
  Node >= 22.13; a system Node is reused only when it also ships `corepack`,
  since official Node >= 25 distributions dropped corepack.
- The installer **fails closed on checksum**: it never installs a runtime whose
  SHA-256 could not be verified. The expected hash can be pinned locally via
  `ALTER_EGO_NODE_SHA256`; otherwise it is fetched from the authoritative
  `SHASUMS256.txt` and a failed download aborts the install (no silent corrupt
  download).
- The installer enables the pinned `pnpm` (from `packageManager`) via corepack
  inside the bundled runtime, so the `pnpm` shim lives beside the bundled Node
  binary.
- `tools/launch.sh` is the **one-command start**: it builds the static frontend
  if needed and runs the API from the bundled runtime, which serves the built
  frontend from the same process. It puts the bundled runtime's bin directory on
  `PATH` so the same `pnpm`/Node are used, and it **supervises** the process
  with bounded backoff on unexpected exit and stops cleanly on
  SIGTERM/SIGINT.
- The service binds to loopback only (see `apps/api/src/main.ts`); state lives
  in the OS user-data directory (see `packages/storage/src/data-dir.ts`), never
  in the repository.

**Honest limits:**

- The launcher supervises only the API process. The browser agent (see
  "Browser agent" below) starts Chrome detached and leaves it running; it is
  not a supervised helper. The provider adapter gate remains open: live
  provider login and smoke are unexercised, and the app reports that
  honestly.
- `tools/install.sh` downloads the Node runtime on first run and therefore
  needs network access. It has been exercised end-to-end on a clean linux-x64
  checkout (see "Clean-target validation" below); other platforms and targets
  remain unmeasured.

### Clean-target validation (2026-12-13)

`tools/install.sh` was run from a clean checkout in an isolated temporary
directory on this linux-x64 host with **no preinstalled project `node_modules`**
and only synthetic state (no global config, no personal accounts). Result:
install downloaded the pinned Node 22.24.0 runtime, verified its SHA-256 against
the authoritative `SHASUMS256.txt`, enabled the pinned pnpm via corepack,
installed dependencies from the frozen lockfile, and built the application
(including the native SQLite extensions) — exit 0. `tools/launch.sh` then
started the supervised API on loopback, `GET /api/health` returned
`status: ok` with `migrationsApplied: 5`, restore was denied while the API was
idle and succeeded after it exited, and the API stopped cleanly on SIGTERM.

## The app that always runs (service)

On the owner's laptop the app is a service of their desktop session. It starts at sign-in, starts again after a
crash, and does not depend on any window or terminal. `tools/desktop/deploy.sh` installs the committed version:

1. It builds that commit in its own folder under `~/.local/lib/alter-ego/releases/`, with its own copy of Node, and
   runs the smoke test there. A version that fails is never used.
2. It points `current` to the new folder and tells the running app. The app ends at the next moment without a task in
   hand and without an answer being written (`SIGUSR2`, `end-when-quiet.ts`), and the service starts the new version.
   A queue goes on by itself.
3. It keeps the version before. `tools/desktop/deploy.sh --back` returns to it. The database is shared: going back
   over a version that changed the database is not supported.

The running app and its pages always come from the same version. The service reads `~/.alter-ego/voice/env.sh` and, for
anything else, `~/.config/alter-ego/env.sh`. Chrome stays open when the app is updated or stopped.

| To                  | Command                                                               |
| ------------------- | --------------------------------------------------------------------- |
| See how it is doing | `systemctl --user status alter-ego`                                   |
| Stop, start         | `systemctl --user stop alter-ego`, `systemctl --user start alter-ego` |
| Read its messages   | `journalctl --user -u alter-ego`                                      |
| Remove it           | `systemctl --user disable --now alter-ego`                            |

It does not work while the laptop sleeps or nobody is signed in. `tools/launch.sh` stays for other computers.

## The window on the desktop

`apps/desktop` is a small Electron program that shows the pages of the running app. Nothing works inside it: closing or
quitting it never stops the clone. `deploy.sh` installs it with the app (`tools/desktop/install-window.sh`).

- **Window:** "alter-ego" in the app menu. Closing hides it. It shows only `http://127.0.0.1:3000`; other links open in
  the browser. It gives that page the microphone and no other permission. The page runs in the sandbox and reaches the
  window only through four functions (`packages/shared/src/desktop.ts`).
- **Signed in:** until you sign out there. A browser tab still asks for the passphrase after one hour.
- **Icon near the clock:** starts at sign-in. It shows ready, working, needs you, problem, or not running, and its menu
  opens the window, starts a talk, and stops the work. The page reports the state; signed out, it shows "Signed out".
- **Key to talk:** Ctrl+Alt+Space, from every program. It opens a small window that listens. What was heard is sent after
  3 seconds unless you choose Edit or Discard; the answer is shown and read aloud. A second press ends the sentence,
  Escape closes. It is a GNOME shortcut, so change it in Settings, Keyboard, Custom Shortcuts.
- **Updates:** the window changes to a new version by itself when nobody uses it and it does not listen or speak.

**Once, on Ubuntu:** Ubuntu allows the sandbox only to programs it knows by name. Without this permission the window
cannot start, and it is never started without the sandbox instead. The first time you open it, it asks for this and then
for your password. If you refuse, the app opens in the browser. The same by hand:

```bash
sudo install -m 644 ~/.local/lib/alter-ego/current/tools/desktop/apparmor-alter-ego-window /etc/apparmor.d/alter-ego-window
sudo apparmor_parser -r /etc/apparmor.d/alter-ego-window
```

To remove it: delete `alter-ego.desktop` in `~/.local/share/applications` and `~/.config/autostart`, the shortcut in
Settings, and the file above. For development: `ALTER_EGO_URL` (only this computer) and `ALTER_EGO_WINDOW_DIR`.

## Operations CLI

`pnpm ops <command>` (builds `@alter-ego/storage` then runs
`packages/storage/dist/cli.js`):

| Command        | Purpose                                                                |
| -------------- | ---------------------------------------------------------------------- |
| `backup`       | Consistent database + vault backup (`--output`, optional passphrase).  |
| `restore`      | Verify and restore a backup (`--backup`, optional passphrase).         |
| `verify`       | Verify manifest hashes and internal consistency without writing.       |
| `retention`    | Reclaim tombstoned vault blobs (respects active backup pins).          |
| `release-pins` | Release abandoned backup pins after confirming no backup is in flight. |
| `doctor`       | Print installation diagnostics and honest capability status.           |

The backup/restore/verify passphrase is supplied via `--passphrase-file
<path>`, `--passphrase-env <var>`, `--passphrase-stdin`, or
`--passphrase-prompt` (interactive, echo hidden). These sources never put the
passphrase in the process listing. A legacy `--passphrase <pw>` argument still
works but prints a warning, because argv is visible to other local processes.

## Backup and restore

Backups capture the SQLite database and the private vault as one consistent
unit, exactly as required by [11](11-installation-operations.md):

1. A **backup pin** is recorded in the live database so retention defers
   physical blob deletion for the duration of the copy (active version pinning).
2. The database is snapshotted with the SQLite backup API and WAL is
   checkpointed as part of the snapshot.
3. Because the snapshot is taken while the pin is active, the backup's own pin is
   **released inside the snapshot** before it is hashed and encrypted, so a
   restored database never reintroduces an unreleased pin that would make
   retention fail closed forever. Only the backup's own pin is released; any
   other pin captured in the snapshot is left untouched.
4. Every vault blob referenced by a non-tombstoned file version is copied and
   recorded in a `manifest.json` with its plaintext SHA-256 and byte size.
5. The live pin is released in a `finally` block only after every vault blob has
   been copied, and the database copy, manifest, and vault snapshot are stored
   together.

`createBackup` is **fail-closed about the filesystem**: it refuses a missing
source database (never silently creates an empty one), refuses an existing
output directory (never deletes unrelated user files), rejects an output nested
inside the data directory and vice versa, builds the backup in a staging
directory beside the destination, and publishes it (atomic rename) only after
the staged backup has been fully written and verified. A failure leaves no
half-written backup behind.

The manifest records the app version, a SHA-256 of the database snapshot, and
the per-file hashes. The manifest is treated as **untrusted input**: its shape,
hash formats, per-entry paths (confined to `vault/<2hex>/<64hex>` derived from
the hash), duplicate entries, and the pinned database file name are all
validated before any file is read or written, so a crafted manifest cannot cause
path traversal or arbitrary reads/writes.

**Restore verifies every hash and size, then checks that the database snapshot
references only vault blobs present in the backup**; a mismatched
database/vault pair is rejected rather than silently mixed. Restore builds the
restored state in a staging directory beside the target, rejects restoring over
an actively used database (see the lifecycle lock below), and swaps the staged
result into place only after re-verifying it — with the previous directory
renamed aside and restored on rollback if the swap fails. A passing restore
exercise is asserted in `packages/storage/test/backup-restore.test.ts`, along
with the path-safety, manifest-validation, and active-process-rejection cases.

### Automatic backup before an update

When a new version has to change the database, it first copies it to
`update-backups/before-update-v<old>-to-v<new>-<time>.sqlite` in the data directory and checks
the copy. If that fails, the database is not changed and the app does not start. The five newest
copies are kept. Document files are not part of it, because updates do not change them.

To go back: stop the app, install the older version, delete `alter-ego.sqlite`,
`alter-ego.sqlite-wal` and `alter-ego.sqlite-shm` in the data directory, and copy the backup to
`alter-ego.sqlite`.

### Lifecycle lock (restore cannot overwrite a live installation)

The application holds an **interprocess lifecycle lock for its entire process
lifetime**, and restore refuses to overwrite an installation whose lock is held.
The lock is implemented in `packages/storage/src/lifecycle-lock.ts` as a
dedicated SQLite file (`.alter-ego.lock`) opened in **rollback journal mode**
with an `IMMEDIATE` transaction kept open for the process lifetime. In rollback
mode SQLite's `RESERVED` lock is a real POSIX advisory (`fcntl`) lock on the lock
file, so it is held even while the application is idle — unlike a transient
`BEGIN EXCLUSIVE` on a WAL database, which could slip past an alive-but-idle
process. The lock never relies on a PID or on a lockfile's mere existence, and
the operating system releases it automatically when the holding process dies,
so a stale lock file left behind by a crash cannot block a restore forever.
Restore **fails closed**: if the lock file cannot be opened or its lock state
cannot be determined, the restore is refused with a precise diagnostic.

The API acquires the lock on startup (`apps/api/src/main.ts`) before it begins
listening, and releases it on clean shutdown; `GET /api/health` and the loopback
binding are unchanged. This behavior is covered by unit tests and was verified
end-to-end: restore is denied while the API is idle, allowed after it exits, and
a leftover lock file does not block.

### Encryption decision (documented)

The long-term design is [26](26-file-system.md): stronger key derivation, encryption in
chunks, and no readable file hashes. What follows is what is built.

V1 supports an **optional passphrase** that encrypts the backup with
AES-256-GCM using a key derived with scrypt (random salt, recorded in the
manifest). Unencrypted backups are the default and live inside the owner-only
(`0700`) state directory. This matches the proposal in
[06](06-security-authority.md) and [13](13-decisions.md) with honest limits:
encryption protects against casual disk access, not against a process running
with the key loaded, and **a lost passphrase makes an encrypted backup
unreadable**. The UX remains optional and has not been reviewed by the owner.

## Retention and deletion propagation

- Tombstoning a vault file (see `VaultRepository.tombstoneFile`) immediately
  invalidates its passages **and its `passage_embedding` rows** and removes its
  FTS5 rows, so deleted content is filtered from search at once.
- `runRetention` physically reclaims content-addressed blobs that are
  referenced only by tombstoned files after a grace period (default 24h), but
  **never while a backup pin is active** and never for a hash still referenced
  by a live file (deduplicated blobs are preserved). Every removal appends a
  `retention_event` row for auditability; recovery is by restore.
- Uploading to the path of a deleted file creates a new file (new id, version 1).
  The deleted record stays deleted for good: it is renamed to a name no upload can
  produce (control characters are refused in upload names), so its versions stay
  out of lists, downloads and search, and retention still reclaims its stored file
  unless the new file has identical content. Screens that must name a deleted
  file (evidence) show its original name.
- **Fail closed on pins.** An unreleased `backup_pin` blocks deletion
  regardless of its age — a pin has no maximum age, so a long-running backup is
  never silently overtaken by a "stale pin" timeout. Because `createBackup`
  always releases its pin in a `finally` (and strips its own pin from the
  snapshot it publishes), the only way an unreleased pin ends up in a _live_
  database is a crash or kill. Recovery is **manual and explicit**:
  `pnpm ops release-pins` (or `releaseAbandonedBackupPins`) releases all
  unreleased pins only after the operator has confirmed no backup is still
  running; it is never invoked automatically.

## Browser agent

Gmail and LinkedIn run through the browser-first agent
([20](20-browser-agent.md)): the application is the control plane and a session
runner drives the owner's signed-in Chrome through the Playwright tools. This
section records the operational facts; every claim is what the code in
`apps/api/src/agent/` implements today.

### Configuration (environment variables)

The runner needs the installed Claude Code (signed in) and Google Chrome. All
settings are optional environment variables:

| Variable                    | Default                        | Purpose                                    |
| --------------------------- | ------------------------------ | ------------------------------------------ |
| `ALTER_EGO_CLAUDE_PATH`     | `claude` on `PATH`             | Claude Code executable                     |
| `ALTER_EGO_AGENT_MODEL`     | `claude-sonnet-5-5`            | Model when none is chosen in Settings      |
| `ALTER_EGO_BROWSER_PROFILE` | `~/.alter-ego/browser-profile` | Chrome profile holding your saved sign-ins |
| `ALTER_EGO_BROWSER_PORT`    | `9222`                         | Local debug port the agent attaches to     |
| `ALTER_EGO_CHROME_PATH`     | `google-chrome` on `PATH`      | Chrome executable                          |

The owner signs in to LinkedIn and Gmail once in that Chrome profile (a normal
window); the agent reuses the saved session and never sees a password.

### Browser profile and debug port

`browserConfig` (in `apps/api/src/agent/browser.ts`) resolves the profile
directory, the debug port, and the Chrome executable (searched on `PATH` as
`google-chrome`, `google-chrome-stable`, `chromium`, `chromium-browser`). Before
each session `ensureBrowser` probes `GET /json/version` on the CDP endpoint
`http://127.0.0.1:<port>`; when Chrome is not up it launches it detached as a
normal window (`--user-data-dir=<profile>`,
`--remote-debugging-port=<port>`, no automation flags) and waits up to 15 s for
the port. Chrome is left running after the task. The profile is browser state,
not application state: it lives outside the data directory, the sign-ins stay
in it, and it is not part of `pnpm ops` backups.

### Starting and stopping the runner

- Start and stop with the Start/Stop button in the header or with
  `POST /api/agent/runner/start` (owner session and CSRF token) and
  `POST /api/agent/runner/stop` (no session needed, own page only). Start returns immediately and the loop runs in the
  API process; only one task runs at a time and the oldest allowed task is
  claimed first.
- Stop interrupts the current session and the task is marked failed
  ("stopped by the owner"). A stop pressed while the browser was still opening
  is honored.
- The runner also stops by itself when the queue is empty or the autopilot switch
  is off; the reason is written to the event log.
- Pauses do not end a run. After the pause between two submissions, after a break, and when the subscription opens
  again, the runner goes on by itself; Home and Tasks show the time. During a break, reading may start. When the count of
  the day is used up, the run ends and the rest goes on the next morning at 8. Stop ends all of this.
- The submission limits (daily cap 20, 60 s between submissions, break after 10)
  are checked when a task starts and again at the moment of sending; reads are not rate
  limited ([20](20-browser-agent.md)).

### Restart behavior

A restart is not Stop. `runner_goes_on` in `app_meta` remembers that the queue was being worked through, and the
runner goes on after the start. The task in hand goes back in the queue when nothing had gone out. If it had already
pressed a final button, it is marked failed, its result becomes unclear, and it is not repeated. After a crash a task
starts again only once, because it may be what ended the app.

An agent that ends its turn without a result is told to go on, twice at most; then the task is marked failed. When the
subscription is used up, the task goes back in the queue instead of failing.

### Where problems are written down

- `logs/problems.jsonl` in the data directory (readable by the owner only) gets faults of the server, warnings of its
  parts, crashes, also before the app is up, and what the page in the browser reports. It is a file and not a
  table, so it works when the database does not. At 1 MB it becomes `problems.jsonl.old`.
- Email addresses, long keys, the home folder and everything after `?` in an address are taken out before
  writing. Requests that the caller got wrong (4xx) are not problems and are not written.
- Control, Problems shows these together with the errors of the experts from `agent_event`: the last 14 days, the same
  problem once, with how often and when. "Copy" gives a text to pass on. The chat agent reads the same list
  with `list_problems`.

### The system log

Everything the app does and notices, in one timeline: Control, Log. It is for finding out why something failed or
was slow. What the owner and the clone said stays in Activity; the log has only that it happened and how long.

- **Server** (`apps/api/src/logs/`): start, version and stop; every request with a number (`X-Request-Id`), its answer
  and how long it took. Changes, refusals, failures and slow answers (over 2 s) get a line each; quick reads are
  counted and written as one line every five minutes. What was sent is never written, and addresses lose what follows
  `?`. Nest's own messages and every problem of the Problems page are in it too.
- **Experts**: every step from `agent_event`, copied every two seconds: tools with their input (cut short) and how long
  they took, results, errors with their whole message, and the cost of a session.
- **Programs**: the local voice writes when it starts, how long it took to be ready and each answer, and when it fails
  its last 30 lines of output, which it otherwise keeps only in memory. Speech engines write how long they took.
- **Pages**: opened screens and load time, failed and slow calls with the same number as in the server, console
  errors and warnings, a page that was busy for 300 ms or more, network gone and back, microphone and voice failures.
  They are sent together every five seconds, an error at once (`POST /api/logs`, at most 100 at a time).
- **Window**: its own file in its folder (`~/.config/alter-ego-window/logs`), read together with the rest: start,
  the app running or not, pages that ended or hang, parts of Chromium that ended, refused permissions, updates. When
  the window cannot start at all, `open-window.sh` writes its exit code and its last 40 lines there.
- **Files:** `logs/system/<day>.jsonl` in the data directory, one entry per line, readable by the owner only. A file
  and not a table, so it works when the database does not. Days older than 14 are deleted. After 50 MB in one day only
  warnings and errors are written until midnight. Email addresses, long keys, the home folder and the ends of
  addresses are taken out.
- **Reading:** Control, Log, newest first: level (Everything, Normal, Warnings, Errors), part, period, words, Follow,
  "Copy shown". `GET /api/logs?level=&source=&q=&since=&before=&task=&limit=`. The chat agent reads it with
  `read_log`.

### Where events and audit rows are stored

- Every agent step and every owner chat message is one row in the `agent_event`
  table (migration `011-agent-events`: autoincrement id, ISO timestamps), served
  by `GET /api/agent/events` and streamed over
  `GET /api/agent/events/stream` (SSE).
- Data-changing owner actions and the chat agent's data-changing tool calls are
  rows in the `audit_log` table (migration `003-authority`). An assistant tool
  row (`assistant.tool.<name>`) is written before the tool runs; reads write
  none.
- Both tables live in the SQLite database in the data directory
  (`~/.local/share/alter-ego` on Linux, `ALTER_EGO_DATA_DIR` overrides) and are
  included in `pnpm ops` backups like everything else.

### Gate test with a real browser

`ALTER_EGO_BROWSER_TEST=1 pnpm --filter @alter-ego/api exec vitest run test/browser-gate.live.spec.ts`
runs the gate with the real browser tool and a Chrome with an empty temporary profile. Every
address leads to made-up pages on this computer. With `=model` the real agent does the tasks,
which uses the subscription. Run it after changing the gate or the browser tool version.

### Smoke test

`pnpm smoke` (run after `pnpm build`) boots the built API on a throwaway
temporary data directory and exercises the main routes end to end — health,
first-launch setup, the agent queue (create, list, validation), runner status,
the event log, and CSRF enforcement on state-changing calls — with no model, no
browser, and no network.

### Clone test

`pnpm clone-test` (after `pnpm build`) measures whether the chat answers as the owner would
([12](12-roadmap-validation.md), "The clone test"). It fills a temporary folder with the made-up person in
`tools/clone-test/synthetic.json` through the app's own services, then asks every question through
the chat path (the same prompt and turn runner, a reduced tool set, a fresh conversation per question) and prints a score per
group. The result is written as JSON under the data folder (`clone-test/`), or to `--out <file>`;
a path inside the repository is refused. `--questions <file>` uses the owner's own file in the same
format.

- **Default: pretend.** No model is asked. The owner's expected answers stand in, so only the file
  and the scoring are checked, and the output says so. The exit code is 1 when the file contradicts
  itself.
- **`--live`** asks the real model through the owner's Claude Code subscription and needs
  `ALTER_EGO_CLAUDE_PATH` or `claude` on the path. It never opens a browser or starts the runner,
  and the chat tools are cut down to reading the made-up person: profile, settings, facts, search,
  documents, goals, cases and runner status. All questions share one database, so the tools that
  show earlier questions and answers (`recent_events`, `list_tasks`), the ones that change the
  person (`update_profile`, `memory_add_fact`, `memory_correct_fact`, `memory_withdraw_fact`) and
  the ones that queue or start work or change limits (`add_task`, `cancel_task`, `start_runner`,
  `stop_runner`, `tell_browser_agent`, `update_settings`) are removed. Search is keyword-only there
  because the temporary folder has no embedding model.

### Backup

Back up the data directory — the SQLite database including `agent_task`,
`agent_event` and `audit_log`, plus the vault — with
`pnpm ops backup --output <dir>`; restore with `pnpm ops restore --backup <dir>`
after stopping the application (the lifecycle lock refuses an online restore).
See "Backup and restore" above. The Chrome profile under
`~/.alter-ego/browser-profile` is not part of these backups.

## Voice

Local push-to-talk speech to text ([22](22-voice-plan.md)) is implemented: the board's
message box and the Chat screen have a mic button (press to record; it stops when
you stop talking; an "I heard" card shows the text and nothing is sent unseen),
spoken commands (stop, pause autopilot, mute), optional spoken replies (below) and a
hands-free mode ([22](22-voice-plan.md)), on top of `GET /api/voice/status` (a capability check) and
`POST /api/voice/transcribe`, which accepts up to 5 MB of raw `audio/webm`,
`audio/wav` or `audio/ogg` (owner session and CSRF protected) and returns only
the transcribed text. The audio is written to a private temp directory,
transcribed by a local program, and deleted immediately
(also on failure); nothing is stored or logged beyond the returned text. WebM
and Ogg uploads are converted to 16 kHz mono WAV with ffmpeg before
transcription.

### Configuration (environment variables)

| Variable                      | Default  | Purpose                                                                    |
| ----------------------------- | -------- | -------------------------------------------------------------------------- |
| `ALTER_EGO_PARAKEET_PATH`     | _unset_  | `parakeet-cli` program of `whisper.cpp`                                    |
| `ALTER_EGO_PARAKEET_MODEL`    | _unset_  | Parakeet model file                                                        |
| `ALTER_EGO_WHISPER_PATH`      | _unset_  | `whisper-cli` program of `whisper.cpp`                                     |
| `ALTER_EGO_WHISPER_MODEL`     | _unset_  | Whisper model file                                                         |
| `ALTER_EGO_CHATTERBOX_PYTHON` | _unset_  | Python of the environment in which Chatterbox is installed                 |
| `ALTER_EGO_CHATTERBOX_MODEL`  | _unset_  | Folder with the Chatterbox model files                                     |
| `ALTER_EGO_FFMPEG_PATH`       | `ffmpeg` | Converts WebM/Ogg audio to WAV before transcribing                         |
| `ALTER_EGO_WHISPER_LANGUAGE`  | `auto`   | Language for Whisper until one is chosen in Settings: `auto`, `en` or `de` |

### Listening: two engines, one switch

The owner chooses Parakeet or Whisper in Settings, Voice. It holds from the next sentence. Without a choice the
first one that is set up is used: Parakeet, then Whisper. If the chosen one fails, the other takes the same
clip; Settings and the Problems page say so. One engine alone is enough.

Measured on the owner's laptop (2026-12-17, processor only, clips of 3 to 6 seconds, loading the model included):
Parakeet 0.5 to 0.6 s, Whisper small 4.7 to 5.2 s. Parakeet is therefore started once per clip; nothing stays
in memory. It uses about 700 MB while it works. Both missed the first language when it changed inside one clip.

The code is in `apps/api/src/voice/`: `engines.ts` (what differs per engine), `transcriber.ts` (choice and
stepping in), `wav.ts` (conversion), `command.ts` (starting a program). Another engine is one more entry there.

### Speaking: a local voice, and the browser's as a stand-in

The owner chooses in Settings, Voice, who reads replies aloud: Chatterbox (a natural voice for English and
German) or the browser's own voice. Without a choice Chatterbox is used when it is set up. The choice holds
from the next reply.

The owner also sets the speed there, from 0.75 to 2 times the voice's own pace (`PUT /api/voice/speaking/speed`,
kept with the choice of voice). The page plays Chatterbox's sound at that speed through an audio element, which
keeps the pitch, and gives the browser's voice the same rate. Each reading asks for the speed, so a change in
Settings or in another window holds from the next reply on.

- The page cuts a reply into parts and asks `POST /api/voice/speak` for each (up to 600 characters). It gets a
  WAV file, or 204 when the browser is to read. The next part is made while the one before is played, so the
  voice starts after the first sentence. Turning the sound off ends it at once.
- Chatterbox runs as one program that stays in memory, because loading takes much longer than speaking. It is
  started when the owner clicks into the message box, sends, or uses the microphone with the sound on
  (`POST /api/voice/speaking/prepare`), and ended ten minutes after the last sentence and with the app.
- When it fails, the browser's voice goes on from the same sentence and reads for five minutes, so that no reply
  waits for a broken start. Settings and the Problems page give the reason. Choosing the voice again tries at once.
- Text and sound are not stored or logged. The program gets no part of the app's environment except `PATH` and
  `HOME`, and is told to work without downloads.

Measured on the owner's laptop (2026-12-17, RTX 3060 with 6 GB): 13 s to get ready after a break, then 1 to 2 s for
a sentence, about twice as fast as it is played. It uses about 3.5 GB of the graphics card's memory while loaded.
Chatterbox puts an inaudible mark into its sound that says a computer made it.

The code is in `apps/api/src/voice/`: `speakers.ts` (what differs per voice), `local-worker.ts` (a program that stays
running), `text-to-speech.ts` (choice and failure); the program itself is `apps/api/workers/chatterbox.py`. On the page it
is `apps/web/src/voice/readAloud.ts`. Another local voice is one more entry in `speakers.ts` and one more program.

### Installing the engines

Needs `ffmpeg`, a C++ compiler and `cmake`. Keep everything outside the repository (for example under
`~/.alter-ego/voice/`). Build `whisper.cpp` from its repository:
`cmake -B build && cmake --build build --target parakeet-cli whisper-cli`.

- **Parakeet:** download `ggml-parakeet-tdt-0.6b-v3-q8_0.bin` (669 MB, CC BY 4.0, by NVIDIA) from
  `huggingface.co/ggml-org/parakeet-GGUF` and compare its SHA-256 with the one shown there.
- **Whisper:** download `ggml-small.bin` with the script in the `models/` folder and compare its SHA-1
  with the value in `models/README.md`.

- **Chatterbox** (MIT, by Resemble AI; needs an NVIDIA graphics card): create a Python 3.11 environment, install
  `setuptools<81` and `chatterbox-tts==0.1.7` (about 6 GB), and over it the source version that knows the v3 model:
  `pip install --no-deps --force-reinstall "git+https://github.com/resemble-ai/chatterbox@ab55923c27757c90cfcc407baa57dc25a7d25217"`.
  Download `ve.pt`, `t3_mtl23ls_v3.safetensors`, `s3gen.pt`, `conds.pt`, `grapheme_mtl_merged_expanded_v1.json` and
  `Cangjie5_TC.json` (together 3 GB) from `huggingface.co/ResembleAI/chatterbox` into one folder. Start it once with
  internet access (`ChatterboxMultilingualTTS.from_local(folder, "cuda", t3_model="v3")`); it puts a second copy of the
  last file where it looks for it.

Set the variables above before starting the app. A test: `parakeet-cli -m <model> -np -f samples/jfk.wav`.

## Diagnostics and honest capability status

`GET /api/health` reports real status: database, full-text search, vector
extension, embedding (available once the local model is downloaded and verified),
provider, browser, backup, and retention. The browser entry is out of date: it says
unavailable although the browser agent works. `pnpm ops doctor` prints the same
information from the command line. There is no telemetry and no fabricated
capability status.
