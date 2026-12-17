# 27 — Expert platform

Status: **designed 2026-12-17, partly built.** Jobs and email load and run from files, every expert
has its own limits, and its page is drawn from its JSON. Network is the first further expert.
The owner can install an expert, read and change its file, make roles, and write rules. Not built: paying,
trusted sites, and practice tests. The owner decided that new agents are added by
installing an expert file, not by changing code, and that the owner defines the limits. This
replaces "domains are reviewed code" ([13](13-decisions.md)).

| Question                                     | Answered in                                                       |
| -------------------------------------------- | ----------------------------------------------------------------- |
| What is the idea, and how safe is it?        | This document                                                     |
| What exactly must an expert and the core do? | [28](28-expert-specification.md), which wins where the two differ |
| Which experts are planned?                   | [09](09-domains.md)                                               |
| When is it built?                            | [12](12-roadmap-validation.md)                                    |

## One clone, many experts

alter-ego is one person's digital clone. An expert is a skill it can learn, not a second
personality. Every expert uses the same identity, memory, voice, limits and log.

```mermaid
flowchart TD
    subgraph Experts[Experts: installed files]
      E1[Jobs] ~~~ E2[Email] ~~~ E3[Linux] ~~~ E4[Apartment] ~~~ E5[Shopping] ~~~ E6[Social] ~~~ E7[Tax refund]
    end
    Experts --> Contract[One expert format]
    Contract --> Core
    subgraph Core[Core: the clone]
      Identity[Identity and memory] ~~~ Context[Context builder] ~~~ Gate[Limit gate] ~~~ Runner[Task runner] ~~~ Screens[Generated screens] ~~~ Journal[Ledger and undo]
    end
    Core --> Hands
    subgraph Hands[Capabilities: reviewed code]
      Browser ~~~ Shell ~~~ Files ~~~ Documents ~~~ APIs[Official APIs, later]
    end
```

| Layer            | Is                                              | Changes by         |
| ---------------- | ----------------------------------------------- | ------------------ |
| **Experts**      | Instructions, forms, reports, knowledge         | Installing a file  |
| **Core**         | Identity, context, limits, runner, screens, log | A reviewed release |
| **Capabilities** | Browser, shell, files, documents, APIs          | A reviewed release |

**The honest boundary.** An expert contains no program code, but its instructions steer a
model, so they are powerful. Safety therefore comes from the core and the capabilities, not
from trusting the text. An expert that needs a new ability, such as a bank connection, needs
that capability added to the core once.

### The problem this solves

Four task kinds (`linkedin_search`, `linkedin_apply`, `gmail_read`, `gmail_send`) are named
in ten source files: the shared types, a database rule, the agent prompt, the chat tool and
six dashboard files. A fifth kind would have changed all of them.

Solved for new experts: they share the one kind `expert_task`, and everything else comes from their file. The
network expert was the first one added this way. What it needed and the contract did not have yet, several
counted actions in one task, was added to the contract, not to the expert.

## Full autonomy within limits

The owner's rule of 2026-12-17. Limits are set on **effects** (send, submit, post, pay, delete),
not on experts, so they also cover experts that do not exist yet.

**What an expert can really do = what it asks for ∩ what the owner allows ∩ what the core
permits.** The strictest answer wins.

```mermaid
sequenceDiagram
    participant E as Expert session
    participant C as Capability
    participant G as Limit gate (code)
    participant L as Effect ledger
    E->>C: I want to submit this
    C->>G: effect, target, site, exact content
    G->>L: reserve: count, money, duplicate
    alt inside the limits
        G->>C: one-use permit for this content
        C->>C: perform
        C->>L: confirmed, failed or unknown
    else outside the limits
        G-->>E: waiting for the owner
    end
```

What follows from it:

1. The gate runs at the moment of the effect. For jobs and email it is built
   ([20](20-browser-agent.md)).
2. Only the owner loosens a limit, with a click on the Limits screen. No model has a tool for it.
3. A message into a running task cannot widen it. A reading task stays a reading task.
4. Attempts count, also failed and unclear ones, and an unclear result is never repeated blindly.
5. Stop always works, even when the session has expired.

## Where enforcement is strong and where it is not

| Capability | How the gate holds                                                                                                                                                                                                                     | Strength |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| Files      | Only allowed folders are visible; every change is journalled first                                                                                                                                                                     | Strong   |
| Shell      | Runs in a sandbox (`bubblewrap`) with write access only to allowed folders and no network by default. For diagnosis it also sees a read-only view of logs and system settings, without the app's data, key stores and browser profiles | Strong   |
| APIs       | The core makes the call                                                                                                                                                                                                                | Strong   |
| Browser    | Allowed sites only; a permit for final buttons; no scripts, no sending with Enter                                                                                                                                                      | Partial  |

**Why the browser is only partial.** The core cannot fully know what a page sends when a button is
clicked. It narrows what the model can do, checks the real button and the real price, and stops
when unsure ([28](28-expert-specification.md), section 7). A page can still surprise it. Therefore:

- On a new site the first three outgoing actions ask. When all three are confirmed, the site works
  alone inside the limits.
- Shopping also needs a limit outside the app, such as a card with a low balance.

Checked on the development laptop: `bubblewrap` starts without administrator rights, hides
everything outside the allowed folder, and blocks the network.

### Website rules

For every site the core enforces: stop that site at the first warning or CAPTCHA and tell the
owner; a separate count and pace per site; one site's problem does not stop another. Today one
warning pauses everything. Some sites' terms forbid automation. The owner decides that risk per
site; the design does not try to hide from detection.

## Context: who am I for this task

One context builder serves chat and every expert. It already exists in part for drafts in the
provider module and is extended, not rewritten ([03](03-memory-knowledge-graph.md)). It includes
only facts the expert declared in `needs` and its purpose allows, the owner's writing examples for
messages, earlier contact with the same person, and cited search results.

**Trust levels** travel with every item:

| Level         | Source                        | May become a fact  | May give instructions |
| ------------- | ----------------------------- | ------------------ | --------------------- |
| `owner`       | The owner said or typed it    | Yes                | Yes                   |
| `document`    | The owner's own documents     | After confirmation | No                    |
| `third_party` | Emails, websites, other files | After confirmation | No                    |
| `expert`      | An installed expert           | No                 | Below the core rules  |

Once text from an email or website enters a session, the runner removes the shell from that
session. Buying stays possible, because a shopping task always reads websites: it is alone only
inside the owner's budget, on the sites the owner allowed, with the price read by the core. Text on
a page can never change the budget, the sites or the delivery address. The Linux expert looks
things up on the web in a separate session that returns only a summary, marked as third party.

### Messages in the owner's voice

A message must be specific to the listing or person, written in the owner's voice, true to
confirmed facts, consistent with what was already said to that person, and not a near copy of
another message. Near copies are found in code. Truth and consistency are checked by a second
reading of the finished text, which helps but guarantees nothing.

## What already works must keep working

The owner uses the agent today to apply to LinkedIn jobs, with the CV. During every phase:

- Job applications keep running without a new question or approval. The current limits become the
  owner's first limit rules, and LinkedIn and Gmail do not count as new sites.
- The resume saved in LinkedIn is part of the application (`submit`). A CV from the `work`
  documents follows that group's starting rule, "alone, to the recipient of the task".
- The existing task kinds stay until the jobs expert passes the same tests, then they are
  switched over with the queue and history kept.

## Build slices and gates

**The main prototype is email and job applications on LinkedIn** (owner, 2026-12-17). Slices 1 to 4
lead to it. Other experts come after it.

| Slice                    | Phase | Gate                                                                                                                                  |
| ------------------------ | ----- | ------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Limit gate and ledger | 1     | No test can get an effect past a limit, including by messages into a running task                                                     |
| 2. Loader and forms      | 2     | The four existing kinds run as two experts with the same behaviour                                                                    |
| 3. Generated page        | 2     | Limits, settings and reports of both experts come from their files; report totals equal the ledger                                    |
| 4. Main prototype        | 2     | Jobs and email complete one run from search to application to reply, inside the limits ([28](28-expert-specification.md), section 10) |
| 5. Flexibility test      | 2     | A pretend shopping expert is added with files only and buys on a local test page inside its budget, never outside                     |
| 6. Install screens       | 2     | An update that asks for more cannot run before it is reviewed                                                                         |
| 7. Shell capability      | 3     | Blocked commands stay blocked; every file change can be undone                                                                        |

**Left out of version 1:** a marketplace, signatures, experts that call each other, and
experts with program code.
