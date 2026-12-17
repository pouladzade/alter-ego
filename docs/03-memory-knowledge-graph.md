# Memory and the personal knowledge graph

## Logical model

Memory is a typed temporal knowledge graph backed by relational records.
Entities identify people, organisations, places, documents, events, goals, and
cases. Relationships describe their connections. Claims attach evidence,
qualifiers, validity, and review state to information about those entities.

Semantic search finds related content; a graph represents explicit relationships.
The document store preserves original files. A graph does not establish truth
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
    Payslip -->|original| File[Original file]
    Application[Housing application] -->|applicant| Person
    Application -->|needs| Requirement[Income evidence requirement]
    Requirement -->|candidate evidence| Payslip
```

This graph does not approve releasing the payslip. Candidate evidence, read
access, model processing permission, and permission to send it are separate; the last comes from
a limit, a sharing rule, or an approval ([28](28-expert-specification.md)).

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

## One index over all memory

Status: designed 2026-12-17, not built. Today only uploaded documents are searchable.

The originals stay in the tables they already live in. One `memory_item` index points to
all of them, so a single question can search facts, documents, messages, events,
decisions, and writing examples. It is a projection: it can be deleted and rebuilt.

| Field     | Meaning                                        |
| --------- | ---------------------------------------------- |
| `kind`    | fact, passage, message, event, decision, style |
| `source`  | The original record                            |
| `trust`   | owner, document, third party, expert           |
| `purpose` | Where it may be used                           |
| `text`    | A short passage, about 200 to 400 tokens       |
| `vector`  | Made locally                                   |

There is no separate store for episodes. Case events, agent events, messages, and draft
revisions already record what happened; they are indexed, not copied. Sealed vault text
never enters this index ([26](26-file-system.md)).

**Trust decides what may become a fact.** What the owner says is accepted directly. What
the owner's documents say is proposed. Other people's text can be quoted but never
becomes a fact without confirmation and never counts as an instruction.

## Voice and judgement

Status: designed, not built. No writing style or decision history is learned today.

- **Voice** starts with examples: texts the owner really wrote and chose, in German and
  English. Similar ones are shown to the model when a message is written. Text written by
  the clone is never used as an example of the owner's voice.
- **Judgement** comes from recorded choices: what the owner accepted, turned down, or
  edited, with the reason when given. Patterns are proposed as preferences; the owner
  confirms them.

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

One context builder serves chat, drafts, and every expert ([27](27-expert-platform.md)). A
version for case drafts exists in the provider module and is extended. The free-text
profile used by the browser agent becomes a view generated from accepted facts, so a
corrected fact reaches every task.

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
