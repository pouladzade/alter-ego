# Gmail connector and LinkedIn-assisted job source (superseded)

> **Superseded and removed (2026-12-16).** The browser-first agent replaced
> this approach: Gmail and LinkedIn run through the owner's logged-in browser,
> not OAuth or APIs. See [20](20-browser-agent.md) and [13](13-decisions.md).
> The OAuth connector, the Gmail API client, and the "Mail & Jobs" screen were
> removed from the code on 2026-12-16 (see the
> [changelog](../CHANGELOG.md)); this page documents what they did and what
> remains.

## What was removed

The V1 connector implemented a configuration-gated local OAuth desktop flow
(PKCE S256, one-time state, loopback callback), an encrypted at-rest refresh
token store behind an owner passphrase, owner-selected Gmail message imports,
exact-payload reply dispatch through the action/approval state machine, and
unknown-outcome reconciliation by `rfc822msgid`. A separate "Mail & Jobs"
screen covered the secret-key lifecycle, the Gmail connection, mailbox search,
the reply pipeline, and the LinkedIn-assisted job source flow (owner-supplied
posting details → prepared jobs case → provider-assisted or manual reviewed
draft → owner handoff). That code path was removed end to end on 2026-12-16.

## What remains

- Gmail and LinkedIn actions now go through the browser agent's task queue
  (send, read, search, apply) under owner-set limits
  ([20](20-browser-agent.md)).
- The jobs case workflow stays: cases, versioned drafts, approvals, and the
  staged review path live in the domains module and keep working without the
  connector ([04](04-data-model.md), [08](08-interaction-ui.md)).
- Database tables and migrations for the removed features (mail connections,
  imports, dispatches, job sources) stay in place: migrations are forward-only
  and the data is preserved.
