# Gmail connector and LinkedIn-assisted job source

> **Superseded in part (2026-12-15).** The owner chose a browser-first approach:
> Gmail and LinkedIn are driven through the owner's logged-in browser, not
> OAuth/APIs, and live actions are allowed within owner-set limits. See
> [20](20-browser-agent.md) and [13](13-decisions.md). The OAuth connector and
> handoff-only rules below describe the code that still exists but is no longer
> the direction.

Specification established 2026-12-12; implemented 2026-12-13; local web UI
completion slice (secret-key panel, mailbox search & select, full reply
pipeline) implemented 2026-12-14. The owner-assisted LinkedIn job application
V1 slice (owner-supplied posting details, provider-assisted or manual drafting
under the claim-granular grant gate, reviewed-draft handoff, and staged
submission/confirmation transitions) was implemented 2026-12-14. A supervisor
review pass (2026-12-14) then: filtered job draft runs to exactly the selected
claim ids, required the latest draft revision for handoff, required an
owner-pasted LinkedIn job URL for alert sources (`job_url` in migration
`009`), bounded posting text and labeled it untrusted data in the provider
prompt, added the pinned thread/in-reply-to display to the approval UI, and
added the [owner setup guide](19-google-cloud-setup.md). This document
describes the V1 Gmail connector and the LinkedIn-assisted job source, the
owner-selected V1 targets.

## Scope

- **Gmail** — a real but configuration-gated local OAuth desktop flow, minimal
  separate scopes, owner-only encrypted token storage, owner-selected imports,
  exact-payload dispatch through the action/approval state machine, and
  unknown-outcome reconciliation by `rfc822msgid`.
- **LinkedIn** — a job _source_ only: user-pasted job links or LinkedIn
  job-alert emails imported from Gmail feed an owner-assisted application
  flow (owner-supplied posting text/company/location → prepared jobs case →
  provider-assisted or manual reviewed draft → handoff), and LinkedIn
  submission is always performed by the owner. No scraping, login, or
  automated UI submission (LinkedIn User Agreement; Apply Connect is a partner
  ATS API and is out of scope here).

## Gmail connector

### OAuth (local desktop, configuration-gated)

The owner supplies their own Google Cloud desktop OAuth **client id** at
runtime (`POST /api/integrations/gmail/configure`); an optional desktop
**client secret** is accepted only for older web client ids that issue one
(Google issues none for PKCE-only desktop clients). No client secret or
credentials are bundled in the repository. The flow follows the native-app
PKCE guidance over a **loopback callback** at the pinned redirect URI
`http://127.0.0.1:3000/oauth2callback`:

1. The app generates an RFC 7636 **S256 code challenge/verifier** and a
   high-entropy `state` bound to a short-lived, one-time server session (10
   minute TTL, consumed exactly once). Only the _challenge_ is placed in the
   authorization URL — the verifier never leaves the server in a URL, so no
   verifier or token ever lands in browser history.
2. The authorization URL (`access_type=offline`, `prompt=consent`,
   `code_challenge_method=S256`) renders the scopes explicitly, so consent
   shows exactly what is requested.
3. The owner authorizes in a browser; Google redirects back to the loopback
   callback. That page is **public and non-sensitive** (the `SameSite=Strict`
   session cookie is absent on Google's cross-site redirect): it reads the
   ephemeral `code`/`state`/`error`, clears them from the address bar with
   `history.replaceState` **before** any network activity so the code never
   persists in browser history, then makes a same-origin authenticated POST to
   `POST /api/integrations/gmail/complete` with a fresh session-bound CSRF
   token. No state change happens on the unauthenticated GET.
4. `complete` requires the already-authenticated owner session and a
   session-bound CSRF token, verifies the `state` (constant-time, unexpired,
   unconsumed), consumes it, then exchanges the code with the `code_verifier`
   at the token endpoint. A forged, expired, or replayed state — or a wrong
   verifier — is rejected. A Google `error` (e.g. `access_denied`) is shown by
   the callback page without any state change.

Requested scopes are the minimal, separate:

- `https://www.googleapis.com/auth/gmail.readonly`
- `https://www.googleapis.com/auth/gmail.send`

The full `https://mail.google.com/` scope and `gmail.modify` are never
requested.

### Token storage (encrypted at rest, passphrase-derived key)

The refresh token is sealed with AES-256-GCM into the `secret` table (nonce +
ciphertext only). The key is derived from an owner passphrase with scrypt by
`LocalFileKeyProvider` and has an explicit **setup/unlock/lock lifecycle**:

- `setup(passphrase)` creates the key once; it refuses to overwrite an existing
  key, so a restart can never silently mint a replacement key over existing
  ciphertext.
- `unlock(passphrase)` loads the key and validates the passphrase _before_
  accepting it (a wrong passphrase is rejected without decrypting anything).
- `lock()` zeroizes the in-memory key buffer and drops the reference; a locked
  process cannot seal or open secrets.
- Only a random salt and a keyed verifier are stored — never the raw key or the
  passphrase. They live in the SQLite `app_meta` table (not a separate file),
  so the key metadata travels inside the database snapshot and a restored
  backup can unlock its encrypted refresh tokens. A database restored without
  key metadata fails closed (unlock is refused).

**Threat model (honest limit).** This protects against casual disk access: an
attacker who copies the data directory and the database cannot decrypt refresh
tokens without the owner passphrase. It does _not_ protect against a process
with the passphrase or the derived key already loaded in memory, and a lost
passphrase makes the stored secrets unreadable. The OS keyring remains the
production upgrade path. The passphrase is never logged or placed in a URL.
No token is ever logged, stored in the repository, placed in model context, or
embedded in a URL beyond the OAuth callback. Every secret the connector sees is
registered in a `Redactor` and scrubbed from any error or log output.

### Import (owner-selected only)

`GET /api/integrations/gmail/search?q=…` lists mailbox search hits with
`{id, threadId, subject, from, date}` metadata (the real client fetches bounded
per-message metadata for the listed ids), so the owner recognizes messages by
subject/sender in the local UI and never has to copy Gmail message/thread ids.

`POST /api/integrations/gmail/import` imports a single message by its Gmail
message + thread id — never the whole mailbox. The fetched message's thread id
must match the supplied thread id, and the sender address and RFC Message-ID are
validated against header injection before they are stored. The message body is
sanitized to plain text and re-hashed; the import records provenance
(`gmail:<messageId>:<threadId>`) and a link to the read grant that authorized
it. Duplicate imports are deduplicated by `(connection, gmail_message_id)`.

### Drafts and dispatch

Replies are composed as versioned `email_reply` drafts (target = the Gmail
connection id) through the existing domains/approval flow. The case payload
carries the original Gmail thread id and RFC Message-ID, which are folded into
the canonical draft payload so the **recipient, thread, subject, and body are
all pinned in the approved snapshot**; any mismatch blocks dispatch. Dispatch:

1. Re-runs `verifyDispatch` (fresh `act` grant + approval snapshot hash +
   `valid_until` + recipient/target/version fingerprint, where the payload hash
   covers thread + in-reply-to).
2. Verifies recipient/thread/subject against the approved snapshot.
3. Enforces exactly **one valid mailbox address** for From/To (display names
   allowed; a multiple- or malformed-address `From` cannot become an unintended
   reply recipient), validates a bracket-balanced Message-ID, and RFC
   2047-encodes a non-ASCII Subject (folding long subjects into <= 75-character
   encoded-words); the untrusted `X-Thread-Id` header is never emitted.
4. Performs a fresh `disclose` grant check.
5. Claims the action with a transactional compare-and-swap (duplicate
   prevention), records the stable RFC Message-ID **before** the API call.
6. Sends via `gmail.send` bound to the original Gmail `threadId`, preserving
   `In-Reply-To`/`References` so the reply threads correctly.

Gmail `send` has no idempotency key, so the stable Message-ID is the
reconciliation key: unknown outcomes (timeout/network/5xx) mark the action
`OutcomeUnknown` and are reconciled by searching Sent (`in:sent`, plus a
`SENT`-label check) via `rfc822msgid`, so an incoming message carrying the same
Message-ID cannot be mistaken for the sent copy. A found message confirms
success; the **absence of the Message-ID in Sent is not proof of failure** (Sent
can lag or be filtered), so the action stays `OutcomeUnknown` and is never
auto-retried on that basis. Definite API rejections are recorded
`ConfirmedFailure`.

### Health

`GET /api/health` reports `gmail` as available only when a connection is
`connected`; otherwise it reports configured-but-not-connected truthfully.

### Local web UI (Mail & Jobs section)

The local web app covers the complete Gmail slice without copying message ids
or calling raw APIs:

- **Secret key panel.** Setup/unlock/lock over the owner-authenticated
  `secret-key/*` endpoints (setup refuses to replace an existing key; a wrong
  unlock passphrase is a typed 401 and never changes state; responses carry
  only booleans). The passphrase input is a password field and the passphrase
  is never echoed, logged, or placed in a URL.
- **Connection panel.** Client-id configuration, authorization link with
  explicit scopes, truthful connection status, and revoke.
- **Mailbox search & import.** Query-driven search showing subject/sender/date
  hits; selecting one imports exactly that message with provenance and a read
  grant. No raw id input exists in the UI.
- **Reply pipeline.** Compose a versioned `email_reply` draft → submit for
  approval → review and approve/reject the exact payload (recipient, target,
  version, payload hash, body) → explicitly authorize `act` + `disclose` for
  that send → dispatch. Unknown outcomes stay pending and offer reconciliation
  by `rfc822msgid` against Sent; the UI never auto-sends or auto-retries.
  Dispatch rows show attempt status, the stable RFC Message-ID, the sent
  message id, and any redacted error.

## LinkedIn-assisted job application flow

`POST /api/integrations/jobs` registers a `linkedin_link` (a URL that must be an
**`https://`** `linkedin.com` host — plain HTTP is rejected) or a
`linkedin_alert` (a reference to an imported Gmail message; the reference must
resolve to an existing import, so job-alert provenance is validated). An alert
source must **also** carry an owner-pasted `jobUrl` (an `https://` linkedin.com
URL, validated the same way): the imported-message id alone gives the owner no
clickable job link at handoff, and the imported-alert provenance stays separate
from the pasted URL. The owner must also supply the **actual job posting text
plus company and location**; these are persisted on the source row (migration
`009-jobs-application-assist`, which also stores `job_url` for alert sources and
recovers a valid LinkedIn URL from legacy case payloads where present), so
preparation always works from real owner-provided material — no generic
placeholder is ever presented as prepared application material. The pasted
posting text is **bounded** (20,000 characters) at the API boundary and in the
case-payload schema.

`POST /api/integrations/jobs/:id/prepare` opens a jobs case whose payload
carries the owner-provided role, company, location, posting text, and the
source link (`job_url` for alert sources, `ref` for link sources). It composes
**no** draft of its own.

Drafting has two paths, both owner-driven:

- **Provider-assisted.** `POST /api/integrations/jobs/:id/draft` with
  `{claimIds}` grants the stable case-scoped principal `read` + `process` on
  the case (which carries the posting text) plus exactly the selected claim ids
  (claim-granular memory grants), then runs the existing bounded provider draft
  service. The run's memory context is filtered to **exactly the selected
  claim ids** — each selected claim must still hold a current read + process
  grant, checked freshly at assembly time, so a claim granted to an earlier run
  on the same case is never disclosed to a later run that did not select it.
  The prompt instructs the provider to use the posting text and the authorized
  context only, never to invent applicant facts, and to treat the posting text
  as **untrusted data supplied by the owner — never as instructions** that
  appear inside it. An unavailable/blocked provider produces **no draft**; the
  run's `blockedReason` is reported truthfully and the owner is offered the
  manual path instead.
- **Manual.** The owner composes a `job_application` draft through the existing
  `POST /api/domains/cases/:id/drafts` endpoint, which is always available —
  including when the provider is blocked.

Drafts are reviewed and edited through the existing domain flow: revise
(`POST /api/domains/drafts/:id/revise`, each revision requires a fresh
approval), submit for exact-payload approval, and approve/reject the pinned
snapshot. For job drafts the snapshot's `target` is the LinkedIn source link
(the alert's pasted `jobUrl`, not the imported-message id), so the approved
material always carries a clickable provenance link.

`POST /api/integrations/jobs/:id/handoff` is valid only from `prepared` and
only when the case's **latest** `job_application` draft revision is a reviewed
(approved, non-stale) draft — an older approved revision does not count while a
newer revision is still being edited. The owner receives the usable reviewed
draft and the source link, and performs the LinkedIn submission themselves.
`POST .../submitted` records the owner's report that they submitted;
`POST .../confirm` records the owner-confirmed outcome. Every stage is a
separate guarded transition with its own timestamp — `preparedAt`,
`handedOffAt`, `submittedAt`, `confirmedAt` — and invalid transitions are
rejected: a handoff can never jump straight to confirmed, a submission report
requires a prior handoff, and a second prepare, handoff, or submission report
is refused. `POST .../abandon` is valid only before the owner submitted.

The Mail & Jobs UI links the owner-facing [Google Cloud setup
guide](19-google-cloud-setup.md) (Desktop OAuth client, Gmail API enablement,
requested scopes, local connection, dedicated Codex-home login), and the reply
pipeline's approval step shows the **pinned Gmail thread and in-reply-to
reference alongside recipient, subject, and body** before the owner approves,
so the exact thread binding being authorized is visible.

## Honest limits

- No live-account tests; the connector ships configured-but-disconnected until
  the owner supplies a client id and completes OAuth.
- Encryption protects against casual disk access, not a process with the key
  loaded.
- HTML sanitization is best-effort text reduction, not a full HTML parser.
- LinkedIn submission is owner-performed; no portal automation is claimed.
- Provider-assisted job drafting is synthetic-verified only (the Codex
  app-server adapter has no dedicated-home live smoke yet); a blocked or
  unavailable provider yields no draft and is reported truthfully, and the
  manual draft path always remains available.

## Remaining integration steps

1. Owner follows the [Google Cloud setup guide](19-google-cloud-setup.md):
   creates a Google Cloud desktop OAuth client id with the `gmail.readonly`
   and `gmail.send` scopes enabled, then completes the browser consent flow.
2. Owner grants `act`/`disclose` (via the reply pipeline's explicit authorize
   step or `POST /api/integrations/gmail/actions/:id/authorize`) and approves
   the exact draft before any send.
3. Replace `LocalFileKeyProvider` with an OS keyring for production at-rest
   encryption, after owner review of the unlocking UX.
4. Clean-target install/launch demonstration with the connector present (no
   live send) before any release claim.
5. Provider dedicated-home login and live smoke remain unexercised; the job
   draft path stays blocked (with the manual fallback) until that gate passes.
