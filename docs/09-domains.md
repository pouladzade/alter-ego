# Domains

Specification established 2026-12-12; reviewed 2026-12-13. Intended behavior,
not an implemented product feature.

## Domain contract

A domain contributes reviewed application code plus validated data:

- Task definitions with completion criteria.
- Typed case field schema and a pinned schema version (case payloads validate
  against it) ([04](04-data-model.md)).
- Lifecycle transitions for cases.
- Tool requirements and context selectors.
- UI descriptors for tasks and approvals.

Domain data cannot weaken global policy: a case payload or task configuration
never grants permissions the authority layer denies ([06](06-security-authority.md)).
Adding a genuinely novel capability may still require reviewed core changes —
there is no promise that it never does ([02](02-architecture.md)).

## First usable workflow: jobs and email

The first release delivers one end-to-end, owner-controlled workflow
([12](12-roadmap-validation.md)):

1. **Job search** — the owner defines a goal with criteria (role, location,
   exclusions). Exclusions are generic editable preferences stored in owner
   memory and applied per goal ([01](01-product.md)). Searches run read-only
   with the owner's browsing profile; opportunities deduplicate by URL and
   identifier.
2. **Application case** — an identity projection plus the job description
   produces draft application material. Drafts record the claims they assumed;
   changed claims flag drafts for revalidation before submission.
3. **Approval** — the owner reviews the exact payload, edits as needed, and
   approves the snapshot ([06](06-security-authority.md)).
4. **Dispatch** — submission happens through the owner's email account or,
   after the browser feasibility gate, a job portal. Portal submission is
   gated until it is demonstrated end to end with no live account.
5. **Reconciliation** — sent-folder or portal state confirms the outcome;
   unknown outcomes are never blindly retried ([07](07-agents-workflows.md)).

**Email drafts** follow the same pattern: read mail within a granted scope,
draft replies, send only after exact approval, verify the sent folder.

## Later domains

Each expansion has its own evidence and authority requirements and requires
owner approval to start ([12](12-roadmap-validation.md)):

| Domain                      | Core reuse                                                | Notes                                                             |
| --------------------------- | --------------------------------------------------------- | ----------------------------------------------------------------- |
| Housing                     | Employment, residence, income statements, vault documents | Budget as goal constraints; payslips as income evidence.          |
| Tax                         | Income statements, identity documents                     | High scrutiny; no submission without explicit owner confirmation. |
| Health                      | Documents, appointments as events                         | Highest sensitivity defaults; minimal disclosure by default.      |
| Immigration, legal, finance | Identity, documents, procedures                           | Follow the same four-check authority model.                       |

## Owner control

Every domain respects: pause/stop per goal and case, revocable grants, exact
approvals for external effects, visible activity and usage accounting, and the
rule that no model promotes itself to broader authority ([01](01-product.md)).
