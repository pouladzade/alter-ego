# Product definition

## Purpose

alter-ego is a persistent digital representative of its owner. It knows the owner
through explicit statements, documents, preferences, and recorded events. It
carries out bounded tasks, communicates through one coherent interface, and
retains useful context across model sessions and life areas.

The first useful capabilities are job search, job applications, and email
assistance. Housing search follows. Tax preparation, immigration administration,
legal assistance, health organisation, and financial administration are future
domains with their own evidence and authority requirements.

Continuity belongs to the application: changing a model, provider, or worker
session must not erase the owner's identity, goals, decisions, or history.

## Owner experience

The owner can say: "Find suitable jobs, prepare applications, and tell me what
needs my attention." Later: "Start looking for apartments; my maximum warm rent
is 1,500 EUR." The application reuses authorized identity and employment records,
creates a housing goal, and asks for missing criteria in context.

There is one conversation entry point and access to individual tasks.
Specialists may work independently, but questions, results, and requests are
presented coherently. Internal worker transcripts are optional diagnostics.

## Required capabilities

| Capability          | Observable behavior                                                       |
| ------------------- | ------------------------------------------------------------------------- |
| Persistent identity | Correcting a current fact updates future authorized uses                  |
| Personal memory     | Answers identify sources and distinguish uncertainty                      |
| Document intake     | Original files remain available; extracted fields are reviewable          |
| Goal management     | Goals have scope, constraints, progress, and pause/stop controls          |
| Scoped delegation   | Each worker receives only required data and powers                        |
| Controlled action   | Standing grants or individual approvals authorize external effects        |
| Durable execution   | Restarting preserves questions and avoids blind repeat submissions        |
| Communication       | Chat, questions, approvals, and activity ship in the first useful release |
| Local operation     | Closing the UI does not stop the running local service                    |
| Portability         | Installation and backup require no developer tooling                      |

## Product boundaries

Start with a single-owner local product. Phone access is a later authenticated
client of the same installation. Concurrent independent installations and
database synchronization are outside the initial scope.

Learning means recording and revising memory under explicit rules. Training or
fine-tuning a personal model is not required. Judge the clone by accurate recall,
appropriate actions, and the owner's ability to correct it.

Autonomy is bounded by the owner. Broad ambitions do not grant permission to
submit declarations, spend money, accept contracts, or disclose documents.
Domain rules define delegable actions and required confirmations. No model may
promote itself to broader authority.

## Personal settings versus software policy

Locations, salary targets, topics, communication style, and other personal
choices belong in editable owner memory. They must not be baked into code or
seeded from unapproved sources. Checking access and recording action
outcomes are software invariants.

The product supports explicit exclusions (for example, an owner may choose to
exclude certain industries, locations, or opportunity types) as editable
onboarding preferences, without hardcoding any specific owner's preference set
into software. Examples in these documents are generic and synthetic; no
personal data belongs in the repository.

## Success measures

- Correct current answers, with supporting evidence when needed.
- Relevant English and German source material retrieved successfully.
- No unauthorized information in worker context or external actions in tests.
- No duplicate submissions caused by retries or restart.
- Accurate distinction between attempted and confirmed actions.
- Fewer repeated questions after the owner supplies an answer.
- Demonstrated installation and backup restoration on supported targets.
- Clear accounting of elapsed time, provider usage, and blocked work.

Latency targets, acceptable retrieval recall, package size, and resource budgets
must be measured during validation. Do not invent speed or reliability claims.
