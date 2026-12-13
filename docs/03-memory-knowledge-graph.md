# Memory and the personal knowledge graph

## Logical model

Memory is a typed temporal knowledge graph backed by relational records.
Entities identify people, organisations, places, documents, events, goals, and
cases. Relationships describe their connections. Claims attach evidence,
qualifiers, validity, and review state to information about those entities.

Semantic search finds related content; a graph represents explicit relationships.
A document vault preserves original files. A graph does not establish truth
merely by storing a statement as an edge.

## One owner, authorized views

Identity has one authoritative home. Workers receive projections appropriate to
their task. Legal name, location, citizenship, address, and document numbers do
not have to share the same access policy.

A payslip can be useful to housing and tax workflows. Store it once and grant
access by purpose and case. Do not assign exclusive ownership of all income data
to one agent or duplicate it into every domain.

```mermaid
graph LR
    Person[Person] -->|has| Employment[Employment record]
    Employment -->|with| Organisation[Organisation]
    Employment -->|valid during| Period[Time interval]
    Payslip[Payslip document] -->|supports| Income[Income claim]
    Income -->|from| Employment
    Payslip -->|covers| Month[Month]
    Payslip -->|original| File[Vault file]
    Application[Housing application] -->|applicant| Person
    Application -->|needs| Requirement[Income evidence requirement]
    Requirement -->|candidate evidence| Payslip
```

This graph does not approve releasing the payslip. Candidate evidence, read
access, model processing permission, and recipient approval are separate.

## Memory categories

| Category                   | Examples                                               | Update behavior                       |
| -------------------------- | ------------------------------------------------------ | ------------------------------------- |
| Identity and relationships | Names, employment, residence, contacts                 | Versioned authoritative records       |
| Goals and preferences      | Work location, housing budget, writing style           | Scoped, conditional, revisable        |
| Evidence                   | Messages, PDFs, source passages, owner statements      | Sources preserved with provenance     |
| Episodes                   | Applications, replies, decisions, meetings             | Recorded events linked to cases       |
| Procedures                 | Form knowledge, task methods, site observations        | Versioned and evaluated for staleness |
| Working context            | Temporary plan, current conversation, pending question | Scoped to run/thread; expirable       |

Do not make everything an untyped subject/predicate/value triple. Income needs
amount, currency, gross/net basis, period, employment, and source. Salary
expectation is a different concept. Employment is a record supporting several
relationships and attributes.

## Claims and authority

Every consequential assertion records:

- Subject and typed field or relationship.
- Value and qualifiers, including units and currencies.
- Source kind and identifier; document page or message span when available.
- Whether it was stated by the owner, extracted, or inferred.
- Review state: proposed, accepted, disputed, superseded, or withdrawn.
- Real-world validity interval, where known.
- Recorded time and supersession history.
- Sensitivity, processing scope, and provenance dependencies.

Extraction confidence can prioritize review. It is not proof or permission.
Do not use a model's numerical self-confidence as an automatic trust threshold
for legal identity, money, or external declarations.

## Time and contradictions

Track when information applies and when the application learned it. Store
instants in UTC and preserve original date precision and source zone. Use
date-only fields for issue/expiry dates that are calendar dates.

Example: in December the owner announces a February job change. The current
employer remains current until the effective change. Tax queries can retrieve
prior employment. Unknown end dates remain unknown; ingestion time is not an
inferred real-world start or end date.

Conflicting sources can coexist as claims. Do not overwrite one solely because
its file arrived later. Use explicit clarification or an approved source-
resolution policy. A later source may describe an earlier period.

Changes invalidate dependent summaries, search projections, and unsent draft
assumptions. Revalidate affected prepared actions. Preserve the information that
supported historical actions without rewriting their history.

## Entity resolution

Use stable identifiers. Names and email addresses are attributes, not universally
safe identities. Two recruiters with the same name must not merge automatically.
Represent aliases with evidence. Ambiguous merges need review; retain merge
history and support correcting a bad merge.

## Controlled learning

An explicit instruction such as "Remember my notice period is two months" can
become an accepted fact with the message as its source and a visible acknowledgment.
Missing qualifiers or contradictions trigger clarification.

Extraction creates candidate claims. Low-risk fields may be accepted by a
defined ingestion policy; consequential or conflicting fields need stronger
evidence or owner review. Repeated edits can propose a preference; they cannot
silently change identity or authority.

A website's incorrect profile is a claim about what the website displays, not a
correction to the person's identity. Inference must remain identifiable when used
in a draft. Leading a team of ten does not establish ten current direct reports.

## Context assembly

Construct context from task policy, a small authorized identity projection,
relevant current facts, case state, and retrieved evidence. Keep unrelated
conversations and full document collections out of default context. Coordinators
receive scoped results, not automatic unrestricted access to specialist data.

Exact queries supply current values, text/vector search finds passages, and
graph traversal finds related records. All use the same authorization layer.

## Forgetting and correction

The owner can correct or remove personal information. Deletion follows a
retention policy covering files, extracts, vectors, summaries, logs, provider
transcripts, and backups. Do not promise immediate erasure from immutable backups
or external systems; document retention and limits.

## Graph engine decision

Initially canonical typed tables and relationship tables in SQLite form the
graph. Traverse through the knowledge service using joins and bounded recursive
queries. Do not maintain a second independently editable graph.

Consider another engine only after measured queries demonstrate a need. If one
is introduced, explicitly define whether it is a rebuildable projection or a
deliberate new source of truth.
