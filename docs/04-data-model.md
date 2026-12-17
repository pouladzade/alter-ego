# Data model

Specification established 2026-12-12; reviewed 2026-12-13. This describes the
long-term model. What exists today is listed first; everything else is intended.

## Scope and principles

One application-owned SQLite database holds all canonical structured state:
identity, claims, goals, cases, authority records, workflow state, actions, and
document metadata. Original files live in the private vault outside source
control ([05](05-documents-retrieval.md), [26](26-file-system.md)); the database stores references,
hashes, and extracted text only.

- **Typed records, not triples.** Identity, financial, and case data use
  dedicated tables with named columns. Do not model everything as generic
  subject/predicate/value rows ([03](03-memory-knowledge-graph.md)).
- **Provenance on knowledge.** Consequential assertions are `claim` rows with
  source, review state, and validity.
- **Append-only where it matters.** Approval snapshots, action attempts,
  disclosure records, and the audit log are never updated in place.
- **Projections are rebuildable.** FTS indexes, vectors, and derived summaries
  are downstream artifacts with lineage ([05](05-documents-retrieval.md)).
- **Extensible domains are validated data.** Domain case payloads are JSON
  validated against a pinned schema version and cannot weaken global policy
  ([09](09-domains.md)).

## What exists today

Migrations 001 to 013 (version 0.2.0).

| Group                   | Tables                                                                                                                                        |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| In the inventory below  | Entities, claims and evidence, documents and passages, goals, conversations, grants, approvals, actions, workflow runs, audit, owner sessions |
| Case workflow, extra    | `candidate_claim`, `case_event`, `draft`, `draft_assumption`                                                                                  |
| Agent                   | `agent_task`, `agent_event`, `agent_settings` ([20](20-browser-agent.md))                                                                     |
| Provider                | `provider_run`, `provider_usage` ([17](17-provider-execution.md))                                                                             |
| Operations              | `app_meta`, `backup_pin`, `retention_event`, `schema_migrations`, `owner_credential` ([16](16-operations.md))                                 |
| Left from old mail code | `mail_connection`, `mail_import`, `mail_dispatch`, `job_source`, `secret` ([18](18-gmail-linkedin.md))                                        |

**Not built:** the typed identity and financial records, preferences, derived summaries,
`index_generation`, `outbox`, `policy_rule`, accounts and browser tables, and everything under
"Planned for experts, limits, and files".

## Conventions

| Concern      | Rule                                                                                                                                                                    |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identifiers  | Opaque application-generated TEXT ids (ULID). Natural values are attributes, never primary keys.                                                                        |
| Time         | UTC instants as ISO 8601 strings with zone offset; date-only strings for calendar dates. Preserve original precision and source zone on extraction.                     |
| Money        | INTEGER minor units plus an ISO 4217 currency column. No floating point.                                                                                                |
| Enums        | TEXT columns restricted by CHECK constraints or application validation; documented per column.                                                                          |
| Foreign keys | `PRAGMA foreign_keys=ON` on every connection; the application is the single writer.                                                                                     |
| Concurrency  | WAL journal mode and a configured `busy_timeout`; helper processes never open the database.                                                                             |
| JSON columns | Validated against a schema version stored with the row; used for extensible payloads, never for authority-relevant fields.                                              |
| Deletion     | Tombstone columns (`deleted_at`, `revoked_at`, `invalidated_at`) drive visibility; physical removal follows the retention policy ([11](11-installation-operations.md)). |

## Table inventory

### Identity and knowledge

| Table              | Purpose                                                                                      | Key constraints                                                                                                                                                |
| ------------------ | -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| entity             | Persons, organisations, places, events, documents, goals, cases.                             | PK id; kind CHECK                                                                                                                                              |
| entity_alias       | Names, emails, handles, document numbers as evidence-backed attributes.                      | PK id; FK entity; UNIQUE(entity, kind, value); FK claim nullable                                                                                               |
| relationship       | Typed edges between entities, derived from accepted claims.                                  | PK id; FKs subject/object entity; FK claim NOT NULL; UNIQUE(subject, object, rel_type, claim)                                                                  |
| claim              | Assertions with provenance, predicate, typed value, review state, validity, sensitivity.     | PK id; FK subject_entity; FK supersedes_claim; index (subject_entity, field); index review_state                                                               |
| claim_evidence     | Evidence items supporting or contradicting a claim.                                          | PK id; FKs claim, evidence_item; UNIQUE(claim, evidence_item, role)                                                                                            |
| evidence_item      | A source passage, message, page, or web capture.                                             | PK id; kind CHECK; content_hash                                                                                                                                |
| memory_update      | Ledger of instructed learning, extractions, corrections, merges, deletions.                  | PK id; FK run nullable; FK reversed_by nullable                                                                                                                |
| derived_summary    | Generated digests with input lineage and invalidation.                                       | PK id; index (scope_kind, scope_id); invalidated_at nullable                                                                                                   |
| preference         | Owner preferences and settings, scoped and versioned.                                        | PK id; FK claim; partial UNIQUE(scope, key) where active                                                                                                       |
| summary_dependency | Normalized input lineage of a derived summary: which claims and passages it was built from.  | PK id; FK summary (derived_summary); FK claim nullable; FK passage nullable; UNIQUE(summary, claim, passage); CHECK (claim IS NOT NULL OR passage IS NOT NULL) |
| draft_dependency   | Normalized assumptions of a prepared draft artifact: which claims and passages it relied on. | PK id; FK action (draft); FK claim nullable; FK passage nullable; UNIQUE(action, claim, passage); CHECK (claim IS NOT NULL OR passage IS NOT NULL)             |

### Typed identity and financial records

| Table             | Purpose                                                                                                                                                                                      | Key constraints                                                                                                                                                                                          |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| employment        | Versioned employment records; "current employer" derives from date ranges, never from ingestion order. A corrected version is a new row, never an in-place rewrite.                          | PK id; FKs person_entity, organisation_entity, claim; UNIQUE(person_entity, organisation_entity, version_no); partial UNIQUE(person_entity, organisation_entity, start_date) where superseded_at IS NULL |
| residence         | Registered, postal, and actual addresses with validity ranges.                                                                                                                               | PK id; FKs person_entity, claim                                                                                                                                                                          |
| identity_document | Passports, IDs, residence permits, versioned per issuance and renewal. A renewed passport is a new version, not an overwrite. Document numbers are secret references, not plaintext columns. | PK id; FKs person_entity, claim; issued_at, expires_at; partial UNIQUE(document_number_ref) where revoked_at IS NULL; index (person_entity, doc_type)                                                    |
| income_statement  | Payslips, tax assessments, bank statements as typed financial records.                                                                                                                       | PK id; FKs person_entity, employment nullable, source_document; amount_minor, currency, basis CHECK                                                                                                      |

### Goals, cases, and conversations

| Table        | Purpose                                                                                             | Key constraints                                                        |
| ------------ | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| goal         | An owner objective such as a job or housing search.                                                 | PK id; state CHECK (active, paused, completed, abandoned)              |
| case         | A domain work item bound to a goal; typed payload validated against a pinned domain schema version. | PK id; FK goal nullable; FKs domain/version; state CHECK               |
| conversation | A chat thread or case thread.                                                                       | PK id; FK case nullable                                                |
| message      | Conversation messages; the author is owner, coordinator, or system.                                 | PK id; FK conversation; FK run nullable                                |
| question     | Structured clarifications asked of the owner by a run.                                              | PK id; FKs case, run; state CHECK (open, answered, expired, withdrawn) |

### Authority

| Table             | Purpose                                                                                        | Key constraints                                                                                                       |
| ----------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| grant             | Scoped permission for a grantee (run, agent, case) over a resource, with purpose and validity. | PK id; FK case nullable; partial UNIQUE(grantee_kind, grantee_id, perm, resource_kind, resource_id) where not revoked |
| approval          | An owner decision that authorizes a specific external effect.                                  | PK id; FKs case, action nullable, run; decision CHECK; valid_until nullable                                           |
| approval_snapshot | Immutable exact payload bound to an approval.                                                  | PK id; FK approval; payload_hash; UNIQUE(approval, payload_hash)                                                      |
| disclosure_record | What was disclosed to whom, why, and when.                                                     | PK id; FK approval; append-only by convention                                                                         |
| policy_rule       | Versioned, code-deployed policy definitions with an audit trail.                               | PK id; UNIQUE(domain, name, rule_version)                                                                             |

### Workflows and actions

| Table               | Purpose                                                                           | Key constraints                                                                    |
| ------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| workflow_run        | One durable execution of a reviewed workflow definition.                          | PK id; FK case nullable; state CHECK; input_snapshot_hash                          |
| workflow_step       | A step within a run with attempts and results.                                    | PK id; FK run; UNIQUE(run, seq); state CHECK                                       |
| workflow_checkpoint | Restorable snapshots of input, plan, question, or progress.                       | PK id; FKs run, step nullable                                                      |
| workflow_lease      | Exclusive, expiring ownership of a run.                                           | PK id; UNIQUE(run); holder; expires_at                                             |
| action              | A prepared external effect with exact payload and dispatch state.                 | PK id; FKs case, run, step, approval nullable; idempotency_key UNIQUE; state CHECK |
| action_attempt      | One dispatch attempt with result and fingerprint.                                 | PK id; FK action; UNIQUE(action, attempt_no); append-only by convention            |
| outbox              | Durable at-least-once delivery of application events to UI, helpers, and workers. | PK id; FKs aggregate; locked/delivered state columns                               |

### Documents and retrieval

| Table              | Purpose                                                                                    | Key constraints                                                                                         |
| ------------------ | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| vault_file         | A file in the vault, addressed by content hash.                                            | PK id; UNIQUE(relative_path); deleted_at nullable                                                       |
| vault_file_version | Immutable version of a vault file.                                                         | PK id; FK vault_file; UNIQUE(vault_file, version_no); content_hash                                      |
| document           | Parsed content derived from one file version.                                              | PK id; FK vault_file_version                                                                            |
| document_page      | Per-page text with its own hash.                                                           | PK id; FK document; UNIQUE(document, page_no)                                                           |
| passage            | A page or chunk unit used for search and evidence.                                         | PK id; FKs document, vault_file_version; UNIQUE(document, vault_file_version, start_offset, end_offset) |
| passage_embedding  | A vector for a passage from one embedder/model version.                                    | PK id; FK passage; UNIQUE(passage, embedder_ref, model_version); invalidated_at nullable                |
| index_generation   | Metadata for FTS/vector build generations, including source watermark and change sequence. | PK id; FK; state CHECK; partial UNIQUE(kind, schema_version) where state = active                       |
| ingestion_job      | One extraction or embedding job over a file version.                                       | PK id; FK vault_file_version; state CHECK                                                               |

### Accounts, browser, sessions, and audit

| Table            | Purpose                                                                                      | Key constraints                                                                       |
| ---------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| account          | A website/email account used by the owner; credentials are secret references, not plaintext. | PK id; UNIQUE(site_key, label); disabled_at nullable                                  |
| browser_profile  | Browser storage profile per account.                                                         | PK id; UNIQUE(account)                                                                |
| browser_session  | A launched browser session for a profile.                                                    | PK id; FKs account, browser_profile; state CHECK                                      |
| account_lock     | Serialization: one active automation or manual handover per account.                         | PK id; UNIQUE(account); held_by; expires_at nullable                                  |
| handover_request | Owner handover for CAPTCHA, login, or consent.                                               | PK id; FKs account, run; state CHECK (requested, owner_handling, resolved, cancelled) |
| owner_session    | Authenticated local UI sessions.                                                             | PK id; UNIQUE(token_hash); expires_at; revoked_at nullable                            |
| audit_log        | Every authority decision and external effect; append-only by convention.                     | PK id; indexes (actor, action), (target_type, target_id)                              |

The FTS index is a separate FTS5 virtual table (external content over
`passage`). It is a rebuildable projection, not a canonical table
([05](05-documents-retrieval.md)).

### Planned for experts, limits, and files

Designed 2026-12-17. Built so far (migrations 014 to 019): `expert`, `expert_version`,
`expert_setting`, `expert_role`, `expert_package`, `topic_rule`, `limit_rule`, `effect_ledger` and `schedule`; the rest is not built. The numbers of the one
total stay in `agent_settings` and are read from there. The rules are in [28](28-expert-specification.md) for experts,
limits and the ledger, and in [26](26-file-system.md) for files.

| Table                       | Purpose                                                                                          |
| --------------------------- | ------------------------------------------------------------------------------------------------ |
| expert, expert_version      | Installed experts, reviewed content hash, active version                                         |
| expert_setting              | The owner's preferences per expert; never a permission                                           |
| expert_role                 | Experts the owner made on the screen or in the chat                                              |
| expert_package              | The `.expert` files the owner installed or changed, the last 10 of each expert                   |
| topic_rule                  | Topic rules: followed, not guaranteed                                                            |
| schedule                    | What an expert does by itself: task, form, when, next time, and how the last time went           |
| follow_up                   | What the clone does once named tasks have ended; `agent_task.told` says what the owner has heard |
| site_trust                  | Which site is trusted for which expert, and how it was earned                                    |
| limit_rule                  | Owner limits per expert and effect, versioned                                                    |
| effect_ledger               | Reservation and outcome of every effect; unique duplicate key                                    |
| vault_section               | Name and wrapped key; its items are sealed outside this database                                 |
| document_group              | Name and sharing rule                                                                            |
| media_rule                  | Owner rules for photos and videos                                                                |
| document_record             | Type, holder, issuer, dates, period, fields, review state; replaces one table per document type  |
| doc_type, doc_set           | Schemas and checklists, from the core or an expert                                               |
| task_pass                   | One-task permission for named vault items                                                        |
| catalog_root, catalog_entry | The owner's own folders and files, left in place                                                 |
| undo_journal                | File changes, written before they happen                                                         |
| memory_item                 | One search index over all memory ([03](03-memory-knowledge-graph.md))                            |
| forgotten                   | Ids of deleted records, so an old export cannot restore them                                     |

Changes to existing tables: `agent_task.kind` is no longer a fixed list (migration 016); new experts use
`expert_task` and name expert and task in the payload. Later it becomes an expert, version, and task id; `disclosure_record` may refer to a limit or task pass as
well as an approval; records that can be exported gain `extra` for unknown fields.
`identity_document` and `income_statement` above are superseded by `document_record` with
document types.

## Entity-relationship overview

```mermaid
erDiagram
    ENTITY ||--o{ ENTITY_ALIAS : has
    ENTITY ||--o{ CLAIM : subject_of
    CLAIM ||--o{ CLAIM_EVIDENCE : backed_by
    EVIDENCE_ITEM ||--o{ CLAIM_EVIDENCE : supports
    ENTITY ||--o{ RELATIONSHIP : from_or_to
    ENTITY ||--o{ EMPLOYMENT : employed
    EMPLOYMENT ||--o{ INCOME_STATEMENT : pays
    VAULT_FILE ||--o{ VAULT_FILE_VERSION : versions
    VAULT_FILE_VERSION ||--o{ DOCUMENT : renders
    DOCUMENT ||--o{ PASSAGE : has
    PASSAGE ||--o{ PASSAGE_EMBEDDING : embedded_as
    GOAL ||--o{ CASE : opened
    CASE ||--o{ WORKFLOW_RUN : runs
    WORKFLOW_RUN ||--o{ WORKFLOW_STEP : steps
    WORKFLOW_RUN ||--o{ ACTION : takes
    ACTION ||--o{ ACTION_ATTEMPT : attempts
    ACTION ||--o{ APPROVAL : needs
    APPROVAL ||--o{ APPROVAL_SNAPSHOT : pins
    APPROVAL ||--o{ DISCLOSURE_RECORD : records
    CASE ||--o{ GRANT : authorizes
    WORKFLOW_RUN ||--o{ GRANT : authorizes
    CASE ||--o{ QUESTION : asks
    CASE ||--o{ CONVERSATION : discusses
    ACCOUNT ||--o{ ACCOUNT_LOCK : serialized_by
    ACCOUNT ||--o{ HANDOVER_REQUEST : hands_over
    DERIVED_SUMMARY ||--o{ SUMMARY_DEPENDENCY : depends_on
    CLAIM ||--o{ SUMMARY_DEPENDENCY : feeds
    ACTION ||--o{ DRAFT_DEPENDENCY : assumes
    CLAIM ||--o{ DRAFT_DEPENDENCY : assumed
```

## Critical tables in detail

**claim** — every consequential assertion. Columns beyond the inventory:

- **Predicate and typed value.** `field` names the property or relationship the
  claim asserts; `value_type` declares how `value` must be interpreted (text,
  integer, decimal, money, date, boolean, reference), and `value` holds the
  payload in the declared shape. `value` is validated against `value_type` on
  write; authority-relevant fields never store opaque JSON.
- **Provenance.** `source_kind` (owner_stated, extracted, inferred, system),
  `source_ref` and `source_span` point at evidence; `recorded_at` records when
  the application learned it.
- **Review state.** `review_state` is one of proposed, accepted, disputed,
  superseded, withdrawn. Contradictions coexist as competing accepted or
  disputed claims until an explicit resolution ([03](03-memory-knowledge-graph.md)).
- **Validity versus revision history.** `valid_from`/`valid_to` describe the
  real-world interval the fact is true; `supersedes_claim` plus `superseded_at`
  describe when the application replaced this row with a successor. These are
  distinct axes: a fact can be superseded long after its validity ended, or
  remain valid while a correction is still proposed. Supersession creates a new
  `claim` row and never rewrites the old row's value, predicate, or provenance
  in place.
- **Authority metadata.** `sensitivity` and `processing_scope` drive the four
  checks ([06](06-security-authority.md)).

**summary_dependency / draft_dependency** — normalized lineage links, not
denormalized id lists. `derived_summary` rows and prepared draft artifacts
(`action` rows in `Draft` state) record exactly which `claim` and `passage`
rows they consumed. When a claim is superseded or a passage is invalidated,
these links let the system find every summary to invalidate and every draft to
flag for revalidation ([03](03-memory-knowledge-graph.md),
[07](07-agents-workflows.md)). Storing lineage in dedicated rows — rather than
an `input_claim_ids` array — keeps the dependency graph queryable and
consistent.

**grant** — `perm` is one of read, process, disclose, act; `resource_kind` and
`resource_id` scope it to a subject, case, document, account, or tool; `purpose`
and `case` record why it exists; `revoked_at` makes it ineffective everywhere.
Authorization always evaluates grants at the moment of use ([06](06-security-authority.md)).

**approval / approval_snapshot** — an approval authorizes exactly the snapshot
it references: recipients, target, and payload bytes with a SHA-256 hash. Any
later edit creates a new snapshot and requires a new decision. Dispatch
re-verifies the hash ([07](07-agents-workflows.md)).

**action / action_attempt** — `idempotency_key` is unique per action;
`payload_hash` pins the content. Each attempt stores a `request_fingerprint`
(target + payload + version) so a retry can be proven identical. Outcomes are
recorded per attempt, never guessed ([07](07-agents-workflows.md)).

**outbox** — event envelope with aggregate reference, causal id, and delivery
state. Consumers are idempotent; ordering is per aggregate
([15](15-api-tool-contracts.md)).

**vault_file_version / passage / passage_embedding** — the lineage chain from
original file to searchable content. Embeddings record embedder and model
version so a model change triggers a rebuild rather than mixing vectors
([05](05-documents-retrieval.md)).

## Lifecycle rules

- Claims move through review states; supersession never mutates the old row's
  value, predicate, or provenance — the successor is a new row and the
  superseded row keeps its recorded values.
- Superseding or disputing a claim invalidates dependent `derived_summary` rows
  through `summary_dependency`, and flags drafts that assumed the old value
  through `draft_dependency` for revalidation
  ([03](03-memory-knowledge-graph.md), [07](07-agents-workflows.md)).
- Revoking a grant or approval blocks queued but not yet dispatched actions;
  dispatched effects are reconciled, not rolled back
  ([06](06-security-authority.md)).
- Deleting a vault file tombstones the row and invalidates its passages,
  embeddings, and summaries; FTS rows are removed at the next rebuild.

## Backup and deletion implications

Backups must capture the database and the vault as one consistent unit with a
manifest of file hashes, because document metadata and claims reference vault
versions ([11](11-installation-operations.md)). Physical deletion is governed
by retention policy; tombstones keep history queryable without deleted content.
