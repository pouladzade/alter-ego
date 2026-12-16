# Task 05: remove the superseded OAuth/API integrations

Branch: `feat/browser-agent-board` (commit on it, do not push).

## Why

Gmail and LinkedIn now run through the browser agent
([docs/20-browser-agent.md](../docs/20-browser-agent.md)). The older approach
(Gmail OAuth, Gmail API client, the "Mail & Jobs" screen and its routes) is
superseded and is dead weight in a public repo.

## Scope

Remove the OAuth/API path end to end:

- API: `apps/api/src/integrations/` (OAuth flow, callback controller, Gmail API
  client, PKCE, transport, mail and jobs services, controller, module), its
  registration in `app.module.ts`, and the `oauth2callback` exclusion in `main.ts`.
- Web: `IntegrationsView.tsx`, `api/integrations.ts` and its test, and the nav
  entry and route in `App.tsx`.
- Tests: every test that only covers the removed code (for example
  `gmail-api`, `gmail-oauth`, `oauth-callback`, `integrations.e2e-spec`,
  `message-id`).

## Audit first (write it in your final note)

Before deleting, grep who else imports each file in `integrations/`. Anything
used by code that stays must stay, moved to a sensible place if needed. Known
cases to decide on explicitly:

- `secret-store.ts`, `key-provider.ts`, `redact.ts`, `sanitize.ts`: keep any that
  the auth, vault or audit code uses (check `secret-key.e2e-spec.ts`,
  `key-provider.test.ts`, `redact.test.ts` and the `secret` repository in
  `packages/storage`). Keep their tests.
- `jobs.service.ts` / `mail.service.ts`: check whether the agent code, assistant
  tools or any other module calls them. If yes, keep that part.

## Do not

- Do not edit or drop any migration or table. Data stays in the database;
  migrations are forward-only. Storage repositories for removed features may
  stay if they are unused-but-harmless; remove them only if nothing references
  them and the storage tests still pass.
- Do not remove dependencies from `package.json` unless nothing else imports
  them, and then run `pnpm install` so the lockfile stays in sync.
- Do not touch the agent runner, assistant, or board code.

## Docs

Update docs that describe the removed screens or routes so they say the
browser agent replaced them: search `docs/` and `README.md` for `oauth`,
`Integrations`, `Mail & Jobs`, `oauth2callback`. Keep `docs/13-decisions.md`
history rows; add to `CHANGELOG.md` under Unreleased, Removed. `pnpm docs:check`
must pass (no broken links).

## Done when

- `pnpm check` and `pnpm smoke` pass.
- `git grep -ni "oauth2callback\|IntegrationsView"` finds only history rows in
  decisions or the changelog.
- One commit: `refactor: remove the superseded OAuth and API integrations`.
