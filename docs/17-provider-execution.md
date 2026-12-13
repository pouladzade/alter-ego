# Provider execution

Specification established 2026-12-12; provider execution implemented 2026-12-13.
This document records the Stage 4A provider adapter: the Codex app-server
client, the proven narrow isolation profile, per-run runtime/context handling,
persisted run status and usage, and candidate memory claims.

## Adapter route and authentication

The initial ChatGPT-subscription adapter is the local Codex app-server
(`codex app-server --stdio`, verified at Codex CLI 0.177.4). The adapter speaks
the app-server JSON-RPC protocol (`initialize`/`initialized`, `account/read`,
`thread/start`, `turn/start`, `item/completed`, `turn/completed`,
`turn/interrupt`) and **requires** `account.type == "chatgpt"`; any other
account type fails closed and keeps the provider unavailable. No API key is
copied, and all API-key/session-token environment keys are scrubbed before the
child process is launched.

## Isolation profile (proven)

Every run launches the app-server with the named permission profile
`alter-ego-narrow`:

| Setting                                                 | Value                                               |
| ------------------------------------------------------- | --------------------------------------------------- |
| `default_permissions`                                   | `alter-ego-narrow`                                  |
| filesystem `:root`, `:minimal`, `:tmpdir`, `:slash_tmp` | `deny` / `read` (minimal) / `deny` / `deny`         |
| filesystem home dir (`~`)                               | `deny`                                              |
| filesystem alter-ego data dir                           | `deny`                                              |
| filesystem per-run context dir (`/var/tmp/…`)           | `read`                                              |
| filesystem per-run runtime dir (`/var/tmp/…`)           | `write`                                             |
| `network.enabled`                                       | `false`                                             |
| `apps`, `browser_use`, `computer_use`                   | disabled                                            |
| `mcp_servers.playwright.enabled`                        | `false`                                             |
| `web_search`                                            | `disabled`                                          |
| `sandbox_mode`                                          | `read-only`                                         |
| `approval_policy`                                       | `on-request` (all server-initiated requests denied) |

The **effective** sandbox is `workspaceWrite`: the write grant to the
binary-only runtime directory makes the thread writable even though the config
sandbox mode is `read-only`. This is reported honestly (`effectiveSandboxMode`)
rather than claiming read-only containment. The adapter fails closed — it
refuses to run a turn unless the active permission profile is
`alter-ego-narrow`, the effective sandbox is `workspaceWrite`, network access is
off, and the single writable root is the per-run runtime directory.

## Per-run runtime and context

- The runtime is a **fresh copy** of the Codex standalone install's `bin/`,
  `codex-resources/`, `codex-path/`, and `codex-package.json` — **never**
  `auth.json`, `config.toml`, tokens, history, or logs. It is created under
  `/var/tmp`, owned by the owner (`0700`), and wiped on completion or error.
- The context directory is fresh, owner-only, and contains **only**
  app-authorized scoped evidence (materialized from grant-checked context). It
  is wiped on completion or error.
- No shell command is constructed from model text; the model is instructed to
  read only `context.md` inside the granted context directory.

## Context assembly and authority

Context is assembled through real `read` + `process` grant checks against a
worker/case grantee. There is **no implicit global memory**: with no active
grants the provider receives only the case summary, not owner claims. Candidate
memory claims proposed by the provider are stored as `candidate_claim` rows and
have **no authority until the owner accepts them**; acceptance materializes a
real accepted claim through the existing claim repository. Provider output never
grants authority.

## Runs, usage, cancellation

- `provider_run` persists one bounded turn (kind `chat` or `draft`) with its
  terminal state (`queued`/`running`/`completed`/`failed`/`cancelled`), blocked
  reason, and error.
- `provider_usage` records audited model/token usage per run.
- Cancellation aborts the in-flight turn (propagating `AbortSignal`, sending
  `turn/interrupt`, and failing closed on timeout). A cancelled run is marked
  `cancelled`, never assumed successful.

## Draft runs

`POST /api/provider/draft` runs one bounded job/email draft: it assembles only
grant-authorized context and evidence, calls the provider, and materializes an
`editing` draft (subject/recipient/target are synthetic placeholders; no
dispatch). The draft records the claim IDs it assumed, and the case event log
records provenance (`DraftCreated` with `runId` and `claimIds`).

## Honest limits

- Provider availability is `available` only when the isolation probe reproduces
  the required OS sandbox; otherwise it is `blocked` (runtime exists but
  isolation did not reproduce) or `unavailable` (no supported runtime), and the
  adapter fails closed with an exact diagnostic. Permissions are never silently
  relaxed.
- Browser/email dispatch remains disabled; there is no external effect.
- The live smoke test (`provider.live.spec.ts`) is opt-in
  (`ALTER_EGO_LIVE_PROVIDER_TEST=1`) because it makes a real ChatGPT turn, and
  uses only a synthetic marker.
