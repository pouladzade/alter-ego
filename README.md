# alter-ego

A digital clone of its owner that runs on the owner's own laptop: one core that knows who
you are, experts you install like apps, and limits only you can loosen.

Start with the [project documentation](docs/README.md), above all the
[product](docs/01-product.md), the [expert platform](docs/27-expert-platform.md) and its
[specification](docs/28-expert-specification.md), the
[file system](docs/26-file-system.md), and the [roadmap](docs/12-roadmap-validation.md).

**Direction:** skills are installable `.expert` files instead of fixed code, each with a page
built from its own JSON. Jobs and email already run this way. You can read every
expert's file in an editor, install one, and change your own. Designed but not built: a sealed vault for secrets, and exporting the whole clone as one `.ego` file.

**What works today:** the foundations, memory core, authority, conversations, domains,
operations and provider layers are implemented, and Gmail and LinkedIn now run
through a **browser-first agent**: a dashboard (conversation, one page per expert, task queue, limits, autopilot
switch, live timeline, task detail), a session runner that drives the owner's own
signed-in Chrome, and a central chat agent that can read and change the app's
data with audited tools. Every operation has two doors, manual screens and chat,
over the same services. See [docs/20-browser-agent.md](docs/20-browser-agent.md).
Remaining work is tracked in
[docs/memory-bank/progress.md](docs/memory-bank/progress.md).

## Develop

- Requires Node.js 22 LTS and pnpm (pinned via `packageManager`).
- `pnpm install` — install dependencies.
- `pnpm dev` — build the web UI and start the API (serves the UI and API from
  one process on `http://127.0.0.1:3000`).
- `pnpm check` — lint, typecheck, test, build, format check, and docs checks.
- `pnpm smoke` — boots the built app on a temporary data directory and exercises
  the main routes (run after `pnpm build`).
- `pnpm versions:check` — every workspace package is on the same version.

### Browser agent configuration

The agent needs the installed Claude Code (signed in) and Google Chrome. It uses
your existing Claude login; no API key is required. Optional environment
variables:

| Variable                    | Default                        | Purpose                                    |
| --------------------------- | ------------------------------ | ------------------------------------------ |
| `ALTER_EGO_CLAUDE_PATH`     | `claude` on `PATH`             | Claude Code executable                     |
| `ALTER_EGO_AGENT_MODEL`     | `claude-sonnet-5-5`            | Model for the chat agent and the runner    |
| `ALTER_EGO_BROWSER_PROFILE` | `~/.alter-ego/browser-profile` | Chrome profile holding your saved sign-ins |
| `ALTER_EGO_BROWSER_PORT`    | `9222`                         | Local debug port the agent attaches to     |
| `ALTER_EGO_CHROME_PATH`     | `google-chrome` on `PATH`      | Chrome executable                          |

Sign in to LinkedIn and Gmail once in that Chrome profile (a normal window); the
agent reuses the saved session and never asks for passwords.

## Voice transcription

Speech to text runs locally with `whisper.cpp` (English). Configure it with the
optional environment variables below and check `GET /api/voice/status` to see
whether the executable and model are present.

| Variable                  | Default  | Purpose                                            |
| ------------------------- | -------- | -------------------------------------------------- |
| `ALTER_EGO_WHISPER_PATH`  | _unset_  | `whisper.cpp` executable                           |
| `ALTER_EGO_WHISPER_MODEL` | _unset_  | Whisper model file path                            |
| `ALTER_EGO_FFMPEG_PATH`   | `ffmpeg` | Converts WebM/Ogg audio to WAV before transcribing |

## Install and run (Linux-first, no developer Node setup)

- `./tools/install.sh` — bundle a pinned Node.js LTS runtime locally and build
  the app (including native sqlite extensions).
- `./tools/launch.sh` — one-command start with supervision.

## Backup, restore, and operations

- `pnpm ops backup --output <dir> [--passphrase <pw>]` — consistent backup.
- `pnpm ops restore --backup <dir> [--passphrase <pw>]` — verified restore.
- `pnpm ops retention` and `pnpm ops doctor` — retention and diagnostics.

For development, read [AGENTS.md](AGENTS.md) and the
[engineering standards](docs/10-engineering.md).
