import { z } from 'zod';
import { JOB_POSTING_TEXT_MAX } from './mail';

/* -------------------------------------------------------------------------- */
/* Goals                                                                      */
/* -------------------------------------------------------------------------- */

export const goalStateSchema = z.enum(['active', 'paused', 'completed', 'abandoned']);
export type GoalState = z.infer<typeof goalStateSchema>;

export const goalKindSchema = z.enum(['job_search', 'email']);
export type GoalKind = z.infer<typeof goalKindSchema>;

export const goalSchema = z.object({
  id: z.string(),
  kind: goalKindSchema,
  state: goalStateSchema,
  title: z.string(),
  criteria: z.record(z.string(), z.unknown()),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Goal = z.infer<typeof goalSchema>;

export const createGoalInputSchema = z.object({
  kind: goalKindSchema,
  title: z.string().min(1),
  criteria: z.record(z.string(), z.unknown()).optional(),
});
export type CreateGoalInput = z.infer<typeof createGoalInputSchema>;

export const setGoalStateInputSchema = z.object({
  state: z.enum(['paused', 'completed', 'abandoned', 'active']),
  reason: z.string().optional(),
});
export type SetGoalStateInput = z.infer<typeof setGoalStateInputSchema>;

/* -------------------------------------------------------------------------- */
/* Cases                                                                      */
/* -------------------------------------------------------------------------- */

export const domainKindSchema = z.enum(['jobs', 'email']);
export type DomainKind = z.infer<typeof domainKindSchema>;

/**
 * Shared case lifecycle. Domain-specific facts live in the typed `payload`
 * (validated against the pinned `schemaVersion`); the state machine is common.
 */
export const caseStateSchema = z.enum([
  'opened',
  'drafting',
  'awaiting_approval',
  'approved',
  'closed',
  'cancelled',
]);
export type CaseState = z.infer<typeof caseStateSchema>;

export const jobCasePayloadSchema = z.object({
  role: z.string().min(1),
  location: z.string(),
  company: z.string().optional(),
  exclusions: z.array(z.string()).optional(),
  /**
   * Owner-provided job posting text; the only posting content authorized to a
   * draft run. Bounded so a pasted posting cannot blow up the case payload.
   */
  postingText: z.string().max(JOB_POSTING_TEXT_MAX).optional(),
  /** The LinkedIn source link this case was opened from (pinned in approved drafts). */
  sourceRef: z.string().optional(),
});
export type JobCasePayload = z.infer<typeof jobCasePayloadSchema>;

export const emailCasePayloadSchema = z.object({
  subject: z.string(),
  threadRef: z.string().optional(),
  messageId: z.string().optional(),
  context: z.string().optional(),
});
export type EmailCasePayload = z.infer<typeof emailCasePayloadSchema>;

export const caseSchema = z.object({
  id: z.string(),
  goalId: z.string().nullable(),
  domain: domainKindSchema,
  schemaVersion: z.number(),
  state: caseStateSchema,
  payload: z.record(z.string(), z.unknown()),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Case = z.infer<typeof caseSchema>;

export const createCaseInputSchema = z.object({
  goalId: z.string().nullable().optional(),
  domain: domainKindSchema,
  payload: z.record(z.string(), z.unknown()),
});
export type CreateCaseInput = z.infer<typeof createCaseInputSchema>;

export const caseEventTypeSchema = z.enum([
  'CaseOpened',
  'CaseTransitioned',
  'DraftCreated',
  'DraftRevised',
  'DraftSubmitted',
  'DraftStale',
  'ApprovalGranted',
  'ApprovalRejected',
  'ApprovalExpired',
  'ApprovalRevoked',
  'QuestionAsked',
  'QuestionAnswered',
  'CaseClosed',
  'CaseCancelled',
]);
export type CaseEventType = z.infer<typeof caseEventTypeSchema>;

export const caseEventSchema = z.object({
  id: z.string(),
  caseId: z.string(),
  type: caseEventTypeSchema,
  payload: z.record(z.string(), z.unknown()),
  occurredAt: z.string(),
});
export type CaseEvent = z.infer<typeof caseEventSchema>;

/* -------------------------------------------------------------------------- */
/* Drafts                                                                     */
/* -------------------------------------------------------------------------- */

export const draftKindSchema = z.enum(['job_application', 'email_reply']);
export type DraftKind = z.infer<typeof draftKindSchema>;

export const draftStatusSchema = z.enum([
  'editing',
  'awaiting_approval',
  'approved',
  'rejected',
  'expired',
  'revoked',
  'superseded',
]);
export type DraftStatus = z.infer<typeof draftStatusSchema>;

export const draftSchema = z.object({
  id: z.string(),
  caseId: z.string(),
  domain: domainKindSchema,
  schemaVersion: z.number(),
  kind: draftKindSchema,
  subject: z.string(),
  body: z.string(),
  recipient: z.string(),
  target: z.string(),
  revision: z.number(),
  status: draftStatusSchema,
  stale: z.boolean(),
  actionId: z.string().nullable(),
  approvalId: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Draft = z.infer<typeof draftSchema>;

export const createDraftInputSchema = z.object({
  kind: draftKindSchema,
  subject: z.string().min(1),
  body: z.string().min(1),
  recipient: z.string().min(1),
  target: z.string().min(1),
  assumptions: z.array(z.string()).optional(),
});
export type CreateDraftInput = z.infer<typeof createDraftInputSchema>;

export const reviseDraftInputSchema = z.object({
  subject: z.string().min(1),
  body: z.string().min(1),
  recipient: z.string().min(1),
  target: z.string().min(1),
  assumptions: z.array(z.string()).optional(),
});
export type ReviseDraftInput = z.infer<typeof reviseDraftInputSchema>;

/* -------------------------------------------------------------------------- */
/* Conversations, messages, questions                                         */
/* -------------------------------------------------------------------------- */

export const authorSchema = z.enum(['owner', 'coordinator', 'system']);
export type Author = z.infer<typeof authorSchema>;

export const conversationSchema = z.object({
  id: z.string(),
  caseId: z.string().nullable(),
  title: z.string(),
  createdAt: z.string(),
});
export type Conversation = z.infer<typeof conversationSchema>;

export const messageSchema = z.object({
  id: z.string(),
  conversationId: z.string(),
  author: authorSchema,
  body: z.string(),
  runId: z.string().nullable(),
  createdAt: z.string(),
});
export type Message = z.infer<typeof messageSchema>;

export const sendMessageInputSchema = z.object({
  conversationId: z.string(),
  body: z.string().min(1),
});
export type SendMessageInput = z.infer<typeof sendMessageInputSchema>;

export const createConversationInputSchema = z.object({
  caseId: z.string().nullable().optional(),
  title: z.string().optional(),
});
export type CreateConversationInput = z.infer<typeof createConversationInputSchema>;

export const questionStateSchema = z.enum(['open', 'answered', 'expired', 'withdrawn']);
export type QuestionState = z.infer<typeof questionStateSchema>;

export const questionSchema = z.object({
  id: z.string(),
  caseId: z.string(),
  runId: z.string().nullable(),
  state: questionStateSchema,
  prompt: z.string(),
  answer: z.string().nullable(),
  createdAt: z.string(),
  answeredAt: z.string().nullable(),
});
export type Question = z.infer<typeof questionSchema>;

export const answerQuestionInputSchema = z.object({
  answer: z.string().min(1),
});
export type AnswerQuestionInput = z.infer<typeof answerQuestionInputSchema>;

/* -------------------------------------------------------------------------- */
/* Workflows                                                                  */
/* -------------------------------------------------------------------------- */

export const workflowRunStateSchema = z.enum([
  'running',
  'waiting',
  'paused',
  'completed',
  'failed',
  'cancelled',
]);
export type WorkflowRunState = z.infer<typeof workflowRunStateSchema>;

export const workflowRunSchema = z.object({
  id: z.string(),
  caseId: z.string().nullable(),
  definitionKey: z.string().nullable(),
  definitionVersion: z.number().nullable(),
  state: workflowRunStateSchema,
  inputSnapshotHash: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type WorkflowRun = z.infer<typeof workflowRunSchema>;

export const workflowStepStateSchema = z.enum([
  'pending',
  'running',
  'completed',
  'failed',
  'skipped',
]);
export type WorkflowStepState = z.infer<typeof workflowStepStateSchema>;

export const workflowStepSchema = z.object({
  id: z.string(),
  runId: z.string(),
  seq: z.number(),
  kind: z.string(),
  state: workflowStepStateSchema,
  result: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type WorkflowStep = z.infer<typeof workflowStepSchema>;

export const checkpointKindSchema = z.enum(['input', 'plan', 'question', 'progress']);
export type CheckpointKind = z.infer<typeof checkpointKindSchema>;

export const workflowCheckpointSchema = z.object({
  id: z.string(),
  runId: z.string(),
  stepId: z.string().nullable(),
  kind: checkpointKindSchema,
  payload: z.record(z.string(), z.unknown()),
  createdAt: z.string(),
});
export type WorkflowCheckpoint = z.infer<typeof workflowCheckpointSchema>;

export const startRunInputSchema = z.object({
  caseId: z.string().nullable().optional(),
  definitionKey: z.string().min(1),
  definitionVersion: z.number().int().positive(),
  inputSnapshotHash: z.string().nullable().optional(),
});
export type StartRunInput = z.infer<typeof startRunInputSchema>;

export const addStepInputSchema = z.object({
  kind: z.string().min(1),
  state: workflowStepStateSchema.optional(),
});
export type AddStepInput = z.infer<typeof addStepInputSchema>;

export const checkpointInputSchema = z.object({
  stepId: z.string().nullable().optional(),
  kind: checkpointKindSchema,
  payload: z.record(z.string(), z.unknown()),
});
export type CheckpointInput = z.infer<typeof checkpointInputSchema>;

/* -------------------------------------------------------------------------- */
/* Activity timeline                                                          */
/* -------------------------------------------------------------------------- */

/**
 * A unified, append-only activity item. The activity view renders actual
 * events and audit decisions, never fabricated metrics.
 */
export const activityItemSchema = z.object({
  id: z.string(),
  kind: z.enum(['audit', 'event']),
  occurredAt: z.string(),
  actor: z.string(),
  action: z.string(),
  decision: z.enum(['allow', 'deny']).nullable(),
  targetType: z.string().nullable(),
  targetId: z.string().nullable(),
  reason: z.string().nullable(),
});
export type ActivityItem = z.infer<typeof activityItemSchema>;
