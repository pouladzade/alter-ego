# Gmail connector and LinkedIn-assisted job source

Specification established 2026-12-12; implemented 2026-12-13. This document
describes the V1 Gmail connector and the LinkedIn-assisted job source, the
owner-selected V1 targets.

## Scope

- **Gmail** — a real but configuration-gated local OAuth desktop flow, minimal
  separate scopes, owner-only encrypted token storage, owner-selected imports,
  exact-payload dispatch through the action/approval state machine, and
  unknown-outcome reconciliation by `rfc822msgid`.
- **LinkedIn** — a job _source_ only: user-pasted job links or LinkedIn
  job-alert emails imported from Gmail feed application preparation, then
  LinkedIn submission is handed off to the owner. No scraping, login, or
  automated UI submission (LinkedIn User Agreement; Apply Connect is a partner
  ATS API and is out of scope here).

## Gmail connector

### OAuth (local desktop, configuration-gated)

The owner supplies their own Google Cloud desktop OAuth **client id** at
runtime (`POST /api/integrations/gmail/configure`). No client secret or
credentials are bundled in the repository. The flow is the manual copy/paste
desktop flow:

1. The app builds an authorization URL (`access_type=offline`,
   `prompt=consent`) with a random `state` and the scopes rendered explicitly,
   so consent shows exactly what is requested.
2. The owner authorizes in a browser and pastes the `code` and `state` from the
   redirect back into the app (`POST /api/integrations/gmail/complete`).
3. The app exchanges the code for tokens, verifies the granted `scope` includes
   both required scopes, and rejects the connection with a scope-denied error
   otherwise.

Requested scopes are the minimal, separate:

- `https://www.googleapis.com/auth/gmail.readonly`
- `https://www.googleapis.com/auth/gmail.send`

The full `https://mail.google.com/` scope and `gmail.modify` are never
requested.

### Token storage (encrypted at rest)

The refresh token is sealed with AES-256-GCM into the `secret` table (nonce +
ciphertext only). The key is held owner-only (0600) in the data directory by
`LocalFileKeyProvider`; the production upgrade path is an OS keyring. No token
is ever logged, stored in the repository, placed in model context, or embedded
in a URL beyond the OAuth callback. Every secret the connector sees is
registered in a `Redactor` and scrubbed from any error or log output.

### Import (owner-selected only)

`POST /api/integrations/gmail/import` imports a single message by its Gmail
message + thread id — never the whole mailbox. The message body is sanitized to
plain text and re-hashed; the import records provenance
(`gmail:<messageId>:<threadId>`) and a link to the read grant that authorized
it. Duplicate imports are deduplicated by `(connection, gmail_message_id)`.

### Drafts and dispatch

Replies are composed as versioned `email_reply` drafts (target = the Gmail
connection id) through the existing domains/approval flow. Dispatch:

1. Re-runs `verifyDispatch` (fresh `act` grant + approval snapshot hash +
   `valid_until` + recipient/target/version fingerprint).
2. Verifies recipient/thread/subject against the approved snapshot.
3. Performs a fresh `disclose` grant check.
4. Claims the action with a transactional compare-and-swap (duplicate
   prevention), records the stable RFC Message-ID **before** the API call.
5. Sends via `gmail.send`.

Gmail `send` has no idempotency key, so the stable Message-ID is the
reconciliation key: unknown outcomes (timeout/network/5xx) mark the action
`OutcomeUnknown` and are reconciled by searching Sent via `rfc822msgid`, never
auto-retried. Definite API rejections are recorded `ConfirmedFailure`.

### Health

`GET /api/health` reports `gmail` as available only when a connection is
`connected`; otherwise it reports configured-but-not-connected truthfully.

## LinkedIn-assisted job source

`POST /api/integrations/jobs` registers a `linkedin_link` (a URL that must be a
`linkedin.com` host) or a `linkedin_alert` (a reference to an imported Gmail
message). `prepare` opens a jobs case and composes a `job_application` draft.
`handoff` records the _attempt_ (handed to the owner); `confirm` records the
owner-confirmed _outcome_. `attemptedAt` and `confirmedAt` are stored
separately and never conflated — a handoff is never presented as a confirmed
submission.

## Honest limits

- No live-account tests; the connector ships configured-but-disconnected until
  the owner supplies a client id and completes OAuth.
- Encryption protects against casual disk access, not a process with the key
  loaded.
- HTML sanitization is best-effort text reduction, not a full HTML parser.
- LinkedIn submission is owner-performed; no portal automation is claimed.

## Remaining integration steps

1. Owner supplies a Google Cloud desktop OAuth client id with the
   `gmail.readonly` and `gmail.send` scopes enabled, then completes the
   browser consent flow.
2. Owner grants `act`/`disclose` (via `POST /api/integrations/gmail/actions/:id/authorize`)
   and approves the exact draft before any send.
3. Replace `LocalFileKeyProvider` with an OS keyring for production at-rest
   encryption, after owner review of the unlocking UX.
4. Clean-target install/launch demonstration with the connector present (no
   live send) before any release claim.
