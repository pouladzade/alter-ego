# Provider execution

Specification established 2026-12-12; provider execution implemented 2026-12-13
and hardened 2026-12-13 after supervisor review. This document records the Stage
4A provider adapter: the Codex app-server client, the fail-closed per-run
isolation profile, per-run runtime/context handling, case-scoped authority,
persisted run status and usage, and the candidate memory claim mechanism.

This adapter serves case drafts and the Chat screen. The Agent board and the browser agent use a
different runtime ([20](20-browser-agent.md)); one agent for both is phase 5 of the roadmap
([12](12-roadmap-validation.md)). The provider boundary is in [02](02-architecture.md), the
authority rules in [06](06-security-authority.md).

## Adapter route and authentication

The initial ChatGPT-subscription adapter is the local Codex app-server
(`codex app-server --stdio`, verified at Codex CLI 0.177.4). The adapter speaks
the app-server JSON-RPC protocol (`initialize`/`initialized`, `account/read`,
`thread/start`, `turn/start`, `item/completed`, `turn/completed`,
`turn/interrupt`) and **requires** `account.type == "chatgpt"`; any other
account type fails closed and keeps the provider unavailable. No API key is
copied or scraped, and all API-key/session-token environment keys are scrubbed
before the child process is launched.

Every run launches the app-server with `HOME` and `CODEX_HOME` pointed at a
persistent, owner-only **isolated provider home** (`<dataDir>/codex-home`) that
is separate from the owner's normal `~/.codex`. Because it starts empty and is
never populated from `~/.codex`, the child cannot inherit the owner's
`config.toml`, permission profiles, MCP servers, or `auth.json`. Codex login for
the provider is therefore **owner-initiated against this isolated home**
(`CODEX_HOME=<path> codex login`); the application never copies or reads auth
tokens out of the owner's normal `~/.codex`.

## Isolation profile (fail-closed, per-run)

Every run generates a **fresh random permission profile id**
(`alter-ego-<16 hex>`) rather than a stable name, so a same-named profile in any
inherited config can never be merged into the provider's grants. The generated
id is verified back from `thread/start` before any personal data is written.

| Setting                                                 | Value                                               |
| ------------------------------------------------------- | --------------------------------------------------- |
| `default_permissions`                                   | freshly generated `alter-ego-<random>`              |
| filesystem `:root`, `:minimal`, `:tmpdir`, `:slash_tmp` | `deny` / `read` (minimal) / `deny` / `deny`         |
| filesystem owner home (`~`)                             | `deny`                                              |
| filesystem isolated home                                | `deny` (also set as `HOME`/`CODEX_HOME` in env)     |
| filesystem alter-ego data dir                           | `deny`                                              |
| filesystem per-run context dir (`/var/tmp/…`)           | `read`                                              |
| filesystem per-run runtime dir (`/var/tmp/…`)           | `write`                                             |
| `network.enabled`                                       | `false`                                             |
| `apps`, `browser_use`, `computer_use`                   | disabled                                            |
| MCP                                                     | neutralized by the empty isolated home              |
| `web_search`                                            | `disabled`                                          |
| `sandbox_mode`                                          | `read-only`                                         |
| `approval_policy`                                       | `on-request` (all server-initiated requests denied) |

MCP is neutralized by the isolated home, not by name: Codex CLI 0.177.4 has no
`--disable mcp`, `mcp_servers={}` does not clear inherited entries, and a named
`mcp_servers.NAME.enabled=false` cannot safely discover arbitrary inherited
names without starting untrusted MCP. With an empty isolated home there is no
inherited config, so no untrusted MCP server can start — including during the
preflight probe.

### Effective config verification (fail-closed)

Because the isolated home is persistent and owner-writable, it could later
acquire a `config.toml` (MCP servers, apps, or extra permissions). Before any
app-server starts — even for the preflight probe — the adapter fails closed if
the isolated home contains an unexpected config file (`config.toml`,
`config.json`, `mcp.json`, `settings.json`, `AGENTS.md`, `SKILL.md`, or any
`*.toml`, `*.yaml`, or `*.yml`), a tool configuration directory (`mcp`,
`plugins`, `marketplaces`, `skills`, `hooks`, or `agents`), an unreadable
directory, or any symlink (a symlinked `auth.json` or config file could point
outside the isolated home at the owner's real auth/config, so it is rejected,
never followed). `auth.json` from owner-initiated login is allowed only as a
regular file; Codex-generated state files may also be present.
The isolated home directory itself must also be a real directory, not a
symlink.

Once started, the adapter reads the effective config via `config/read` and
verifies it reflects the narrow isolation **before any personal context is
written**. The verified shape matches Codex CLI 0.177.4 measured against the
real CLI flags with an empty dedicated `CODEX_HOME`: `mcp_servers` empty;
`features.apps`/`features.browser_use`/`features.computer_use` all `false` (the
top-level `apps`/`browser_use`/`computer_use` keys are `null`, not booleans);
`web_search` disabled; the freshly generated `default_permissions` profile
active; its `permissions.<profile>.network.enabled` false; and its
`permissions.<profile>.filesystem` carrying the expected grants/denies
(`:minimal` read, `:root`/`:tmpdir`/`:slash_tmp` denied, the per-run context
dir read, and the per-run runtime dir write). Any required field the config
does not expose — or any unexpected read/write grant beyond the expected set —
is reported as **isolation unproven** and the run is blocked.
`glob_scan_max_depth: null` is recognized as Codex scanner metadata rather
than a path grant; any other unexpected non-deny filesystem entry blocks. The
adapter never assumes a capability is disabled just because the field is absent, and never
treats a missing field as a passed check. Reasons never include config values,
file contents, or credentials. The effective OS sandbox (`sandboxType` and the
single writable root) is additionally verified from `thread/start`.

### Deny-root collapse

The isolated Codex home lives under the app data dir, which lives under the
owner home in a normal install. Denying a parent and then explicitly denying a
descendant (home → data dir → isolated home) can make bwrap fail, so the adapter
emits only the **minimal deny roots**: the owner home, the data dir (only when
outside the home), and the isolated home (only when outside the data dir). A
covered child stays denied because its ancestor remains in the set — the home
and app-data denies are never weakened.

The **effective** sandbox is `workspaceWrite`: the write grant to the
binary-only runtime directory makes the thread writable even though the config
sandbox mode is `read-only`. This is reported honestly (`effectiveSandboxMode`)
rather than claiming read-only containment. The adapter fails closed — it
refuses to run a turn unless the active permission profile is the generated id,
the effective sandbox is `workspaceWrite`, network access is off, and the single
writable root is the per-run runtime directory.

## Per-run runtime and context

- The runtime is a **fresh copy** of the Codex standalone install's `bin/`,
  `codex-resources/`, `codex-path/`, and `codex-package.json` — **never**
  `auth.json`, `config.toml`, tokens, history, or logs. It is created under
  `/var/tmp`, owned by the owner (`0700`), and wiped on completion or error.
- The context directory is fresh, owner-only, and contains **only**
  app-authorized scoped evidence (materialized from grant-checked context). It
  is wiped on completion or error. The isolated provider home is persistent (so
  owner-initiated login survives across runs) and is never wiped.
- No shell command is constructed from model text; the model is instructed to
  read only `context.md` inside the granted context directory.

## Context assembly and authority

Context is assembled against a **stable case-scoped principal** (`case:<caseId>`).
Before ANY case data or memory enters the provider prompt/context, the principal
must hold current `read` + `process` grants **on the case itself**; otherwise the
run is persisted as blocked and zero case data is sent.

Memory is **claim-granular**, not subject-granular. A claim is included only when
the principal holds current `read` + `process` grants **on that specific claim
ID** (`resourceKind = claim`, `resourceId = claim.id`). A subject-level grant no
longer unlocks any claim, so two claims on the same owner subject stay
independent: granting one never exposes the other (for example, granting a
`job_title` claim never exposes a `health` claim on the same owner). There is
**no implicit global memory** and no implicit owner memory.

An owner API/UI path grants this access:
`POST /api/provider/grant-case-access` accepts a `caseId` and a list of
`claimIds`. It creates `read` + `process` grants on the case (case processing)
and, for each selected claim, on that claim (selected memory). Each selected
claim is validated to exist, belong to the owner subject, and be current
(accepted, not superseded, not expired); an invalid or foreign claim is
rejected. The UI shows a claim selection list so the owner chooses exactly which
claims to share. Without a grant the provider receives no case fields or claims.
Direct owner chat text remains explicit input, but no implicit memory is
attached.

Candidate memory claims proposed by the provider are stored as `candidate_claim`
rows and have **no authority until the owner accepts them**; acceptance
materializes a real accepted claim through the existing claim repository.
Provider output never grants authority. In the current adapter no automatic
extraction is implemented: candidate claims are always empty and the UI reports
this truthfully.

## Runs, usage, cancellation

- `provider_run` persists one bounded turn (kind `chat` or `draft`) with its
  terminal state (`queued`/`running`/`completed`/`failed`/`cancelled`), blocked
  reason, and error.
- `provider_usage` records audited model/token usage per run. Usage is recorded
  only when the model name and both token counts were actually observed;
  otherwise it is null and never fabricated (no `model='unknown'` /
  zero-token placeholders).
- Cancellation aborts the in-flight turn (propagating `AbortSignal`, sending
  `turn/interrupt`, and failing closed on timeout). A cancelled run is marked
  `cancelled`, never assumed successful. A turn that times out or loses the
  process is never reported as completed.

## Draft runs

`POST /api/provider/draft` runs one bounded job/email draft: it requires a case
processing grant, assembles only grant-authorized context and evidence, calls
the provider, and materializes an `editing` draft (subject/recipient/target are
synthetic placeholders; no dispatch). The draft records the claim IDs it
assumed, and the case event log records provenance (`DraftCreated` with `runId`
and `claimIds`).

## Honest limits

- Provider availability is `available` only when the isolation probe reproduces
  the required OS sandbox; otherwise it is `blocked` (runtime exists but
  isolation did not reproduce) or `unavailable` (no supported runtime), and the
  adapter fails closed with an exact diagnostic. Permissions are never silently
  relaxed.
- Browser/email dispatch remains disabled; there is no external effect.
- Automatic memory extraction is not implemented; the provider does not propose
  candidate claims, and structured output is not claimed.
- Codex login for the isolated provider home is owner-initiated; the
  application never copies or scrapes auth tokens. The isolated-home login flow
  itself has not been exercised against a live account during development.
- The live smoke test (`provider.live.spec.ts`) is opt-in
  (`ALTER_EGO_LIVE_PROVIDER_TEST=1`) because it makes a real ChatGPT turn, and
  uses only a synthetic marker. It still requires owner-initiated login to the
  isolated home and has not been run against a live account during development;
  it is not claimed to have passed.
- The `config/read` field mapping was measured against Codex CLI 0.177.4 with
  the real CLI flags and an empty dedicated `CODEX_HOME` (no login required for
  `config/read`): `mcp_servers={}`, top-level `apps`/`browser_use`/
  `computer_use` null with `features.*=false`, `web_search="disabled"`,
  `default_permissions` set, and `permissions.<profile>.network.enabled=false`
  plus `permissions.<profile>.filesystem`. The parser and its synthetic fixture
  match this shape; an unexposed or unexpected field still keeps the provider
  `blocked` rather than claiming isolation.
