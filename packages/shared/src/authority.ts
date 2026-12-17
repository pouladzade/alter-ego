import { z } from 'zod';

/** The four independent authorization decisions, evaluated at the moment of use. */
export const permissionSchema = z.enum(['read', 'process', 'disclose', 'act']);
export type Permission = z.infer<typeof permissionSchema>;

/** Who a grant applies to. */
export const granteeKindSchema = z.enum(['run', 'agent', 'case', 'owner']);
export type GranteeKind = z.infer<typeof granteeKindSchema>;

/** The kind of resource a grant or approval scopes. */
export const resourceKindSchema = z.enum([
  'subject',
  'claim',
  'case',
  'document',
  'account',
  'tool',
  'passage',
]);
export type ResourceKind = z.infer<typeof resourceKindSchema>;

export const grantSchema = z.object({
  id: z.string(),
  granteeKind: granteeKindSchema,
  granteeId: z.string(),
  perm: permissionSchema,
  resourceKind: resourceKindSchema,
  resourceId: z.string(),
  purpose: z.string(),
  caseId: z.string().nullable(),
  validFrom: z.string(),
  validUntil: z.string().nullable(),
  revokedAt: z.string().nullable(),
  revokedReason: z.string().nullable(),
  createdAt: z.string(),
});
export type Grant = z.infer<typeof grantSchema>;

export const createGrantInputSchema = z.object({
  granteeKind: granteeKindSchema,
  granteeId: z.string().min(1),
  perm: permissionSchema,
  resourceKind: resourceKindSchema,
  resourceId: z.string().min(1),
  purpose: z.string().min(1),
  caseId: z.string().nullable().optional(),
  validUntil: z.string().nullable().optional(),
});
export type CreateGrantInput = z.infer<typeof createGrantInputSchema>;

export const revokeGrantInputSchema = z.object({
  reason: z.string().min(1),
});
export type RevokeGrantInput = z.infer<typeof revokeGrantInputSchema>;

export const approvalDecisionSchema = z.enum(['pending', 'approved', 'rejected']);
export type ApprovalDecision = z.infer<typeof approvalDecisionSchema>;

export const approvalSnapshotSchema = z.object({
  id: z.string(),
  approvalId: z.string(),
  payloadHash: z.string(),
  recipient: z.string(),
  target: z.string(),
  version: z.string(),
  fingerprint: z.string(),
  createdAt: z.string(),
});
export type ApprovalSnapshot = z.infer<typeof approvalSnapshotSchema>;

export const approvalSchema = z.object({
  id: z.string(),
  caseId: z.string().nullable(),
  actionId: z.string().nullable(),
  runId: z.string().nullable(),
  decision: approvalDecisionSchema,
  validUntil: z.string().nullable(),
  decidedAt: z.string().nullable(),
  decidedReason: z.string().nullable(),
  revokedAt: z.string().nullable(),
  revokedReason: z.string().nullable(),
  createdAt: z.string(),
  snapshot: approvalSnapshotSchema,
});
export type Approval = z.infer<typeof approvalSchema>;

/** The exact external effect an approval authorizes. */
export const approvalRequestSchema = z.object({
  actionId: z.string(),
  recipient: z.string().min(1),
  target: z.string().min(1),
  payload: z.string().min(1),
  version: z.string().min(1),
  purpose: z.string().min(1),
  validUntil: z.string().nullable().optional(),
});
export type ApprovalRequest = z.infer<typeof approvalRequestSchema>;

export const decideApprovalInputSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  reason: z.string().optional(),
});
export type DecideApprovalInput = z.infer<typeof decideApprovalInputSchema>;

export const revokeApprovalInputSchema = z.object({
  reason: z.string().min(1),
});
export type RevokeApprovalInput = z.infer<typeof revokeApprovalInputSchema>;

export const markOutcomeInputSchema = z.object({
  outcome: z.enum(['confirmed_success', 'confirmed_failure', 'outcome_unknown', 'needs_owner']),
  evidence: z.string().optional(),
});
export type MarkOutcomeInput = z.infer<typeof markOutcomeInputSchema>;

export const actionStateSchema = z.enum([
  'Draft',
  'PendingApproval',
  'Approved',
  'Rejected',
  'Queued',
  'Dispatching',
  'ConfirmedSuccess',
  'ConfirmedFailure',
  'OutcomeUnknown',
  'Reconciling',
  'NeedsOwner',
  'Cancelled',
]);
export type ActionState = z.infer<typeof actionStateSchema>;

export const actionSchema = z.object({
  id: z.string(),
  caseId: z.string().nullable(),
  runId: z.string().nullable(),
  approvalId: z.string().nullable(),
  draftId: z.string().nullable(),
  idempotencyKey: z.string(),
  state: actionStateSchema,
  payloadHash: z.string(),
  recipient: z.string(),
  target: z.string(),
  version: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Action = z.infer<typeof actionSchema>;

export const prepareActionInputSchema = z.object({
  runId: z.string().min(1),
  recipient: z.string().min(1),
  target: z.string().min(1),
  payload: z.string().min(1),
  version: z.string().min(1),
  purpose: z.string().min(1),
});
export type PrepareActionInput = z.infer<typeof prepareActionInputSchema>;

export const auditDecisionSchema = z.enum(['allow', 'deny']);
export type AuditDecision = z.infer<typeof auditDecisionSchema>;

export const auditEntrySchema = z.object({
  id: z.string(),
  actor: z.string(),
  action: z.string(),
  decision: auditDecisionSchema,
  targetType: z.string().nullable(),
  targetId: z.string().nullable(),
  reason: z.string().nullable(),
  createdAt: z.string(),
});
export type AuditEntry = z.infer<typeof auditEntrySchema>;

export const authStatusSchema = z.object({
  configured: z.boolean(),
  authenticated: z.boolean(),
});
export type AuthStatus = z.infer<typeof authStatusSchema>;

export const authSessionSchema = z.object({
  configured: z.boolean(),
  authenticated: z.boolean(),
  csrfToken: z.string(),
});
export type AuthSession = z.infer<typeof authSessionSchema>;

/** Asked for by the window on the desktop: signed in there until the owner signs out. */
const stay = z.boolean().optional();

export const setupInputSchema = z.object({
  passphrase: z.string().min(8),
  stay,
});
export type SetupInput = z.infer<typeof setupInputSchema>;

export const signInInputSchema = z.object({
  passphrase: z.string().min(1),
  stay,
});
export type SignInInput = z.infer<typeof signInInputSchema>;

export const csrfTokenSchema = z.object({
  csrfToken: z.string(),
});
export type CsrfToken = z.infer<typeof csrfTokenSchema>;
