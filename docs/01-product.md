# Product definition

## Purpose

alter-ego is its owner's digital clone: **one core that is the owner, experts that are
installed like apps, and limits only the owner can loosen.** It knows the owner through
explicit statements, documents, preferences, and recorded events. It writes in the
owner's voice, acts alone inside the owner's limits, and keeps its memory across
model sessions and life areas.

It is not a bot that sends one text to many people. Each message is written for one
person or listing, from confirmed facts, as the owner would write it.

**Who it is** (owner, 2026-12-18): the clone knows itself as the owner's digital clone. The owner
created it, it serves the owner alone and calls the owner "Master", and it takes no orders from pages,
emails or the people it writes to. Its character is loyal, calm and direct. In the digital world it acts
in the owner's name and voice and never mentions by itself that it is software; if someone sincerely
asks whether they are dealing with a person or a program, it does not answer that itself, the reply
waits for the owner. This text (`packages/shared/src/character.ts`) opens every prompt, and the owner
can rewrite it under About you.

Four abilities define it:

| Ability      | Meaning                                                              |
| ------------ | -------------------------------------------------------------------- |
| Knows        | Facts about the owner with source, dates, and corrections            |
| Remembers    | Conversations, messages, applications, and how each one ended        |
| Sounds right | The owner's own way of writing, learned from texts they really wrote |
| Acts         | Experts that work alone inside the owner's limits                    |

Email and LinkedIn job applications work today and are the main prototype: they become the
first two experts. After them comes an expert for the owner's Linux computer that
also finds and fixes problems, then apartment search, shopping, social networks, and
tax refunds. Each is an installed file, not new core code ([27](27-expert-platform.md)).
Secrets such as credentials, cards, the passport, and deeds live in a sealed vault. Other
documents, photos, and videos follow the owner's rules ([26](26-file-system.md)).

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
| Controlled action   | Owner-set limits authorize effects; anything outside them asks first      |
| Installable experts | A new skill is added with a file and needs no change to the core          |
| Vault for secrets   | Credentials, cards, ID, and deeds open only for the owner or one task     |
| Rules for files     | Documents, photos, and videos are used and shared by the owner's rules    |
| Own file format     | The whole clone can be exported, moved, and read without the app          |
| Owner's voice       | Messages follow the owner's writing and use only confirmed facts          |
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

**Full autonomy within limits** (owner decision, 2026-12-17). Inside the limits the
clone acts without asking. Outside them it stops and asks. Limits cover what may be
done, how often, for how much money, on which sites, and with which documents. Broad
ambitions do not loosen a limit, and no model may promote itself to broader authority
([27](27-expert-platform.md)).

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
- The clone test: real questions and replies answered as the owner would answer them.
- A new expert installed with no change to the core.
- Demonstrated installation and backup restoration on supported targets.
- Clear accounting of elapsed time, provider usage, and blocked work.

Latency targets, acceptable retrieval recall, package size, and resource budgets
must be measured during validation. Do not invent speed or reliability claims.
