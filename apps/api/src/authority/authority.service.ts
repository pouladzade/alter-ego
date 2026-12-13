import { Injectable, Inject } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type {
  Action,
  Approval,
  AuditEntry,
  CreateGrantInput,
  DecideApprovalInput,
  Grant,
  Permission,
  PrepareActionInput,
  ResourceKind,
} from '@alter-ego/shared';
import {
  ActionRepository,
  ApprovalRepository,
  AuditRepository,
  GrantRepository,
  WorkflowRepository,
  newId,
} from '@alter-ego/storage';
import type { AuthorizationContext, Grantee } from '../authorization/authorization-context';
import { requireOwner } from '../authorization/authorization-context';
import {
  approvalMismatch,
  leaseConflict,
  notFound,
  staleGrant,
  unsupported,
  validation,
} from '../errors';

/** The evaluation result for one of the four authorization decisions. */
export interface Decision {
  readonly allowed: boolean;
  readonly reason?: string;
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/** Fingerprint binding recipients, target, version, and payload hash together. */
function fingerprint(input: {
  recipient: string;
  target: string;
  version: string;
  payloadHash: string;
}): string {
  return sha256([input.recipient, input.target, input.version, input.payloadHash].join('\n'));
}

/**
 * Stage 2 authority: scoped grants, exact-payload approvals with immutable
 * snapshots, the append-only audit log, and deny-by-default evaluation for
 * worker grantees. There is no coordinator bypass; the owner principal is the
 * only fully authorized identity and it is established by a validated session.
 *
 * External dispatch is intentionally unavailable: dispatch re-runs every check
 * at the send boundary and then reports the capability as unavailable rather
 * than performing any real effect.
 */
@Injectable()
export class AuthorityService {
  constructor(
    @Inject(GrantRepository) private readonly grants: GrantRepository,
    @Inject(ApprovalRepository) private readonly approvals: ApprovalRepository,
    @Inject(AuditRepository) private readonly audit: AuditRepository,
    @Inject(ActionRepository) private readonly actions: ActionRepository,
    @Inject(WorkflowRepository) private readonly workflows: WorkflowRepository,
  ) {}

  /** Owner-only: create a scoped grant. */
  createGrant(ctx: AuthorizationContext, input: CreateGrantInput): Grant {
    requireOwner(ctx);
    const grant = this.grants.create(input);
    this.audit.record({
      actor: 'owner',
      action: 'grant.created',
      decision: 'allow',
      targetType: 'grant',
      targetId: grant.id,
      reason: `${input.perm} on ${input.resourceKind}:${input.resourceId}`,
    });
    return grant;
  }

  revokeGrant(ctx: AuthorizationContext, id: string, reason: string): Grant {
    requireOwner(ctx);
    const grant = this.grants.revoke(id, reason);
    if (!grant) {
      throw notFound('grant', id);
    }
    this.audit.record({
      actor: 'owner',
      action: 'grant.revoked',
      decision: 'deny',
      targetType: 'grant',
      targetId: id,
      reason,
    });
    return grant;
  }

  listGrants(ctx: AuthorizationContext): Grant[] {
    requireOwner(ctx);
    return this.grants.list();
  }

  /**
   * Evaluates one of the four checks for a grantee at the moment of use.
   * Deny-by-default: a worker requires an active (non-revoked, non-expired)
   * grant; only the owner principal is fully authorized.
   */
  evaluate(
    grantee: Grantee,
    perm: Permission,
    resourceKind: ResourceKind,
    resourceId: string,
    purpose: string,
  ): Decision {
    if (grantee.kind === 'owner') {
      this.audit.record({
        actor: 'owner',
        action: `evaluate.${perm}`,
        decision: 'allow',
        targetType: resourceKind,
        targetId: resourceId,
        reason: purpose,
      });
      return { allowed: true };
    }
    const candidates = this.grants.listActive(
      grantee.kind,
      grantee.id,
      perm,
      resourceKind,
      resourceId,
    );
    const now = new Date().toISOString();
    const valid = candidates.find((grant) => grant.validUntil === null || grant.validUntil > now);
    if (!valid) {
      const reason = `no active grant: ${perm} on ${resourceKind}:${resourceId} for ${grantee.kind}:${grantee.id}`;
      this.audit.record({
        actor: `${grantee.kind}:${grantee.id}`,
        action: `evaluate.${perm}`,
        decision: 'deny',
        targetType: resourceKind,
        targetId: resourceId,
        reason,
      });
      return { allowed: false, reason };
    }
    this.audit.record({
      actor: `${grantee.kind}:${grantee.id}`,
      action: `evaluate.${perm}`,
      decision: 'allow',
      targetType: resourceKind,
      targetId: resourceId,
      reason: purpose,
    });
    return { allowed: true };
  }

  evaluateRead(
    grantee: Grantee,
    resourceKind: ResourceKind,
    resourceId: string,
    purpose: string,
  ): Decision {
    return this.evaluate(grantee, 'read', resourceKind, resourceId, purpose);
  }

  evaluateProcess(
    grantee: Grantee,
    resourceKind: ResourceKind,
    resourceId: string,
    purpose: string,
  ): Decision {
    return this.evaluate(grantee, 'process', resourceKind, resourceId, purpose);
  }

  evaluateDisclose(
    grantee: Grantee,
    resourceKind: ResourceKind,
    resourceId: string,
    purpose: string,
  ): Decision {
    return this.evaluate(grantee, 'disclose', resourceKind, resourceId, purpose);
  }

  evaluateAct(
    grantee: Grantee,
    resourceKind: ResourceKind,
    resourceId: string,
    purpose: string,
  ): Decision {
    return this.evaluate(grantee, 'act', resourceKind, resourceId, purpose);
  }

  /** Owner-only: prepare an external-effect draft with a pinned payload hash. */
  prepareAction(ctx: AuthorizationContext, input: PrepareActionInput): Action {
    requireOwner(ctx);
    if (!this.workflows.getRun(input.runId)) {
      throw notFound('workflow run', input.runId);
    }
    const action = this.actions.create({
      runId: input.runId,
      idempotencyKey: newId(),
      payloadHash: sha256(input.payload),
      recipient: input.recipient,
      target: input.target,
      version: input.version,
      caseId: null,
      draftId: null,
    });
    this.audit.record({
      actor: 'owner',
      action: 'action.prepared',
      decision: 'allow',
      targetType: 'action',
      targetId: action.id,
      reason: input.purpose,
    });
    return action;
  }

  /** Owner-only: record a draft's assumption on a claim so supersession can flag it. */
  addClaimDependency(ctx: AuthorizationContext, actionId: string, claimId: string): void {
    requireOwner(ctx);
    if (!this.actions.getById(actionId)) {
      throw notFound('action', actionId);
    }
    this.actions.addDependency({ actionId, claimId, passageId: null });
  }

  /**
   * Prepares an external-effect action bound to a domain draft and case. Used
   * by the domains module so a composed draft can be held for exact-payload
   * approval with a durable link back to the draft.
   */
  prepareDraftAction(
    ctx: AuthorizationContext,
    input: {
      runId: string;
      caseId: string;
      draftId: string;
      recipient: string;
      target: string;
      payload: string;
      version: string;
      purpose: string;
    },
  ): Action {
    requireOwner(ctx);
    if (!this.workflows.getRun(input.runId)) {
      throw notFound('workflow run', input.runId);
    }
    const action = this.actions.create({
      runId: input.runId,
      idempotencyKey: newId(),
      payloadHash: sha256(input.payload),
      recipient: input.recipient,
      target: input.target,
      version: input.version,
      caseId: input.caseId,
      draftId: input.draftId,
    });
    this.audit.record({
      actor: 'owner',
      action: 'action.prepared',
      decision: 'allow',
      targetType: 'action',
      targetId: action.id,
      reason: input.purpose,
    });
    return action;
  }

  /** Owner-only: revoke an approval (blocks dispatch at the send boundary). */
  revokeApproval(ctx: AuthorizationContext, id: string, reason: string): Approval {
    requireOwner(ctx);
    const approval = this.approvals.getById(id);
    if (!approval) {
      throw notFound('approval', id);
    }
    if (approval.revokedAt !== null) {
      throw validation(`approval already revoked: ${id}`);
    }
    const revoked = this.approvals.revoke(id, reason);
    if (!revoked) {
      throw notFound('approval', id);
    }
    this.audit.record({
      actor: 'owner',
      action: 'approval.revoked',
      decision: 'deny',
      targetType: 'approval',
      targetId: id,
      reason,
    });
    return revoked;
  }

  /**
   * Marks a dispatching action's outcome unknown. From this state the action
   * must be reconciled before any retry — blind replay is forbidden.
   */
  markOutcomeUnknown(actionId: string, evidence: string | null): Action {
    const action = this.actions.getById(actionId);
    if (!action) {
      throw notFound('action', actionId);
    }
    if (action.state !== 'Dispatching') {
      throw validation(
        `outcome can only be marked unknown from Dispatching (currently ${action.state})`,
      );
    }
    const attemptNo = this.nextAttemptNo(actionId);
    this.actions.addAttempt({
      actionId,
      attemptNo,
      requestFingerprint: action.payloadHash,
      result: 'outcome_unknown',
      detail: evidence,
    });
    const updated = this.actions.transition(actionId, ['Dispatching'], 'OutcomeUnknown');
    if (!updated) {
      throw validation('failed to mark outcome unknown');
    }
    this.audit.record({
      actor: 'owner',
      action: 'action.outcome_unknown',
      decision: 'allow',
      targetType: 'action',
      targetId: actionId,
      reason: evidence,
    });
    return updated;
  }

  /**
   * Reconciles an unknown-outcome action against verified external state. Only
   * a confirmed result (or an explicit owner decision) permits a retry.
   */
  reconcile(
    actionId: string,
    outcome: 'confirmed_success' | 'confirmed_failure' | 'needs_owner',
    evidence: string | null,
  ): Action {
    const action = this.actions.getById(actionId);
    if (!action) {
      throw notFound('action', actionId);
    }
    if (action.state !== 'OutcomeUnknown' && action.state !== 'Reconciling') {
      throw validation(
        `only an OutcomeUnknown action can be reconciled (currently ${action.state})`,
      );
    }
    const attemptNo = this.nextAttemptNo(actionId);
    this.actions.addAttempt({
      actionId,
      attemptNo,
      requestFingerprint: action.payloadHash,
      result: outcome,
      detail: evidence,
    });
    if (outcome === 'confirmed_success') {
      const updated = this.actions.transition(
        actionId,
        ['OutcomeUnknown', 'Reconciling'],
        'ConfirmedSuccess',
      );
      if (!updated) {
        throw validation('failed to reconcile action');
      }
      this.audit.record({
        actor: 'owner',
        action: 'action.confirmed_success',
        decision: 'allow',
        targetType: 'action',
        targetId: actionId,
        reason: evidence,
      });
      return updated;
    }
    if (outcome === 'confirmed_failure') {
      const updated = this.actions.transition(
        actionId,
        ['OutcomeUnknown', 'Reconciling'],
        'ConfirmedFailure',
      );
      if (!updated) {
        throw validation('failed to reconcile action');
      }
      this.audit.record({
        actor: 'owner',
        action: 'action.confirmed_failure',
        decision: 'allow',
        targetType: 'action',
        targetId: actionId,
        reason: evidence,
      });
      return updated;
    }
    const updated = this.actions.transition(
      actionId,
      ['OutcomeUnknown', 'Reconciling'],
      'NeedsOwner',
    );
    if (!updated) {
      throw validation('failed to reconcile action');
    }
    this.audit.record({
      actor: 'owner',
      action: 'action.needs_owner',
      decision: 'allow',
      targetType: 'action',
      targetId: actionId,
      reason: evidence,
    });
    return updated;
  }

  private nextAttemptNo(actionId: string): number {
    return this.actions.nextAttemptNo(actionId);
  }

  /** Owner-only: submit an exact payload for approval (creates a snapshot). */
  submitApproval(
    ctx: AuthorizationContext,
    request: {
      actionId: string;
      recipient: string;
      target: string;
      payload: string;
      version: string;
      purpose: string;
      validUntil: string | null;
    },
  ): Approval {
    requireOwner(ctx);
    const action = this.actions.getById(request.actionId);
    if (!action) {
      throw notFound('action', request.actionId);
    }
    if (action.state !== 'Draft') {
      throw validation(`action must be in Draft to request approval (currently ${action.state})`);
    }
    const payloadHash = sha256(request.payload);
    if (payloadHash !== action.payloadHash) {
      throw approvalMismatch('action payload hash does not match the requested approval payload');
    }
    const approval = this.approvals.createWithSnapshot({
      actionId: action.id,
      runId: action.runId,
      caseId: action.caseId,
      payloadHash,
      recipient: request.recipient,
      target: request.target,
      version: request.version,
      fingerprint: fingerprint({
        recipient: request.recipient,
        target: request.target,
        version: request.version,
        payloadHash,
      }),
      validUntil: request.validUntil,
    });
    this.actions.transition(action.id, ['Draft'], 'PendingApproval');
    this.audit.record({
      actor: 'owner',
      action: 'approval.requested',
      decision: 'allow',
      targetType: 'approval',
      targetId: approval.id,
      reason: request.purpose,
    });
    return approval;
  }

  /** Owner-only: approve or reject an approval. Editing requires a new snapshot. */
  decideApproval(
    ctx: AuthorizationContext,
    id: string,
    decision: DecideApprovalInput['decision'],
    reason: string | null,
  ): Approval {
    requireOwner(ctx);
    const approval = this.approvals.getById(id);
    if (!approval) {
      throw notFound('approval', id);
    }
    if (approval.decision !== 'pending') {
      throw validation(`approval already decided: ${approval.decision}`);
    }
    const action = this.actions.getById(approval.actionId ?? '');
    if (decision === 'approved' && action && this.actions.hasInvalidatedDependency(action.id)) {
      throw approvalMismatch('draft assumptions were invalidated; re-draft before approval');
    }
    const decided = this.approvals.decide(id, decision, reason);
    if (!decided) {
      throw notFound('approval', id);
    }
    if (action) {
      if (decision === 'approved') {
        this.actions.transition(action.id, ['PendingApproval'], 'Approved');
        this.actions.setApproval(action.id, id);
      } else {
        this.actions.transition(action.id, ['PendingApproval'], 'Rejected');
      }
    }
    this.audit.record({
      actor: 'owner',
      action: `approval.${decision}`,
      decision: decision === 'approved' ? 'allow' : 'deny',
      targetType: 'approval',
      targetId: id,
      reason,
    });
    return decided;
  }

  listApprovals(ctx: AuthorizationContext): Approval[] {
    requireOwner(ctx);
    return this.approvals.list();
  }

  listActions(ctx: AuthorizationContext): Action[] {
    requireOwner(ctx);
    return this.actions.list();
  }

  listAudit(ctx: AuthorizationContext, limit: number): AuditEntry[] {
    requireOwner(ctx);
    return this.audit.list(limit);
  }

  /**
   * Re-runs every check at the send boundary: active grant for the `act`
   * permission, snapshot hash equality against the current payload, approval
   * validity. Any failure blocks the action.
   */
  verifyDispatch(actionId: string, currentPayload: string): Action {
    const action = this.actions.getById(actionId);
    if (!action) {
      throw notFound('action', actionId);
    }
    if (action.state !== 'Approved' && action.state !== 'Queued') {
      throw validation(`action cannot be dispatched from state ${action.state}`);
    }

    const grantee: Grantee = { kind: 'run', id: action.runId ?? '' };
    const grantDecision = this.evaluate(grantee, 'act', 'account', action.target, 'dispatch');
    if (!grantDecision.allowed) {
      throw staleGrant(grantDecision.reason ?? 'no active grant');
    }

    const approval = action.approvalId ? this.approvals.getById(action.approvalId) : null;
    if (!approval || approval.decision !== 'approved') {
      throw approvalMismatch('action has no approved approval');
    }
    if (approval.revokedAt !== null) {
      throw staleGrant('approval revoked');
    }
    if (this.approvals.isExpired(approval)) {
      throw staleGrant('approval expired');
    }
    const currentHash = sha256(currentPayload);
    if (currentHash !== action.payloadHash || currentHash !== approval.snapshot.payloadHash) {
      throw approvalMismatch('payload changed after approval');
    }
    const currentFingerprint = fingerprint({
      recipient: action.recipient,
      target: action.target,
      version: action.version,
      payloadHash: currentHash,
    });
    if (currentFingerprint !== approval.snapshot.fingerprint) {
      throw approvalMismatch('recipient/target/version changed after approval');
    }
    return action;
  }

  /**
   * Dispatch entry point. Performs the full send-boundary verification and
   * lease-fencing check, then reports the capability as unavailable: there is
   * no external dispatch in Stage 2, so no real effect is ever performed.
   */
  dispatch(actionId: string, currentPayload: string, fencingToken: string | null): Action {
    this.verifyDispatch(actionId, currentPayload);
    const action = this.actions.getById(actionId);
    if (!action) {
      throw notFound('action', actionId);
    }
    if (
      action.runId === null ||
      fencingToken === null ||
      !this.workflows.isCurrentLease(action.runId, fencingToken)
    ) {
      throw leaseConflict('stale lease fencing token');
    }
    throw unsupported('external dispatch is not available in Stage 2');
  }
}
