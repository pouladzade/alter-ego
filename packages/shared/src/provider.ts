import { z } from 'zod';
import { valueTypeSchema, sourceKindSchema } from './claims';

/* -------------------------------------------------------------------------- */
/* Provider availability, runs, usage                                         */
/* -------------------------------------------------------------------------- */

/**
 * How the owner's existing subscription is authenticated for the adapter.
 * `chatgpt` is the only supported route in Stage 4; `none` means the adapter
 * could not prove an authenticated ChatGPT account and must stay unavailable.
 */
export const providerAuthModeSchema = z.enum(['chatgpt', 'none']);
export type ProviderAuthMode = z.infer<typeof providerAuthModeSchema>;

/**
 * Availability is the honest, three-way result of the isolation probe:
 * `available` (probe reproduced the required OS sandbox), `unavailable`
 * (no supported adapter runtime or it could not be reached), or `blocked`
 * (a runtime exists but the required isolation/profile did not reproduce, so
 * the adapter fails closed and never processes personal data).
 */
export const providerAvailabilitySchema = z.enum(['available', 'unavailable', 'blocked']);
export type ProviderAvailability = z.infer<typeof providerAvailabilitySchema>;

export const providerRunStateSchema = z.enum([
  'queued',
  'running',
  'completed',
  'failed',
  'cancelled',
]);
export type ProviderRunState = z.infer<typeof providerRunStateSchema>;

export const providerRunKindSchema = z.enum(['chat', 'draft']);
export type ProviderRunKind = z.infer<typeof providerRunKindSchema>;

/** A persisted provider run: one bounded app-server turn for chat or a draft. */
export const providerRunSchema = z.object({
  id: z.string(),
  kind: providerRunKindSchema,
  state: providerRunStateSchema,
  caseId: z.string().nullable(),
  conversationId: z.string().nullable(),
  prompt: z.string(),
  result: z.string().nullable(),
  blockedReason: z.string().nullable(),
  error: z.string().nullable(),
  usageId: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ProviderRun = z.infer<typeof providerRunSchema>;

/** Audited usage for one provider run, reported from the app-server turn. */
export const providerUsageSchema = z.object({
  id: z.string(),
  runId: z.string(),
  model: z.string(),
  inputTokens: z.number(),
  outputTokens: z.number(),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
});
export type ProviderUsage = z.infer<typeof providerUsageSchema>;

/** The honest status surfaced in the UI (provider availability, auth, reason). */
export const providerStatusSchema = z.object({
  availability: providerAvailabilitySchema,
  authMode: providerAuthModeSchema,
  accountType: z.string().nullable(),
  checkedAt: z.string(),
  reason: z.string().nullable(),
  effectiveSandboxMode: z.string().nullable(),
});
export type ProviderStatus = z.infer<typeof providerStatusSchema>;

/* -------------------------------------------------------------------------- */
/* Candidate memory claims (provider output never grants authority)           */
/* -------------------------------------------------------------------------- */

export const candidateClaimStateSchema = z.enum(['pending', 'accepted', 'rejected']);
export type CandidateClaimState = z.infer<typeof candidateClaimStateSchema>;

/**
 * A claim the provider *proposed* from task-authorized context. It has no
 * authority until the owner accepts it; acceptance materializes a real claim
 * through the existing claim repository (sourceKind `inferred`).
 */
export const candidateClaimSchema = z.object({
  id: z.string(),
  runId: z.string(),
  subjectEntityId: z.string(),
  field: z.string(),
  valueType: valueTypeSchema,
  value: z.string(),
  sourceKind: sourceKindSchema,
  sourceRef: z.string().nullable(),
  proposal: z.string(),
  state: candidateClaimStateSchema,
  createdAt: z.string(),
  decidedAt: z.string().nullable(),
});
export type CandidateClaim = z.infer<typeof candidateClaimSchema>;

export const decideCandidateClaimInputSchema = z.object({
  decision: z.enum(['accepted', 'rejected']),
});
export type DecideCandidateClaimInput = z.infer<typeof decideCandidateClaimInputSchema>;

export const runDraftInputSchema = z.object({
  caseId: z.string().min(1),
});
export type RunDraftInput = z.infer<typeof runDraftInputSchema>;

/**
 * Owner request to grant the stable case-scoped principal read + process on a
 * case (case processing) and, optionally, on selected claim IDs (selected
 * memory, claim-granular). Without these grants a provider run is blocked and
 * zero case data reaches the provider. Claim access is granted per specific
 * claim ID, never per subject, so granting one claim never unlocks sibling
 * claims that share the same subject entity (e.g. all owner claims).
 */
export const grantCaseAccessInputSchema = z.object({
  caseId: z.string().min(1),
  claimIds: z.array(z.string().min(1)).optional(),
});
export type GrantCaseAccessInput = z.infer<typeof grantCaseAccessInputSchema>;
