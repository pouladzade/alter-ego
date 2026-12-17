# Decisions

Specification established 2026-12-12; reviewed 2026-12-17. Settled decisions
are owner requirements; proposals are implementation choices to verify before
adoption. Do not present proposals as working features
([12](12-roadmap-validation.md)).

## Settled (Required)

| Decision                                                      | Status                | Notes                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TypeScript for the entire application                         | Settled               | Supported Node.js LTS; NestJS backend; React + Vite static UI ([02](02-architecture.md)).                                                                                                                                                                                                                                                                                              |
| Modular monolith, one owner/local installation                | Settled               | One codebase, one application-owned database; polished installer and one launch command ([02](02-architecture.md)).                                                                                                                                                                                                                                                                    |
| SQLite as canonical database                                  | Settled               | Structured memory, workflow state, approvals; FKs on, WAL ([04](04-data-model.md)).                                                                                                                                                                                                                                                                                                    |
| Private document store outside source control                 | Settled               | Original files; search is over rebuildable projections ([05](05-documents-retrieval.md)). Was called "vault" before 2026-12-17.                                                                                                                                                                                                                                                        |
| FTS plus embedded vector search as rebuildable projections    | Settled               | Specific engines are proposals; rebuildability is the requirement.                                                                                                                                                                                                                                                                                                                     |
| Typed temporal knowledge graph in relational tables           | Settled               | No separate graph server ([03](03-memory-knowledge-graph.md)).                                                                                                                                                                                                                                                                                                                         |
| One authoritative owner identity, shared through scoped views | Settled               | No duplication per agent ([03](03-memory-knowledge-graph.md)).                                                                                                                                                                                                                                                                                                                         |
| Claims with provenance and explicit status                    | Settled               | owner-stated / extracted / inferred; validity and recorded times; contradictions and supersession ([03](03-memory-knowledge-graph.md)).                                                                                                                                                                                                                                                |
| Controlled learning with dependent invalidation               | Settled               | Summaries and drafts invalidated or revalidated on change ([03](03-memory-knowledge-graph.md)).                                                                                                                                                                                                                                                                                        |
| Four separate checks: read, process, disclose, act            | Settled               | Evaluated at the moment of use; applied before results reach a model and again before dispatch ([06](06-security-authority.md)).                                                                                                                                                                                                                                                       |
| Coordinator has no implicit unlimited access                  | Amended 2026-12-16    | The owner's chat agent acts as the owner (below). Experts and workers get scoped data only ([02](02-architecture.md)).                                                                                                                                                                                                                                                                 |
| Tool enforcement and isolation are implementation gates       | Settled               | Not prompt-only claims ([06](06-security-authority.md)).                                                                                                                                                                                                                                                                                                                               |
| Durable workflows with leases, checkpoints, idempotency       | Amended 2026-12-17    | Unknown outcomes reconciled before retry. Exact approval only outside the limits; the task queue needs no leases ([07](07-agents-workflows.md)).                                                                                                                                                                                                                                       |
| Browser serialization per account/profile; human handover     | Settled               | CAPTCHA/login/consent handover in the same profile ([07](07-agents-workflows.md)).                                                                                                                                                                                                                                                                                                     |
| No Redis, microservices, or graph database                    | Settled               | Not required for the stated scale ([02](02-architecture.md)).                                                                                                                                                                                                                                                                                                                          |
| Existing AI subscriptions are required                        | Settled               | Adapter feasibility is a validation gate; no silent paid API fallback or token scraping ([02](02-architecture.md), [12](12-roadmap-validation.md)).                                                                                                                                                                                                                                    |
| Domains are extensible code plus validated task definitions   | Superseded 2026-12-17 | No promise that a novel capability never changes core ([02](02-architecture.md), [09](09-domains.md)).                                                                                                                                                                                                                                                                                 |
| Browser first for Gmail and LinkedIn (2026-12-15)             | Settled               | Owner direction: the agent drives the owner's logged-in browser (Playwright tools); no Gmail OAuth/API; live actions allowed within owner limits ([20](20-browser-agent.md)).                                                                                                                                                                                                          |
| Central chat agent acts as the owner (2026-12-16)             | Settled               | Owner decision: the chat agent reads and changes the owner's data as the owner (owner-delegated full access, not per-claim grants). Every data-changing tool call is written to the audit log first; outward actions (applications, emails) only go through the task queue and its limits ([20](20-browser-agent.md)).                                                                 |
| Public repository, MIT license, hosted CI (2026-12-16)        | Settled               | The repository is public under the MIT license. CI runs on GitHub-hosted runners, actions are pinned by SHA, outside-contributor workflows need owner approval, and `main` requires the `checks` job ([10](10-engineering.md)).                                                                                                                                                        |
| Voice (2026-12-16)                                            | Settled               | Local push-to-talk speech to text (since 2026-12-17 Parakeet or Whisper, the owner's choice), replies read by a local voice (Chatterbox, chosen by the owner) with the browser's as a stand-in, review before send, no cloud speech services, no stored audio; "stop" bypasses the model. Spoken requests use the same agent, limits and audit as typed ones ([22](22-voice-plan.md)). |

## Owner decisions of 2026-12-17

| Decision                                                   | Status  | Notes                                                                                                                                                            |
| ---------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Desktop app (2026-12-17)                                   | Settled | The app is a service that always runs; an Electron window, the icon near the clock and the key to talk only attach to it ([16](16-operations.md)).               |
| alter-ego is a digital clone, not a bot                    | Settled | One person's identity, memory, voice, and judgement. Each message is written for its recipient ([01](01-product.md)).                                            |
| Skills are installable experts                             | Settled | Added by installing a file, never hardcoded. Replaces "domains are extensible code" ([27](27-expert-platform.md), [28](28-expert-specification.md)).             |
| Full autonomy within owner-defined limits                  | Settled | No approval per message inside the limits; ask outside them. Replaces exact approval for every external effect ([06](06-security-authority.md)).                 |
| An own file format beside the database                     | Settled | For the clone, its vault, and experts ([26](26-file-system.md)).                                                                                                 |
| The vault is for secrets only                              | Settled | Credentials, credit cards, passport, deeds. Not photos and videos ([26](26-file-system.md)).                                                                     |
| Photos and videos follow rules, later gatekeepers          | Settled | They stay in the owner's folders. What a gatekeeper does exactly is proposed ([26](26-file-system.md)).                                                          |
| Tax papers are documents, not vault items                  | Settled | Usable by the tax expert while the app is unlocked; sending asks. Their text is readable in the database and may reach the AI provider.                          |
| Topic rules are offered                                    | Settled | Followed by the clone and marked "not guaranteed" ([27](27-expert-platform.md)).                                                                                 |
| Each expert's page is built from JSON                      | Settled | Forms, limits, settings, and reports. No HTML or scripts in an expert ([28](28-expert-specification.md)).                                                        |
| Limits can only be loosened by the owner                   | Settled | On the Limits screen. Amends 2026-12-16: the chat agent may only tighten them.                                                                                   |
| The core is animated, like Siri                            | Settled | Its motion shows the real state. Pages are designed from Cortex in this repository ([components](../design/cortex/components.md)).                               |
| Email and LinkedIn job applications are the main prototype | Settled | They are the first two experts and prove the platform. Everything else comes after ([12](12-roadmap-validation.md), [28](28-expert-specification.md)).           |
| A Linux expert is the first new one after it               | Settled | An AI shell that also finds and fixes system problems. Apartment, shopping, social networks, and tax refund follow ([12](12-roadmap-validation.md)).             |
| Websites are used through the browser                      | Settled | Confirms 2026-12-15 for new sites. The owner accepts the risk per site; the core stops a site at the first warning ([27](27-expert-platform.md)).                |
| The clone may apply on company websites with the chosen CV | Settled | It follows the link of a job and uploads only the file the owner chose. No accounts, no passwords ([20](20-browser-agent.md), [28](28-expert-specification.md)). |
| Regular checks and connectors are planned, not built now   | Settled | Checks that remember come first, connectors later, browser first stays ([29](29-checks-and-connectors.md)).                                                      |

**Design choices made from these decisions (Proposed, each with a gate):** the container and
its three kinds; the open `age` envelope for exports; JSON and Markdown only; separate keys
for documents and the vault, and one key per vault section; health papers in the vault; task passes; scrypt instead of Argon2; the sealed index opened in memory; effect classes and their
starting modes; asking before risky administrator commands, with
routine ones allowed once by kind (owner agreed 2026-12-17); no merging of two clones in version 1.

**Considered and rejected:**

| Idea                                | Why not                                                                                                                                                                                   |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A private binary format             | Locks the owner out of their own data without the app                                                                                                                                     |
| Files and database both live        | Two truths drift apart                                                                                                                                                                    |
| Several vaults on two levels        | One vault for secrets is simpler; other documents need rules                                                                                                                              |
| Photos and videos in a vault        | They are not secrets; rules and gatekeepers fit them better                                                                                                                               |
| Meaning search in the vault         | Secrets are found by name                                                                                                                                                                 |
| YAML                                | Another parser, and it guesses types                                                                                                                                                      |
| A short summary as the `.ego`       | Loses where facts came from and what they replaced                                                                                                                                        |
| `.vault` for a tax advisor          | They do not have the app; a share package uses ordinary PDFs                                                                                                                              |
| A separate vector server            | One person on one laptop does not need it                                                                                                                                                 |
| A Chromium inside the app           | The clone already has its own Chrome window and profile. Another 150 MB or more and our own security updates, for no gain the owner would see; `ALTER_EGO_CHROME_PATH` allows another one |
| Webhooks                            | The app accepts connections from this computer only                                                                                                                                       |
| Connectors that rate their own risk | The core or the owner classifies; unknown counts as outgoing ([29](29-checks-and-connectors.md))                                                                                          |
| Program code inside experts         | Installing a skill would mean running unknown code                                                                                                                                        |

## Foundations decisions (resolved 2026-12-13)

Stage 0 resolved several open proposals:

- **Runtime and pinning.** Node.js 22 LTS ("Jod") is the supported baseline
  (`engines.node >=22.12.0`, `.nvmrc`/`.node-version` = `22`). pnpm 11.9.0 is
  pinned via `packageManager`; `pnpm-lock.yaml` is committed. The installer
  bundles **Node.js 22.24.0** (the latest "Jod" LTS) because pnpm 11.9.0
  requires Node >= 22.13; the `22.12.0` floor is the application's own minimum.
  TypeScript 5.9.3 with the strict flags from [10](10-engineering.md).
- **Storage.** Raw SQL over **better-sqlite3** (13.2.0) with a typed repository
  layer and a migration runner, instead of an ORM. Prisma is **not** adopted.
  The compatibility spike verified foreign-key enforcement, transaction
  rollback, FTS5, and an embedded **sqlite-vec** (0.1.9) vector round-trip on a
  synthetic temporary database.
- **Tooling.** Flat ESLint config with `typescript-eslint` typed rules,
  Prettier, Husky + lint-staged, and commitlint. Vitest is the test runner.
- **Not adopted.** `verbatimModuleSyntax` remains a proposal (not enabled);
  `@nestjs/cli` was not needed — `tsc` builds and `tsx` watches the API.

## Proposals to verify (Proposed)

| Proposal                                         | Status                                                                                                         |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| pnpm workspace layout                            | **Resolved** — `apps/api`, `apps/web`, `packages/shared`, `packages/storage`.                                  |
| Prisma as ORM                                    | **Resolved** — not used; raw SQL + better-sqlite3 + typed repositories.                                        |
| `sqlite-vec` for vector search                   | **Partially resolved** — round-trip validated on linux-x64; portability across other targets still to measure. |
| Local embedder for vectors                       | Quality/cost measurement; alternative requires explicit owner approval.                                        |
| Playwright for browser automation                | Feasibility per target site, including handover.                                                               |
| At-rest encryption with a passphrase-derived key | Designed in [26](26-file-system.md); owner review of its open questions.                                       |
| Vitest + Playwright test split                   | **Resolved** — Vitest adopted for domain/API tests; Playwright deferred.                                       |
| `verbatimModuleSyntax`                           | Still proposed; flat ESLint config details resolved.                                                           |

**Resolved during Stage 5 (2026-12-13):** backup encryption uses an optional
owner passphrase — AES-256-GCM with a scrypt-derived key (random salt recorded
in the manifest); unencrypted backups are the default inside the owner-only
data directory. At-rest database/vault encryption remains a separate proposal
pending owner review ([16](16-operations.md)).

**Resolved during the Gmail connector (2026-12-13):**

_Superseded on 2026-12-15 by the browser-first decision; kept as a record._

- Gmail and LinkedIn are the owner-selected V1 integration targets.
- Gmail uses a configuration-gated local OAuth desktop flow with a
  user-provided client id. The flow is PKCE (**S256 challenge/verifier**) with
  a high-entropy `state` bound to a short-lived, one-time server session; an
  optional desktop client secret is accepted only if issued. The requested
  scopes are the minimal, separate `gmail.readonly` and `gmail.send`; the full
  `mail.google.com` scope and `gmail.modify` are never requested. The redirect
  is an actual loopback callback at `http://127.0.0.1:3000/oauth2callback`: a
  public, non-sensitive page that clears the ephemeral `code`/`state` from the
  address bar before making a same-origin, authenticated, CSRF-protected POST
  to complete the exchange (the `SameSite=Strict` session is absent on
  Google's cross-site redirect, so no state change happens on the
  unauthenticated GET).
- Refresh tokens are encrypted at rest with AES-256-GCM behind a key derived
  from an owner passphrase (scrypt) with an explicit setup/unlock/lock
  lifecycle. The key provider stores only a salt + keyed verifier (never the
  raw key or passphrase) in the SQLite `app_meta` table, so the key metadata is
  portable with the database snapshot and survives backup/restore; it refuses
  to overwrite an existing key, validates a wrong passphrase before accepting
  an unlock, and zeroizes the in-memory key on `lock()`. OS keyring remains the
  production upgrade path.
- Gmail `send` has no idempotency key, so dispatch records a stable RFC
  Message-ID before the call and reconciles unknown outcomes by searching Sent
  (`in:sent`, plus a `SENT`-label check) via `rfc822msgid`. A found message
  confirms success; an incoming-only match is not treated as confirmation, and
  the _absence_ of the Message-ID in Sent is not proof of failure, so the
  action stays `OutcomeUnknown` and is never auto-retried on that basis.
- LinkedIn is a job _source_ only (user-pasted HTTPS links or imported job-alert
  email with validated provenance); submission is handed off to the owner. No
  scraping, login, or automated UI submission is implemented, per the LinkedIn
  User Agreement and Apply Connect policy ([18](18-gmail-linkedin.md)).

**Resolved during the LinkedIn-assisted job application V1 slice (2026-12-14):**

_Superseded on 2026-12-15 by the browser-first decision; kept as a record._

- LinkedIn stays a job _source_ only: the owner registers a `linkedin_link`
  (HTTPS `linkedin.com` only) or a `linkedin_alert` (validated import
  reference) together with the **actual job posting text, company, and
  location** (persisted via migration `009-jobs-application-assist`). Alert
  sources additionally require an owner-pasted HTTPS `linkedin.com` `job_url`
  (persisted on the source row; the imported-message provenance stays in
  `ref`), so the owner always has a clickable job link at handoff. The pasted
  posting text is bounded (20,000 characters) and is treated by the provider
  prompt as untrusted data, never as instructions. No scraping, login, API
  application, or live account use.
- Preparation opens a jobs case carrying those owner-provided details and
  composes **no placeholder draft**. A `job_application` draft exists only
  after the owner generates one through the existing provider draft service
  under the claim-granular grant gate, or composes a manual draft — the manual
  path is always available and is the fallback whenever the provider is
  blocked/unavailable (reported truthfully). Each job draft run's memory
  context is filtered to **exactly the selected claim ids** (with a fresh
  read + process grant check per selected claim), so a claim granted to an
  earlier run on the same case is never disclosed to a later run that did not
  select it; the prompt never asks the provider to invent applicant facts.
- The misleading `attemptedAt`/`preparing` semantics were removed. Each stage
  is a separate guarded transition with its own timestamp: `prepared` →
  `handed_off` (requires the **latest** `job_application` draft revision to be
  reviewed, approved, and non-stale — an older approved revision does not
  count while a newer revision is still being edited; gives the owner the
  draft plus the source link) → `submitted_by_owner` (owner-reported LinkedIn
  submission) → `confirmed` (owner-confirmed outcome); `abandoned` is terminal
  and only valid before submission. Invalid transitions (double prepare,
  handoff without a reviewed latest draft, confirm straight after handoff,
  abandon after submission) are rejected and tested.

**Resolved during the provider (Stage 4A, 2026-12-13):** the V1 provider route
is the local Codex app-server (`codex app-server --stdio`, measured at Codex
CLI 0.177.4) authenticated against the owner's existing ChatGPT subscription —
no API key is copied or scraped. Every run uses a fail-closed per-run isolation
profile (fresh random permission-profile id + isolated `CODEX_HOME`, no
inherited config/MCP/auth) and requires a case-scoped `read` + `process` grant
before any case data reaches the provider; memory access is claim-granular.
This is synthetic-verified only: dedicated-home login and a live smoke run
remain unexercised, and browser dispatch is still disabled
([17](17-provider-execution.md)).

## Open questions and gates

1. Provider dedicated-home login and live smoke run — unexercised; the adapter
   and isolation are synthetic-verified only.
2. `sqlite-vec` portability on supported targets beyond linux-x64 — measured
   during validation, not assumed.
3. What are the measured latency, recall, and resource budgets? — measured
   during validation, not assumed.
4. The vault while the owner is away, the readable main database with disk encryption,
   the printed recovery code, no cloud reading of vault documents, and the vault inside a `.ego` — recommended in
   [26](26-file-system.md), owner review.
5. Which deployment mode serves later phone access? — later stage
   ([02](02-architecture.md)).
6. May Gmail be read through Google's API with reading access only? It would change the decision of 2026-12-15 —
   owner, before that slice ([29](29-checks-and-connectors.md)).

## Change policy

- Settled decisions change only through an explicit owner decision, recorded
  here with the review date.
- Proposals become settled when their gate evidence exists and is reviewed.
- Spec changes update the affected documents in the same change; the review
  date is stamped. Unresolved gates stay visible until resolved.
