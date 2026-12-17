# Agents and workflows

Specification established 2026-12-12; reviewed 2026-12-17. Intended behavior,
not an implemented product feature.

**Direction of 2026-12-17:** skills are experts installed from files, and effects inside
the owner's limits need no approval ([27](27-expert-platform.md)).

| Path                                 | Used by                                     | States                                      |
| ------------------------------------ | ------------------------------------------- | ------------------------------------------- |
| Expert tasks                         | The browser agent today, every expert later | [28](28-expert-specification.md), section 4 |
| Cases and drafts with exact approval | The older jobs and email workflow           | This document                               |

Both follow the durability rules below. The second path moves to the first once jobs and email are
experts; no new work is added to it. Two simplifications follow from what was built: one process owns the queue
(guaranteed by the lifecycle lock, [16](16-operations.md)), so the task queue needs no
leases; and `effect_ledger` carries the reservation, duplicate key, and outcome for every
effect.

## Execution model

A workflow is a reviewed code definition (`definition_key` + version) executed
as `workflow_run` rows with steps, checkpoints, and a lease ([04](04-data-model.md)).

- Runs record an input snapshot hash so a later definition change cannot
  silently reinterpret an old run.
- Agents are runs, not permanent identities: a worker process exists for the
  duration of its lease, and its context is assembled per step from task
  policy, an authorized identity projection, case state, and retrieved
  evidence ([03](03-memory-knowledge-graph.md)).
- Provider transcripts support continuity but are never the sole record of
  progress ([02](02-architecture.md)).

## Durable execution

- `workflow_lease`: exclusive, expiring ownership of a run, renewed by
  heartbeat, and carrying a fencing token. If a worker dies, the lease expires
  and another worker resumes the run from the latest checkpoint — no blind
  restart of external work. Any dispatch, checkpoint write, or step claim by a
  worker whose fencing token is stale is rejected.
- `workflow_checkpoint`: input, plan, question, and progress snapshots. Restore
  order is recorded; a question checkpoint means the run waits for the owner,
  not for a lease.
- Steps are idempotent by key; re-running a completed step is a no-op.

## Actions, idempotency, and unknown outcomes

```mermaid
stateDiagram-v2
    [*] --> Draft
    Draft --> Queued: inside the limits
    Draft --> PendingApproval: outside the limits
    PendingApproval --> Approved
    PendingApproval --> Rejected
    Approved --> Queued
    Queued --> Dispatching
    Dispatching --> ConfirmedSuccess
    Dispatching --> ConfirmedFailure
    Dispatching --> OutcomeUnknown
    OutcomeUnknown --> Reconciling
    Reconciling --> ConfirmedSuccess
    Reconciling --> ConfirmedFailure
    Reconciling --> NeedsOwner
    NeedsOwner --> Reconciling
    NeedsOwner --> Cancelled
    ConfirmedFailure --> PendingApproval
    ConfirmedSuccess --> [*]
    Cancelled --> [*]
```

- Each action has a unique `idempotency_key` and an exact payload pinned by
  hash. Approval binds the snapshot ([06](06-security-authority.md)).
- A local idempotency key prevents duplicate _local_ dispatch of the same
  action, but it cannot guarantee exactly-once _external_ effects where the
  recipient has no idempotency support of its own. The dispatch transition is
  therefore a transactional compare-and-swap: `Queued → Dispatching` succeeds
  only if the action is still `Queued`, so two workers cannot both claim the
  same send.
- Lease fencing protects against a stale worker: a dispatch, checkpoint write,
  or step claim carries the run's fencing token and is rejected when the token
  is older than the current lease holder, preventing a resumed run from
  re-sending work it no longer owns.
- **Fresh checks at the send boundary.** Permission, approval hash, and
  `valid_until` are re-evaluated at the actual send boundary, not only when the
  action is enqueued to the outbox; a grant revoked or approval expired after
  enqueue still blocks the send.
- **Unknown outcomes are reconciled before retry.** If a dispatch's result is
  unclear (timeout after send, ambiguous response), the action becomes
  `outcome_unknown` and a read-only reconciliation step verifies the real state
  (sent folder, portal status, application state). Only a confirmed failure or
  an explicit owner decision allows a retry. Blind resending is forbidden.
- Reconciliation records the evidence for the concluded outcome in
  `action_attempt.detail`.

## Cancellation

Cancellation is cooperative: an abort signal propagates through provider calls
and tool loops, child runs are cancelled, and leases are released. An approved
action that is already in flight when cancellation arrives is marked
`outcome_unknown` and reconciled — cancellation never guesses an external
outcome.

## Browser serialization and handover

- `account_lock` serializes automation per account/profile: one active
  automation or manual handover at a time. Parallel research runs operate under
  global budgets, but two workers never drive the same account session
  ([02](02-architecture.md)).
- A CAPTCHA or warning stops that site for every expert; other sites continue. Today it pauses
  everything ([20](20-browser-agent.md)).
- CAPTCHA, login, or consent triggers a `handover_request`. The run suspends
  (checkpoint + lease release), the UI notifies the owner, the owner resolves
  it in the managed browser using the same profile, and the run resumes after
  re-acquiring the lock. The owner's session state (cookies) is preserved
  because the profile never changed hands across accounts.
- Handover requests expire; an unanswered request surfaces as blocked work, not
  as a silent failure.

## Scheduling

Built 2026-12-17. The owner says what should happen by itself, in the chat ("every morning at 9, look for
new jobs") or with "At set times" in the start form of an expert. A clock in the API looks every 20 seconds
(`apps/api/src/schedules/`).

- **When:** on chosen days at a time, every few hours, or one time. Times are the local time of the computer,
  so nine stays nine when the clocks change. (Counts per day still follow UTC.)
- **At its time** the task goes into the same queue as if the owner had pressed the button, and the runner
  does this task only. What the owner left waiting keeps waiting until Start is pressed. Limits, questions, the switch of the expert and autopilot hold as always. A
  schedule never gives an expert more than it has.
- **Never twice:** the next time is written before anything starts. While the last one is still open, no second
  one is added.
- **Missed times** (computer off, or autopilot off) are made up for once, unless the next time is less than an hour away.
- **Stop** stays stop: what the clock queued earlier does not start again by itself before its next time. After a
  break it tries again every five minutes. With the count of today used up it waits for its next time.
- **Afterwards** the app says in the conversation how it went. That text can quote emails and websites, so it is
  shown to the owner but never given to the chat agent as its own words; the agent gets the task id and reads the
  result with a tool, as data.
- A task whose file leaves `schedule` out of `can_start` cannot be repeated, such as applying to one job.

Not built: checks that remember what they have seen ([29](29-checks-and-connectors.md)), budgets per goal, and
schedules that run on another computer.

## Failure semantics

| Failure class | Handling                                                           |
| ------------- | ------------------------------------------------------------------ |
| Transient     | Bounded retry with backoff for side-effect-free work.              |
| Permanent     | Step fails, error surfaces to the owner with context.              |
| Unknown       | Reconciliation before any retry (above).                           |
| Authorization | Block, audit, surface to the owner; no model-initiated workaround. |

## Approval flow summary

This applies to effects in mode "ask" or outside a limit. Effects in mode "alone" skip
steps 1 and 2; the limit gate authorises them in step 3.

1. A run prepares an action and submits the exact payload for approval.
2. The owner approves or rejects the snapshot in the UI ([08](08-interaction-ui.md)).
3. Dispatch re-evaluates grants and re-verifies the snapshot hash.
4. The attempt is recorded; the outcome is confirmed or reconciled.
5. The case and activity timeline reflect the confirmed result.
