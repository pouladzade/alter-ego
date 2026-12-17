# Project brief — alter-ego

Last updated **2026-12-17**. Canonical: [`../01-product.md`](../01-product.md).

## Purpose

Its owner's digital clone: one core that is the owner, experts installed from files, and
limits only the owner can loosen. Inside the limits it acts alone; outside them it asks. It
is a local, owner-controlled application, not a hosted service.

## Scope (intended, long-term)

See [`../01-product.md`](../01-product.md) for the full vision and success
criteria. Core pillars:

- Shared identity with provenance-carrying claims ([`../03-memory-knowledge-graph.md`](../03-memory-knowledge-graph.md)).
- Private document store with searchable, rebuildable indexes ([`../05-documents-retrieval.md`](../05-documents-retrieval.md)).
- Controlled authority: read / process / disclose / act checks, limits, approvals outside them ([`../06-security-authority.md`](../06-security-authority.md)).
- Durable workflows and a first usable jobs/email domain ([`../09-domains.md`](../09-domains.md)).
- Installable experts, effects, limits, and generated pages
  ([`../27-expert-platform.md`](../27-expert-platform.md),
  [`../28-expert-specification.md`](../28-expert-specification.md)).
- A vault for secrets and an own file format ([`../26-file-system.md`](../26-file-system.md)).

## Shipped subset vs long-term spec

The data model, API, and workflow docs describe the **long-term target** in
full. **V1 implements a subset**, staged through
[`../12-roadmap-validation.md`](../12-roadmap-validation.md). A capability not in
a completed stage is not presented as available. Stages 0 to 5 and the browser agent are
built (version 0.2.0); the phases of 2026-12-17 have not started ([`progress.md`](progress.md)).

## First version (built)

- Local web chat.
- Identity and memory.
- Document store with FTS and vector retrieval.
- Jobs/email: cases and drafts, exact approvals, activity.
- Supported subscription-backed execution.
- Operations and launch.

## Out of scope for now

- Experts beyond jobs and email, until the platform exists ([`../12-roadmap-validation.md`](../12-roadmap-validation.md)).
- Real-account submissions — **not authorized during development**; synthetic tests only.
- Remote/phone deployment — a later authenticated mode ([`../02-architecture.md`](../02-architecture.md)).
