# API and tool contracts

Specification established 2026-12-12; reviewed 2026-12-13. Contracts the
modules will implement; nothing here is an implemented product feature.
Signatures are illustrative TypeScript, not final API definitions.

## Principles

- Each module owns its contract ([02](02-architecture.md)) and validates at its
  boundary. Modules depend on typed service interfaces, not on other modules'
  internals.
- Authority is never ad hoc: every read, processing, disclosure, and action
  goes through the Authority module ([06](06-security-authority.md)).
- Errors are typed and machine-readable; events have envelopes; consumers are
  idempotent; ordering is per aggregate ([04](04-data-model.md)).

## Error model

```ts
interface AppError {
  code: ErrorCode;
  message: string;
  correlationId: string;
  details?: unknown;
}
type ErrorCode =
  | 'VALIDATION'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'PERMISSION_DENIED'
  | 'STALE_GRANT'
  | 'APPROVAL_MISMATCH'
  | 'UNKNOWN_OUTCOME'
  | 'CANCELLED'
  | 'PROVIDER_ERROR'
  | 'PROVIDER_UNAVAILABLE'
  | 'RATE_LIMITED'
  | 'AUTH_FAILURE'
  | 'UNSUPPORTED_CAPABILITY'
  | 'LEASE_CONFLICT'
  | 'HANDOVER_REQUIRED';
```

`STALE_GRANT` and `APPROVAL_MISMATCH` are terminal for the attempted effect:
they block the action, are audited, and surface to the owner; no code path
turns them into a retry.

## Event envelope

```ts
interface DomainEvent {
  id: string;
  type: string;
  aggregateType: string;
  aggregateId: string;
  occurredAt: string;
  causationId?: string;
  correlationId?: string;
  payload: unknown;
}
```

Events flow through the outbox at-least-once; consumers apply them
idempotently. Core events include: `ClaimAccepted`, `ClaimSuperseded`,
`GrantRevoked`, `ApprovalGranted`, `ApprovalExpired`, `ActionQueued`,
`ActionDispatched`, `ActionOutcomeUnknown`, `ActionConfirmed`, `QuestionAsked`,
`HandoverRequested`, `HandoverResolved`, `IndexRebuilt`, `BackupCompleted`.

## Module contracts (key operations)

**Knowledge**: `upsertClaim(input): Claim`, `decideClaim(id, decision)`,
`supersedeClaim(id, successor)`, `resolveContradiction(a, b, resolution)`,
`deleteSubject(entityId)`. All return or schedule invalidation of dependent
summaries and drafts ([03](03-memory-knowledge-graph.md)).

**Documents**: `ingest(vaultFileId): IngestionJob`,
`listVersions(vaultFileId)`, `deleteVaultFile(id)` (tombstone + projection
invalidation) ([05](05-documents-retrieval.md)).

**Retrieval**: `lookup(subject, field, grantContext)`, `search(query, grantContext)`,
`traverse(startEntity, relTypes, depth, grantContext)`. `grantContext` carries
the evaluating run; results include source references and are filtered by the
Authority module before returning.

**Authority**: `evaluateRead(ctx)`, `evaluateProcessing(ctx)`,
`evaluateDisclosure(ctx)`, `evaluateAction(ctx)` — each returns an audited
allow/deny with reason. `revokeGrant(id, reason)`; `submitApproval(request)`;
`decideApproval(id, decision)`; `verifySnapshot(actionId): boolean` re-checks
the payload hash against the approved snapshot at dispatch.

**Workflows**: `startRun(definition, input): runId`, `pauseRun`, `resumeRun`,
`cancelRun`, `checkpoint(runId, kind, payload)`, `heartbeat(leaseId)`,
`acquireLease(runId)` (returns a lease carrying a fencing token),
`releaseLease(runId)`.

**Actions**: `prepareAction(input): actionId` (assigns idempotency key and
payload hash), `dispatch(actionId)` (transactional CAS claim, then fresh grant

- snapshot + `valid_until` + lease-fencing re-checks at the send boundary, then
  outbox enqueue), `markOutcome(actionId, outcome, evidence)`,
  `reconcile(actionId)` (read-only verification; never blind retry)
  ([07](07-agents-workflows.md)).

**Accounts/Browser**: `acquireAccountLock(accountId, holder)`,
`releaseAccountLock`, `requestHandover(accountId, runId, kind)`,
`resolveHandover(requestId)`, `resumeAfterHandover(runId)`.

**Operations**: `health(): HealthReport`, `backup(): BackupManifest`,
`restore(manifest)` ([11](11-installation-operations.md)).

**Experts** (designed, [28](28-expert-specification.md)): `inspect(file): ExpertReview`,
`install(review, limits)`, `practise(expertId): TestReport`, `enable`, `disable`, `remove`,
`createTask(expertId, taskId, input)`, `page(expertId): PageDescription`,
`report(expertId, reportId, period)`, `saveSettings(expertId, values)`. Input, result, and settings
are validated against the expert's schemas. This replaces `registerDomain`.

**Limit gate** (designed): `request(effect: EffectRequest): Decision`, `settle(permitId, outcome)`,
`setLimit(rule)` (owner only). The types and the order of the checks are in
[28](28-expert-specification.md), sections 5 and 6. Capabilities refuse to act without a permit.

**Context** (designed): `build(task, purpose): Context`. Every item carries its source and
trust level.

**Files** (designed, [26](26-file-system.md)): `unlockVault()`, `lockVault()`, `store`, `open`,
`export(kind, scope)`, `inspectImport(file)`, `import(review)`, `addRoot(path)`, `undo(id)`.

## News routes (built)

The checks of [29](29-checks-and-connectors.md) expose these owner-only routes, with zod schemas in
`packages/shared/src/news.ts`:

- `GET /api/news` → `{ items: NewsItem[], checks: CheckState[] }`: items not dismissed and due now,
  newest first, at most 50; checks, one per schedule whose task has `news`.
- `POST /api/news/:id/dismiss`
- `POST /api/news/dismiss-all`
- `GET /api/news/quiet-hours`
- `PUT /api/news/quiet-hours` (body validated; `null` is allowed)

Chat tool `read_news` reads one item by id as data. Its title and line are marked as text from outside
and are never instructions; no tool starts a task because of an item.

## Secrets routes (built)

The vault follows the shared contract in `packages/shared/src/secrets.ts`: `GET /api/secrets` returns
the status plus names (it works while locked); `POST /api/secrets/setup` wraps a fresh vault key with
the owner's sign-in passphrase and returns the recovery code once; `POST /api/secrets/unlock` opens it
with either the passphrase or the recovery code, throttled after five wrong tries; `POST /api/secrets/lock`
locks it; `POST /api/secrets`, `PUT /api/secrets/:id` (an empty or missing `secret` keeps the stored
one), `DELETE /api/secrets/:id` and `POST /api/secrets/:id/reveal` manage the entries, with reveal only
while open. Every value is sealed with AES-256-GCM and bound to its row, and the audit log records only
an entry's id and name, never a value, username, note, passphrase or recovery code.

## Document record routes (built)

The contract is `packages/shared/src/document-records.ts`. `GET /api/documents/types` returns the shipped
types and sets; `GET /api/documents/records` every record of a document that is not deleted;
`PUT /api/documents/:documentId/record` creates or replaces the record of a document (from the screen it
is `confirmed`) and refuses an unknown type, a field the type does not have, an end date for a type that
does not end and a period of the wrong kind; `DELETE /api/documents/:documentId/record` removes it.
`GET /api/documents/sets/:setId/missing?period=2025` answers `{ set, period, slots: [{ label, need, have,
missing }] }` from confirmed records, and `GET /api/documents/ending?days=90` lists confirmed records whose
end date is within the days or past, nearest first. Saves and deletes are audited as
`document_record.save` and `document_record.delete`. The chat has `documents_list` (with each record),
`document_record_propose` (saved as `proposed`), `document_set_missing` and `documents_ending`; every
`never_model` value reaches it as `(hidden)`.

## Provider adapter contract

```ts
interface ProviderCapabilities {
  structuredOutput: boolean;
  streaming: boolean;
  toolCalls: boolean;
  questions: boolean;
  pauseResume: boolean;
  cancellation: boolean;
  usageReporting: boolean;
  authState: boolean;
}
interface ProviderAdapter {
  capabilities(): ProviderCapabilities;
  call(request: ModelRequest, signal: AbortSignal): Promise<ModelResponse>;
  reportUsage(callId: string): Usage;
  authState(): AuthState; // authenticated | expired | blocked
}
```

- Adapters declare what they support; the core must not pretend every provider
  offers identical semantics ([02](02-architecture.md)). Unsupported
  capabilities degrade explicitly (`UNSUPPORTED_CAPABILITY`) and surface to
  the owner as recorded impact.
- Failure semantics: timeouts and rate limits are bounded retries with backoff
  for side-effect-free calls; authentication failures block the run and
  surface in the UI; model errors map to `PROVIDER_ERROR` with provider detail
  redacted as needed. There is **no silent fallback to another paid API**
  ([12](12-roadmap-validation.md)).
- Cancellation: the abort signal is honored between provider calls and inside
  tool loops; an in-flight external effect is marked `outcome_unknown`, never
  assumed ([07](07-agents-workflows.md)).
- The adapter uses the owner's existing subscription route; its feasibility is
  demonstrated in a spike before dependent work.

## Tool contract for agents

```ts
interface ToolDefinition {
  name: string;
  schema: unknown; // JSON Schema for parameters
  requires: ('read' | 'process' | 'disclose' | 'act')[];
  resources: ResourceRef[]; // subjects, documents, accounts involved
}
```

- A run can invoke only tools declared by its workflow definition and
  permitted by its grants. Enforcement lives in the tool runtime — in code,
  not in prompts — and every invocation is audited with parameters and results
  tagged by provenance ([06](06-security-authority.md)).
- Parameters are validated against the schema before execution; validation
  failures are `VALIDATION` errors, never partial executions.
- Tools that touch the browser route through the Accounts module and respect
  account locks ([07](07-agents-workflows.md)).

**Chat tools** (`apps/api/src/agent/`): the owner chat exposes the same actions as the screens
(`get_profile`, `memory_*`, `list_tasks`, the expert and schedule tools, `read_log`, ...).
`system_look({ look, unit? })` runs one read-only look at this computer ([09](09-domains.md), the
Linux expert): the look is chosen by id and runs over exact argument lists, the returned text is
marked as output of this computer, and each use is audited as `system.look` with the look id and
unit only — never the output.

## Dispatch contract

1. `prepareAction` pins payload + recipients + target into a snapshot hash and
   assigns the idempotency key.
2. `submitApproval` binds the snapshot to an approval; owner decision is
   recorded ([06](06-security-authority.md)).
3. `dispatch` claims the action with a transactional compare-and-swap
   (`Queued → Dispatching`), then re-evaluates grants, verifies the snapshot
   hash, checks `valid_until`, and validates the run's lease fencing token at
   the send boundary — not only when the action was enqueued to the outbox.
4. Delivery is at-least-once. The local idempotency key prevents duplicate
   local dispatch, but does not guarantee exactly-once external effects where
   the recipient lacks idempotency support; fencing and reconciliation close
   that gap ([07](07-agents-workflows.md)).
5. The outcome is confirmed or reconciled; reconciliation evidence is stored
   with the attempt ([07](07-agents-workflows.md)).

## Cancellation contract

Cancellation propagates an abort signal to the run's provider calls and tools,
cancels child runs, and releases leases. Work already dispatched is not
presumed successful or failed: it is reconciled. A cancelled run leaves
checkpoints that explain where it stopped.

## Versioning

Contracts version with their modules. Breaking changes require a migration and
a documentation update in the same change ([13](13-decisions.md)); consumers
are updated before a contract is removed.
