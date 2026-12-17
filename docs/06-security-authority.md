# Security and authority

Specification established 2026-12-12; reviewed 2026-12-17. Intended behavior, except where a
section says it is implemented.

## Threat model and honest limits

What the application protects: confidentiality of personal data, integrity of
decisions and approvals, and authorization of every external effect.

In scope: application-level checks enforced in code, scoped helper processes,
local origin security, and durable audit.

Honest limits:

- The design cannot defend against a compromised owner machine or an operating
  system level attacker.
- Working-directory and environment restrictions are configuration scoping,
  not filesystem isolation. The design distinguishes an enforced no-tool
  provider mode (the provider runtime has no filesystem tools to invoke) from
  an OS sandbox; V1 does not claim an OS sandbox is implemented.
- A model that violates instructions is mitigated by code-enforced checks, not
  by prompts. Every policy below has an implementation gate and a test
  ([12](12-roadmap-validation.md)).
- Disclosed data leaves the system's control; external sites may retain or
  mishandle it. What may go to whom is the owner's decision, by a limit, a sharing rule, or an
  approval.

## Full autonomy within limits

Owner decision, 2026-12-17. An effect can be authorised in two ways:

| Mode      | Authorised by                     | Bound to                              |
| --------- | --------------------------------- | ------------------------------------- |
| **Alone** | A `limit_rule` the owner set      | Effect, count, money, site, recipient |
| **Ask**   | An approval of this exact content | The snapshot hash, as described below |

Both pass the same limit gate, in code, at the moment of the effect, and both are
recorded in the effect ledger. The gate's twelve checks are in [28](28-expert-specification.md). This replaces "every external
effect needs an exact approval". Only the owner can loosen a limit; no model has a tool
for it.

**Today's gap (2026-12-17).** Limits are checked when a task starts, by its kind. Inside a
running session only the prompt restrains the browser agent, the chat agent can change the
limits, failed submissions are not counted, and a message relayed to a running read task
can ask it to send. Closing this is phase 1 of the roadmap
([12](12-roadmap-validation.md)) and comes before unattended use.

## Four separate checks

The limit gate is how `disclose` and `act` are decided for experts. `read` and `process` follow from
what the expert declared in `needs` and what the vault and field classes allow.

Authorization is four independent decisions, evaluated at the moment of use:

| Check    | Question                                     | Enforced before                       |
| -------- | -------------------------------------------- | ------------------------------------- |
| read     | May this run read this data?                 | Retrieval and context assembly        |
| process  | May this content enter a model call?         | Sending a provider request            |
| disclose | May this content be shown to this recipient? | Sending content to any external party |
| act      | May this external effect be performed?       | Any dispatch or site interaction      |

Cached "was allowed earlier" values are not authority. Every check result is
written to `audit_log` ([04](04-data-model.md)).

```mermaid
sequenceDiagram
    participant W as Worker run
    participant A as Authority
    participant M as Memory/Retrieval
    participant P as Provider adapter
    participant O as Outbox/Dispatch
    W->>A: evaluate(read) for context
    A->>M: fetch scoped data
    M-->>W: results with source refs
    W->>A: evaluate(process)
    A-->>W: allowed
    W->>P: provider call
    P-->>W: response
    W->>A: evaluate(disclose) for recipient
    A-->>W: allowed
    W->>A: evaluate(act) at dispatch time
    A->>A: re-check grants + approval hash
    A-->>O: authorized dispatch
    O-->>W: recorded
```

## Grants and revocation

A `grant` is scoped: grantee (run, agent, or case), permission, resource kind
and id, purpose, and validity interval ([04](04-data-model.md)).

- Revocation (`revoked_at`) takes effect immediately, including for queued but
  not yet dispatched actions.
- The revocation cutoff is the moment of send: a revoked or expired grant
  blocks an effect that has not yet been sent, but cannot undo a request that
  has already left the system — those are reconciled, not recalled.
- Dispatch performs a fresh grant evaluation; a revoked or expired grant
  produces a typed `StaleGrant` error and the action is blocked — there is no
  fallback escalation path for the model to take.
- The coordinator receives scoped results like any other agent; it has no
  implicit unlimited access ([02](02-architecture.md)).

## Approvals and payload integrity

An approval binds an exact payload via `approval_snapshot` (SHA-256 hash plus
fingerprint of recipients, target, and content) ([04](04-data-model.md)).

- Dispatch re-computes the hash and compares it against the approved snapshot.
  Any mismatch — a modified payload, recipient, or target — blocks the action
  and notifies the owner. Modified approved content never dispatches.
- Approvals can carry `valid_until`; an expired approval is rejected at
  dispatch the same way as a revoked grant.

## Isolation gates (implementation, not prompts)

Targets, not the state today. Today one signed-in browser profile serves LinkedIn and Gmail, and
there is no network allowlist. The shell capability adds a real sandbox
([27](27-expert-platform.md)).

| Gate                 | Requirement                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Process isolation    | Worker and helper processes get their own working directory, a restricted environment, and no default vault access. This scopes configuration and reduces accidental leakage; it is not filesystem isolation.                                                                                                                                                                                                                                                                  |
| Filesystem isolation | Not an OS sandbox in V1. Two honest mechanisms apply: (a) an enforced no-tool provider mode where the provider runtime has no filesystem tools to invoke, and (b) application-level write routing — writes are limited to designated per-run temp directories and vault writes go through the documents service only. These are process/application boundaries, not OS-level containment; a compromised process that can issue arbitrary syscalls is outside their protection. |
| Network isolation    | Egress is restricted to an allowlist per domain/run (provider endpoints, target sites the task requires).                                                                                                                                                                                                                                                                                                                                                                      |
| Tool allowlists      | A run can only invoke tools declared by its workflow definition and permitted by its grants.                                                                                                                                                                                                                                                                                                                                                                                   |
| Browser isolation    | Each account uses its own browser profile; cookies and storage never cross accounts ([07](07-agents-workflows.md)).                                                                                                                                                                                                                                                                                                                                                            |

Each gate ships with a test that demonstrates the restriction holds, and is a
review checkpoint in [12](12-roadmap-validation.md). Prompt-level "do not" text
is never accepted as enforcement.

## Local session and origin security

- The service binds to loopback initially. The UI is served with an
  authenticated session; session tokens are stored hashed in `owner_session`.
- Cookies use `SameSite` restrictions; state-changing endpoints require
  CSRF protection and origin checks.
- Remote phone access is a later authenticated deployment mode with TLS; a
  private network does not replace application authorization
  ([02](02-architecture.md)).

### Implemented local owner boundary (Stage 2)

First-launch setup and sign-in use a single owner passphrase as the onboarding
secret. The passphrase is never stored or logged: it is hashed with `scrypt`
using a per-installation random salt, and only the derived hash and salt are
persisted (`owner_credential`). Because the passphrase is required to reach any
sensitive route, a fresh installation cannot be taken over by an unauthenticated
local or remote caller.

- **Sessions.** On setup/sign-in the server issues a random session token and a
  session-bound CSRF token. Only their SHA-256 hashes are stored
  (`owner_session`); the raw tokens travel once in the `HttpOnly;
SameSite=Strict` cookie and the JSON response body respectively. The CSRF token follows
  from the session token (HMAC), so a second window of the same sign-in gets the same one and
  does not lock out the first. Every
  non-public request re-derives the hash and validates the session is present,
  non-revoked, and non-expired. A caller-supplied header or principal is never
  treated as proof of owner identity.
- **How long.** In a browser a session ends after one hour. In the desktop window it lasts until the owner signs out
  (owner's decision, 2026-12-17); it is renewed for 400 days each time the window loads the app. Who can use the
  unlocked laptop can then use the clone. The session token lies in the window's folder
  (`~/.config/alter-ego-window`), readable only by the owner's account, like the database.
- **First-launch bootstrap (origin/Host gate).** Public state-changing routes
  (`POST /api/auth/setup` and `/api/auth/signin`) are not exempt from origin
  checks. Each such request must (1) carry a loopback `Host` header on the
  effective (bound) port — this blocks DNS rebinding and Host spoofing and never
  trusts forwarded headers such as `X-Forwarded-Host`; (2) use a JSON content
  type, so `text/plain` and `application/x-www-form-urlencoded` form posts are
  rejected before body parsing; and (3) present a same-origin `Origin`
  (`http`, loopback host, effective port). A missing or invalid `Origin` is
  rejected outright, with one deliberate exception: the local CLI setup path
  may send a one-time bootstrap secret — written to a `0600` file in the data
  directory and printed to the console on first launch — in place of an
  `Origin`. A cross-site browser request cannot read that file or set the
  required header, so there is no silent insecure exception. The secret is
  invalidated once setup succeeds.
- **Setup atomicity.** Credential creation is a single
  `INSERT … ON CONFLICT DO NOTHING`; racing setup requests cannot both succeed —
  exactly one wins and the rest receive `CONFLICT`.
- **CSRF and origin.** State-changing methods require the `X-CSRF-Token` header
  to match the session's stored hash (constant-time comparison), and reject any
  non-loopback `Origin` header. Combined with `SameSite=Strict` cookies this
  blocks cross-site request forgery and cross-origin requests from other
  processes on the machine.
- **Desktop window.** The Electron window has the same rights as a browser tab: it signs in like one, shows only the
  loopback address, keeps the sandbox on, and exposes four functions to the page, none of which reads files or starts a
  program other than the app's own service ([16](16-operations.md)).
- **Loopback binding.** The API refuses to bind to a non-loopback host
  (`127.0.0.1`, `::1`, `localhost`); a public/network bind is not part of this
  deployment mode. Only `health` and the auth `setup`/`signin`/`status`
  endpoints are public; every memory, document, search, grant, approval, and
  audit route requires a validated session.

Honest limits: this authenticates the human owner at the application boundary,
not against a compromised owner machine or an OS-level attacker; it is not a
substitute for the later remote-access mode with TLS.

## Secrets and encryption (proposals with honest limits)

**Proposed**: provider credentials and keys are stored in the OS keychain or a
passphrase-encrypted configuration created by the installer, never in the
repository.

**Designed at-rest encryption** ([26](26-file-system.md)): original files are encrypted
per file. Documents and the vault have separate keys, each unlocked by the passphrase (scrypt) or
a printed recovery code. Documents unlock at sign-in. The vault (passwords, cards, identity,
deeds, health) needs the passphrase again or a one-task pass, and its text never enters the main
database. Text of ordinary documents, tax papers included, does. The main database itself stays readable, so full-disk encryption is the
required baseline. This protects a lost laptop or a leaked export, not a running,
unlocked app. Not built: today neither the database nor the document store is encrypted.

**AI models run at a provider.** Field classes decide what may be sent. Values such as
passwords, card numbers, passport numbers and IBANs are filled in by the app, never by the model,
and a vault item only on the site tied to it.

## Audit

`audit_log` records every authority decision and external effect; actual
disclosures additionally create `disclosure_record` rows with recipient,
purpose, and items. Audit rows are append-only by convention and included in
backups ([11](11-installation-operations.md)).
