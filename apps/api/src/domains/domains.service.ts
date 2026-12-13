import { Injectable, Inject } from '@nestjs/common';
import type {
  ActivityItem,
  AnswerQuestionInput,
  Approval,
  Case,
  CaseEvent,
  CaseState,
  CheckpointInput,
  CreateCaseInput,
  CreateDraftInput,
  CreateGoalInput,
  Draft,
  Goal,
  Question,
  ReviseDraftInput,
  SetGoalStateInput,
  WorkflowCheckpoint,
  WorkflowRun,
  WorkflowStep,
} from '@alter-ego/shared';
import { emailCasePayloadSchema, jobCasePayloadSchema } from '@alter-ego/shared';
import {
  ActionRepository,
  ApprovalRepository,
  AuditRepository,
  CaseRepository,
  ConversationRepository,
  DraftRepository,
  GoalRepository,
  WorkflowRepository,
} from '@alter-ego/storage';
import type { AuthorizationContext } from '../authorization/authorization-context';
import { requireOwner } from '../authorization/authorization-context';
import { notFound, validation } from '../errors';
import { AuthorityService } from '../authority/authority.service';

/** Pinned schema version for Stage 3 domain payloads. */
const DOMAIN_SCHEMA_VERSION = 1;

/**
 * Canonical exact-payload string for a draft. This is what is hashed, pinned
 * in the approval snapshot, and re-verified at the dispatch boundary. For an
 * email reply the original Gmail thread id (`threadRef`) and the RFC Message-ID
 * being replied to (`messageId`) are included from the case payload, so the
 * thread binding is part of the approved snapshot and any change blocks
 * dispatch.
 */
export function canonicalDraftPayload(draft: Draft, casePayload?: Record<string, unknown>): string {
  const threadRef = typeof casePayload?.threadRef === 'string' ? casePayload.threadRef : undefined;
  const messageId = typeof casePayload?.messageId === 'string' ? casePayload.messageId : undefined;
  return JSON.stringify({
    kind: draft.kind,
    subject: draft.subject,
    body: draft.body,
    recipient: draft.recipient,
    target: draft.target,
    threadRef,
    messageId,
  });
}

function validateCasePayload(domain: 'jobs' | 'email', payload: Record<string, unknown>): void {
  const result =
    domain === 'jobs'
      ? jobCasePayloadSchema.safeParse(payload)
      : emailCasePayloadSchema.safeParse(payload);
  if (!result.success) {
    throw validation(`case payload does not match the ${domain} schema: ${result.error.message}`);
  }
}

/**
 * Owner-facing domain operations: goals and typed cases, manually composed
 * job/email drafts held for exact-payload approval, durable workflow runs with
 * steps and checkpoints, structured questions, and a unified activity timeline.
 */
@Injectable()
export class DomainsService {
  constructor(
    @Inject(GoalRepository) private readonly goals: GoalRepository,
    @Inject(CaseRepository) private readonly cases: CaseRepository,
    @Inject(DraftRepository) private readonly drafts: DraftRepository,
    @Inject(ConversationRepository) private readonly conversations: ConversationRepository,
    @Inject(WorkflowRepository) private readonly workflows: WorkflowRepository,
    @Inject(ActionRepository) private readonly actions: ActionRepository,
    @Inject(ApprovalRepository) private readonly approvals: ApprovalRepository,
    @Inject(AuditRepository) private readonly audit: AuditRepository,
    private readonly authority: AuthorityService,
  ) {}

  /* ------------------------------- Goals --------------------------------- */

  listGoals(ctx: AuthorizationContext): Goal[] {
    requireOwner(ctx);
    return this.goals.list();
  }

  createGoal(ctx: AuthorizationContext, input: CreateGoalInput): Goal {
    requireOwner(ctx);
    return this.goals.create(input);
  }

  /**
   * Pause/resume/complete/abandon a goal. A paused goal keeps its state and
   * stops scheduling; completed/abandoned are terminal.
   */
  setGoalState(ctx: AuthorizationContext, id: string, input: SetGoalStateInput): Goal {
    requireOwner(ctx);
    const goal = this.goals.getById(id);
    if (!goal) {
      throw notFound('goal', id);
    }
    const updated = this.goals.setState(id, input.state);
    if (!updated) {
      throw validation(
        `cannot move goal from ${goal.state} to ${input.state} (${input.reason ?? 'no reason'})`,
      );
    }
    this.audit.record({
      actor: 'owner',
      action: `goal.${input.state}`,
      decision: 'allow',
      targetType: 'goal',
      targetId: id,
      reason: input.reason ?? null,
    });
    return updated;
  }

  /* ------------------------------- Cases --------------------------------- */

  listCases(ctx: AuthorizationContext): Case[] {
    requireOwner(ctx);
    return this.cases.list();
  }

  createCase(ctx: AuthorizationContext, input: CreateCaseInput): Case {
    requireOwner(ctx);
    if (input.goalId) {
      if (!this.goals.getById(input.goalId)) {
        throw notFound('goal', input.goalId);
      }
    }
    validateCasePayload(input.domain, input.payload);
    return this.cases.create({
      goalId: input.goalId ?? null,
      domain: input.domain,
      schemaVersion: DOMAIN_SCHEMA_VERSION,
      payload: input.payload,
    });
  }

  /** Applies an explicit case transition; invalid transitions are rejected. */
  transitionCase(ctx: AuthorizationContext, id: string, to: CaseState): Case {
    requireOwner(ctx);
    const existing = this.cases.getById(id);
    if (!existing) {
      throw notFound('case', id);
    }
    const updated = this.cases.transition(id, to);
    if (!updated) {
      throw validation(`cannot move case from ${existing.state} to ${to}`);
    }
    this.audit.record({
      actor: 'owner',
      action: `case.${to}`,
      decision: 'allow',
      targetType: 'case',
      targetId: id,
      reason: null,
    });
    return updated;
  }

  caseEvents(ctx: AuthorizationContext, id: string): CaseEvent[] {
    requireOwner(ctx);
    if (!this.cases.getById(id)) {
      throw notFound('case', id);
    }
    return this.cases.events(id);
  }

  /* ------------------------------- Drafts -------------------------------- */

  listDrafts(ctx: AuthorizationContext, caseId?: string): Draft[] {
    requireOwner(ctx);
    if (caseId) {
      return this.drafts.listByCase(caseId);
    }
    return this.drafts.list();
  }

  createDraft(ctx: AuthorizationContext, caseId: string, input: CreateDraftInput): Draft {
    requireOwner(ctx);
    const caseRecord = this.cases.getById(caseId);
    if (!caseRecord) {
      throw notFound('case', caseId);
    }
    if (caseRecord.domain === 'jobs' && input.kind !== 'job_application') {
      throw validation(`draft kind ${input.kind} is not valid for a jobs case`);
    }
    if (caseRecord.domain === 'email' && input.kind !== 'email_reply') {
      throw validation(`draft kind ${input.kind} is not valid for an email case`);
    }
    const draft = this.drafts.create({
      caseId,
      domain: caseRecord.domain,
      schemaVersion: caseRecord.schemaVersion,
      kind: input.kind,
      subject: input.subject,
      body: input.body,
      recipient: input.recipient,
      target: input.target,
      revision: this.drafts.nextRevision(caseId),
      assumptions: input.assumptions ?? [],
    });
    this.cases.transition(caseId, 'drafting');
    this.cases.appendEvent(caseId, 'DraftCreated', { draftId: draft.id, revision: draft.revision });
    return draft;
  }

  /**
   * Creates a new draft revision. The previous revision is superseded and any
   * prior approval is revoked — a revised draft requires a fresh decision.
   */
  reviseDraft(ctx: AuthorizationContext, draftId: string, input: ReviseDraftInput): Draft {
    requireOwner(ctx);
    const existing = this.drafts.getById(draftId);
    if (!existing) {
      throw notFound('draft', draftId);
    }
    if (existing.approvalId) {
      const approval = this.approvals.getById(existing.approvalId);
      if (approval && approval.revokedAt === null && approval.decision === 'approved') {
        this.authority.revokeApproval(ctx, approval.id, 'draft revised');
        this.cases.appendEvent(existing.caseId, 'ApprovalRevoked', { approvalId: approval.id });
      }
    }
    this.drafts.setStatus(draftId, 'superseded');
    const draft = this.drafts.create({
      caseId: existing.caseId,
      domain: existing.domain,
      schemaVersion: existing.schemaVersion,
      kind: existing.kind,
      subject: input.subject,
      body: input.body,
      recipient: input.recipient,
      target: input.target,
      revision: this.drafts.nextRevision(existing.caseId),
      assumptions: input.assumptions ?? [],
    });
    this.cases.transition(existing.caseId, 'drafting');
    this.cases.appendEvent(existing.caseId, 'DraftRevised', {
      draftId: draft.id,
      revision: draft.revision,
      superseded: draftId,
    });
    return draft;
  }

  /** Submits a draft for exact-payload approval, creating an action + snapshot. */
  submitDraftForApproval(ctx: AuthorizationContext, draftId: string): Draft {
    requireOwner(ctx);
    const draft = this.drafts.getById(draftId);
    if (!draft) {
      throw notFound('draft', draftId);
    }
    if (draft.status !== 'editing') {
      throw validation(`draft must be editing to submit for approval (currently ${draft.status})`);
    }
    if (draft.stale) {
      throw validation('draft has stale assumptions; re-draft before approval');
    }
    const run = this.workflows.startWorkflow({
      caseId: draft.caseId,
      definitionKey: 'draft_approval',
      definitionVersion: 1,
      inputSnapshotHash: null,
    });
    const caseRecord = this.cases.getById(draft.caseId);
    const payload = canonicalDraftPayload(draft, caseRecord?.payload);
    const action = this.authority.prepareDraftAction(ctx, {
      runId: run.id,
      caseId: draft.caseId,
      draftId: draft.id,
      recipient: draft.recipient,
      target: draft.target,
      payload,
      version: String(draft.revision),
      purpose: `${draft.kind} approval`,
    });
    const approval = this.authority.submitApproval(ctx, {
      actionId: action.id,
      recipient: draft.recipient,
      target: draft.target,
      payload,
      version: String(draft.revision),
      purpose: `${draft.kind} approval`,
      validUntil: null,
    });
    this.drafts.linkApproval(draft.id, action.id, approval.id);
    this.drafts.setStatus(draft.id, 'awaiting_approval');
    this.cases.transition(draft.caseId, 'awaiting_approval');
    this.cases.appendEvent(draft.caseId, 'DraftSubmitted', {
      draftId: draft.id,
      approvalId: approval.id,
    });
    return this.drafts.getById(draft.id) as Draft;
  }

  /**
   * Decides a draft-backed approval and mirrors the decision onto the draft
   * and its case (approved → case approved; rejected → case back to drafting).
   */
  decideApproval(
    ctx: AuthorizationContext,
    approvalId: string,
    decision: 'approved' | 'rejected',
    reason: string | null,
  ): Approval {
    requireOwner(ctx);
    const approval = this.authority.decideApproval(ctx, approvalId, decision, reason);
    const draft = this.drafts.findByApprovalId(approvalId);
    if (draft) {
      this.drafts.setStatus(draft.id, decision === 'approved' ? 'approved' : 'rejected');
      this.cases.transition(draft.caseId, decision === 'approved' ? 'approved' : 'drafting');
      this.cases.appendEvent(
        draft.caseId,
        decision === 'approved' ? 'ApprovalGranted' : 'ApprovalRejected',
        {
          approvalId,
        },
      );
    }
    return approval;
  }

  /** Revokes a draft-backed approval and marks the draft revoked. */
  revokeApproval(ctx: AuthorizationContext, approvalId: string, reason: string): Approval {
    requireOwner(ctx);
    const approval = this.authority.revokeApproval(ctx, approvalId, reason);
    const draft = this.drafts.findByApprovalId(approvalId);
    if (draft) {
      this.drafts.setStatus(draft.id, 'revoked');
      this.cases.appendEvent(draft.caseId, 'ApprovalRevoked', { approvalId });
    }
    return approval;
  }

  /* ------------------------------ Workflows ------------------------------ */

  listRuns(ctx: AuthorizationContext): WorkflowRun[] {
    requireOwner(ctx);
    return this.workflows.listRuns();
  }

  startRun(
    ctx: AuthorizationContext,
    input: {
      caseId: string | null;
      definitionKey: string;
      definitionVersion: number;
      inputSnapshotHash: string | null;
    },
  ): WorkflowRun {
    requireOwner(ctx);
    if (input.caseId && !this.cases.getById(input.caseId)) {
      throw notFound('case', input.caseId);
    }
    return this.workflows.startWorkflow(input);
  }

  addStep(ctx: AuthorizationContext, runId: string, kind: string): WorkflowStep {
    requireOwner(ctx);
    if (!this.workflows.getRun(runId)) {
      throw notFound('workflow run', runId);
    }
    return this.workflows.addStep(runId, kind);
  }

  completeStep(ctx: AuthorizationContext, stepId: string, result: string | null): WorkflowStep {
    requireOwner(ctx);
    const step = this.workflows.completeStep(stepId, result);
    if (!step) {
      throw notFound('workflow step', stepId);
    }
    return step;
  }

  checkpoint(ctx: AuthorizationContext, runId: string, input: CheckpointInput): WorkflowCheckpoint {
    requireOwner(ctx);
    if (!this.workflows.getRun(runId)) {
      throw notFound('workflow run', runId);
    }
    return this.workflows.checkpoint(runId, {
      stepId: input.stepId ?? null,
      kind: input.kind,
      payload: input.payload,
    });
  }

  /**
   * Resumes a run from its latest checkpoint. This returns the restore point
   * rather than blindly re-running steps: completed steps remain completed
   * (idempotent by seq), and the caller continues from the checkpoint payload.
   */
  resume(
    ctx: AuthorizationContext,
    runId: string,
  ): {
    run: WorkflowRun;
    checkpoint: WorkflowCheckpoint | null;
  } {
    requireOwner(ctx);
    const run = this.workflows.getRun(runId);
    if (!run) {
      throw notFound('workflow run', runId);
    }
    const checkpoint = this.workflows.latestCheckpoint(runId);
    if (run.state === 'waiting' || run.state === 'paused') {
      this.workflows.setState(runId, 'running');
    }
    return { run: this.workflows.getRun(runId) as WorkflowRun, checkpoint };
  }

  /* ------------------------------ Questions ------------------------------ */

  listQuestions(ctx: AuthorizationContext, caseId?: string): Question[] {
    requireOwner(ctx);
    return this.conversations.listQuestions(caseId);
  }

  askQuestion(
    ctx: AuthorizationContext,
    caseId: string,
    prompt: string,
    runId: string | null,
  ): Question {
    requireOwner(ctx);
    if (!this.cases.getById(caseId)) {
      throw notFound('case', caseId);
    }
    const question = this.conversations.createQuestion({ caseId, runId, prompt });
    this.cases.appendEvent(caseId, 'QuestionAsked', { questionId: question.id });
    return question;
  }

  answerQuestion(ctx: AuthorizationContext, id: string, input: AnswerQuestionInput): Question {
    requireOwner(ctx);
    const question = this.conversations.answerQuestion(id, input.answer);
    if (!question) {
      throw notFound('question', id);
    }
    this.cases.appendEvent(question.caseId, 'QuestionAnswered', { questionId: id });
    return question;
  }

  /* ------------------------------ Activity ------------------------------- */

  /** Unified timeline of actual audit decisions and case events (newest first). */
  activity(ctx: AuthorizationContext, limit: number): ActivityItem[] {
    requireOwner(ctx);
    const auditItems: ActivityItem[] = this.audit.list(limit).map((entry) => ({
      id: entry.id,
      kind: 'audit',
      occurredAt: entry.createdAt,
      actor: entry.actor,
      action: entry.action,
      decision: entry.decision,
      targetType: entry.targetType,
      targetId: entry.targetId,
      reason: entry.reason,
    }));
    const eventItems: ActivityItem[] = this.cases.listAllEvents(limit).map((event) => ({
      id: event.id,
      kind: 'event',
      occurredAt: event.occurredAt,
      actor: 'case',
      action: event.type,
      decision: null,
      targetType: 'case',
      targetId: event.caseId,
      reason: null,
    }));
    return [...auditItems, ...eventItems]
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || b.id.localeCompare(a.id))
      .slice(0, limit);
  }
}
