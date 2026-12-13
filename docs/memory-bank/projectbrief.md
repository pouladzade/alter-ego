# Project brief — alter-ego

Last updated **2026-12-13**. Canonical: [`../01-product.md`](../01-product.md).

## Purpose

A personal digital representative that shares one owner identity, keeps
evidence-backed memory, delegates to specialized agents, and acts on the owner's
behalf only under explicit, revocable authority. It is a local, owner-controlled
application — not a hosted service.

## Scope (intended, long-term)

See [`../01-product.md`](../01-product.md) for the full vision and success
criteria. Core pillars:

- Shared identity with provenance-carrying claims ([`../03-memory-knowledge-graph.md`](../03-memory-knowledge-graph.md)).
- Private document vault with searchable, rebuildable indexes ([`../05-documents-retrieval.md`](../05-documents-retrieval.md)).
- Controlled authority: read / process / disclose / act checks, exact approvals ([`../06-security-authority.md`](../06-security-authority.md)).
- Durable workflows and a first usable jobs/email domain ([`../09-domains.md`](../09-domains.md)).

## Shipped subset vs long-term spec

The data model, API, and workflow docs describe the **long-term target** in
full. **V1 implements a subset**, staged through
[`../12-roadmap-validation.md`](../12-roadmap-validation.md). A capability not in
a completed stage is not presented as available. As of this writing, no stage is
complete — the application does not exist yet.

## Current V1 focus

- Local web chat.
- Identity and memory.
- Document vault with FTS and vector retrieval.
- Jobs/email: cases and drafts, exact approvals, activity.
- Supported subscription-backed execution.
- Operations and launch.

## Out of scope for now

- Later domains: housing, tax, health, immigration/legal/finance ([`../09-domains.md`](../09-domains.md)).
- Real-account submissions — **not authorized during development**; synthetic tests only.
- Remote/phone deployment — a later authenticated mode ([`../02-architecture.md`](../02-architecture.md)).
