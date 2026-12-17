# Architecture and stack

## Decision

Use TypeScript for application code. The backend runs on a supported Node.js LTS
release with NestJS. The UI uses React and Vite. Choose and pin exact compatible
versions during foundations; do not prescribe floating latest versions.

Native packaging and computational advantages do not currently justify a second
backend language. Managed runtimes are acceptable, and expected critical paths
involve models, websites, and document processing. Native libraries may still
power storage or inference under the TypeScript interfaces.

## Target: one core, installed experts

Owner direction of 2026-12-17. The core is the clone; experts are data; capabilities are
reviewed code. Details: [27](27-expert-platform.md) for the platform,
[28](28-expert-specification.md) for its contract,
[26](26-file-system.md) for files, the vault, and formats.

```mermaid
flowchart LR
    In[Chat, voice, documents, email, web] --> Learn[Learning: source and trust level]
    Learn --> Mem[(Memory in SQLite)]
    Vaults[(Vault, documents and owner folders)] --> Mem
    Mem --> Ctx[Context builder]
    Exp[Installed experts] --> Agent[One clone agent]
    Ctx --> Agent
    Agent --> Gate[Limit gate]
    Gate -->|inside limits| Hands[Browser, shell, files, APIs]
    Gate -->|outside limits| Owner[Ask the owner]
    Hands --> Mem
```

| Part         | Today                                                     | Target                                                |
| ------------ | --------------------------------------------------------- | ----------------------------------------------------- |
| Skills       | Files for new experts; jobs and email still have own code | Experts installed from files                          |
| Conversation | Two agents: the Chat screen and the board                 | One agent that survives a restart                     |
| Context      | Built for case drafts only                                | One builder for every chat and task                   |
| Limits       | Checked when a task starts                                | Checked at the moment of each effect                  |
| Files        | One store, readable on disk, PDF and text                 | Sealed vault, encrypted documents, catalogued folders |
| Search       | Documents, one vector per page                            | All memory, short passages                            |

## System view

The first version and still the base. The target above replaces the parts listed in its table.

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
    Memory --> Vault[Document store]
    Workflow --> DB
    Policy --> DB
    Browser --> Sites[External websites]
```

## Modules and ownership

| Module                 | Owns                                                                            |
| ---------------------- | ------------------------------------------------------------------------------- |
| Identity and knowledge | Entities, claims, relationships, preferences, corrections                       |
| Documents              | Vault, document records and sets, extraction and ingestion jobs                 |
| Files                  | Object store, keys, catalogued folders, undo journal, import, export            |
| Retrieval              | Authorized exact lookup, text search, vectors, evidence selection               |
| Goals and cases        | User objectives, domain-specific case state and links                           |
| Conversations          | Messages, user questions, task routing, visible summaries                       |
| Authority              | Limits, limit gate, effect ledger, grants, approvals, disclosure log            |
| Experts                | Installed experts, their review, versions, tests, settings, and generated pages |
| Context                | What a given task may know about the owner                                      |
| Workflows              | Runs, steps, leases, checkpoints, schedules, retry decisions                    |
| Actions and outbox     | Prepared payloads, dispatch state, confirmation, reconciliation                 |
| Agent runtime          | Provider adapters, session lifecycle, tool registration, cancellation           |
| Accounts and browser   | Browser sessions, account scope, locks, manual handover                         |
| Domains                | Goals, cases, and drafts; skills themselves move to Experts                     |
| Operations             | Installation state, health, backup, updates, diagnostics                        |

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

An expert contributes instructions, task schemas, knowledge, document types, and tests
as data ([28](28-expert-specification.md)). Its screens are generated from those files. Shared identity is never copied into an expert.
Adding one changes no core code, no database rule, and no screen.

Capabilities (browser, shell, files, APIs) are reviewed application code. A genuinely
new ability still needs a core release. Experts cannot weaken limits, and no model can
install an expert or edit its own authorization rules.
