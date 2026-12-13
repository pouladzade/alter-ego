# Architecture and stack

## Decision

Use TypeScript for application code. The backend runs on a supported Node.js LTS
release with NestJS. The UI uses React and Vite. Choose and pin exact compatible
versions during foundations; do not prescribe floating latest versions.

Native packaging and computational advantages do not currently justify a second
backend language. Managed runtimes are acceptable, and expected critical paths
involve models, websites, and document processing. Native libraries may still
power storage or inference under the TypeScript interfaces.

## System view

```mermaid
flowchart TD
    Owner[Owner] --> UI[Local web app]
    UI --> API[NestJS application API]
    API --> Conversation[Conversation and goals]
    API --> Memory[Knowledge and document services]
    Conversation --> Workflow[Durable scheduler and workflow engine]
    Workflow --> Worker[Scoped agent workers]
    Worker --> Provider[Provider adapters]
    Provider --> Runtime[Subscription-backed local runtime]
    Worker --> Tools[Controlled application tools]
    Tools --> Policy[Authorization and disclosure checks]
    Policy --> Memory
    Policy --> Browser[Managed browser worker]
    Memory --> DB[(SQLite)]
    Memory --> Vault[Private document vault]
    Workflow --> DB
    Policy --> DB
    Browser --> Sites[External websites]
```

## Modules and ownership

| Module                 | Owns                                                                  |
| ---------------------- | --------------------------------------------------------------------- |
| Identity and knowledge | Entities, claims, relationships, preferences, corrections             |
| Documents              | Vault metadata, versions, extraction and ingestion jobs               |
| Retrieval              | Authorized exact lookup, text search, vectors, evidence selection     |
| Goals and cases        | User objectives, domain-specific case state and links                 |
| Conversations          | Messages, user questions, task routing, visible summaries             |
| Authority              | Grants, approvals, policy evaluation, revocation, disclosure audit    |
| Workflows              | Runs, steps, leases, checkpoints, schedules, retry decisions          |
| Actions and outbox     | Prepared payloads, dispatch state, confirmation, reconciliation       |
| Agent runtime          | Provider adapters, session lifecycle, tool registration, cancellation |
| Accounts and browser   | Browser sessions, account scope, locks, manual handover               |
| Domains                | Task definitions, validation, lifecycle rules, UI configuration       |
| Operations             | Installation state, health, backup, updates, diagnostics              |

Use a modular monolith first: one codebase with explicit internal interfaces and
one application-owned SQLite database. Modules call typed services. MCP is an
adapter for agents and external clients, not the internal service bus.

## Runtime processes

The owner launches one application, which supervises provider and browser helpers.
A helper failure must not corrupt canonical data or silently terminate unrelated
work. Child processes receive scoped configuration and do not inherit broad
filesystem access or arbitrary environment secrets.

The control service remains responsive while runs wait for models or owner input.
Provider subprocesses and browser sessions may have separate lifetimes.
Do not equate one process with one permanent agent identity.

Initially serialize automation within each browser/account session. Parallel
research or reasoning can run under global budgets. Workers must not manipulate
the same active page concurrently.

## Durable state and disposable context

The database holds cases, approvals, facts, actions, and workflow checkpoints.
Provider conversation IDs and transcripts support continuity but cannot be the
sole record of progress. If a provider cannot resume, reconstruct scoped context
from application state and reconcile uncertain external work.

Search indexes and summaries are derived data with source references. They can
be rebuilt. Confirmed facts and action history cannot depend on an opaque
provider session remaining available.

## Provider boundary

Expose capabilities explicitly: structured output, streaming, tool calls,
questions, pause/resume, cancellation, usage reporting, and authentication state.
Adapters report unsupported features; the core must not pretend every provider
offers identical semantics. See [contracts](15-api-tool-contracts.md).

Subscription use is required. Validate the supported personal local-runtime
integration, including permissions and authentication, before dependent work.
Packaging does not imply permission to redistribute vendor binaries or provide
third-party subscription login. Verify the supported route.

Do not scrape tokens, depend on private APIs, or silently enable paid API fallback.
Record unsupported capabilities and review their impact with the owner.

## UI and deployment

Vite produces static assets served by the application. No separate frontend
server is needed in the installed product. The installer includes or manages
the supported Node runtime and required helpers; no global developer Node setup
should be required.

Use loopback binding initially with authenticated sessions and origin checks.
Remote phone access is a later authenticated deployment mode. A private network
does not replace application authorization.

## Extension boundaries

A domain contributes task definitions, typed case fields, transitions, tool
requirements, context selectors, and UI descriptors. Shared identity is not
copied into a new domain. Ordinary domains reuse core services; genuinely new
capabilities may require reviewed core changes.

Executable extensions are reviewed application code. Owner-created task
configurations are validated data and cannot weaken global policy. Models cannot
install arbitrary domain code or edit their own authorization rules.
