import { z } from 'zod';

/* -------------------------------------------------------------------------- */
/* Gmail connector scopes and connection state                                */
/* -------------------------------------------------------------------------- */

/** Minimal separate Gmail scopes; never the full `mail.google.com` scope. */
export const GMAIL_READ_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
export const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';
export const GMAIL_REQUIRED_SCOPES = [GMAIL_READ_SCOPE, GMAIL_SEND_SCOPE] as const;

export const mailConnectionStatusSchema = z.enum([
  'not_configured',
  'disconnected',
  'authorizing',
  'connected',
  'expired',
  'revoked',
  'error',
]);
export type MailConnectionStatus = z.infer<typeof mailConnectionStatusSchema>;

/**
 * A configuration-gated local OAuth desktop connection to Gmail. The refresh
 * token is never stored here: only a reference to the encrypted secret store.
 */
export const mailConnectionSchema = z.object({
  id: z.string(),
  clientId: z.string(),
  clientSecret: z.string().nullable(),
  email: z.string().nullable(),
  status: mailConnectionStatusSchema,
  scopesGranted: z.array(z.string()),
  refreshTokenRef: z.string().nullable(),
  connectedAt: z.string().nullable(),
  revokedAt: z.string().nullable(),
  revokedReason: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type MailConnection = z.infer<typeof mailConnectionSchema>;

/** Owner-facing connection status shown by the UI (never exposes tokens). */
export const mailConnectionStatusViewSchema = z.object({
  configured: z.boolean(),
  connected: z.boolean(),
  status: mailConnectionStatusSchema,
  scopes: z.array(z.string()),
  email: z.string().nullable(),
  authorizationUrl: z.string().nullable(),
  blockedReason: z.string().nullable(),
});
export type MailConnectionStatusView = z.infer<typeof mailConnectionStatusViewSchema>;

export const configureMailInputSchema = z.object({
  clientId: z.string().min(1),
  clientSecret: z.string().optional(),
});
export type ConfigureMailInput = z.infer<typeof configureMailInputSchema>;

export const completeOAuthInputSchema = z.object({
  code: z.string().min(1),
  state: z.string().min(1),
});
export type CompleteOAuthInput = z.infer<typeof completeOAuthInputSchema>;

/* -------------------------------------------------------------------------- */
/* Imported mail (owner-selected threads/messages with provenance + grants)   */
/* -------------------------------------------------------------------------- */

export const mailImportSourceSchema = z.enum(['thread', 'message', 'alert']);
export type MailImportSource = z.infer<typeof mailImportSourceSchema>;

export const mailImportSchema = z.object({
  id: z.string(),
  connectionId: z.string(),
  gmailMessageId: z.string(),
  gmailThreadId: z.string(),
  rfc822MessageId: z.string().nullable(),
  subject: z.string(),
  fromAddress: z.string(),
  toAddress: z.string().nullable(),
  date: z.string().nullable(),
  body: z.string(),
  bodySha256: z.string(),
  source: mailImportSourceSchema,
  provenance: z.string(),
  grantId: z.string(),
  importedAt: z.string(),
});
export type MailImport = z.infer<typeof mailImportSchema>;

export const importMailInputSchema = z.object({
  gmailMessageId: z.string().min(1),
  gmailThreadId: z.string().min(1),
  source: mailImportSourceSchema.optional(),
});
export type ImportMailInput = z.infer<typeof importMailInputSchema>;

/* -------------------------------------------------------------------------- */
/* Mailbox search (owner selects a message to import without copying raw ids) */
/* -------------------------------------------------------------------------- */

/**
 * One search result shown by the UI so the owner can recognize and select a
 * message by subject/sender instead of copying Gmail message/thread ids.
 */
export const mailSearchHitSchema = z.object({
  id: z.string(),
  threadId: z.string(),
  subject: z.string(),
  from: z.string(),
  date: z.string().nullable(),
});
export type MailSearchHit = z.infer<typeof mailSearchHitSchema>;

/* -------------------------------------------------------------------------- */
/* Mail dispatch (Gmail send has no idempotency key; stable Message-ID +      */
/* attempt-before-call + reconciliation by rfc822msgid)                        */
/* -------------------------------------------------------------------------- */

export const mailDispatchStatusSchema = z.enum(['attempting', 'sent', 'failed', 'unknown']);
export type MailDispatchStatus = z.infer<typeof mailDispatchStatusSchema>;

export const mailDispatchSchema = z.object({
  id: z.string(),
  actionId: z.string(),
  connectionId: z.string(),
  rfc822MessageId: z.string(),
  gmailThreadId: z.string().nullable(),
  inReplyTo: z.string().nullable(),
  toAddress: z.string(),
  subject: z.string(),
  sentMessageId: z.string().nullable(),
  status: mailDispatchStatusSchema,
  error: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type MailDispatch = z.infer<typeof mailDispatchSchema>;

/** Dispatch derives the exact payload from the approved action + draft. */
export const dispatchMailInputSchema = z.object({
  actionId: z.string().min(1),
});
export type DispatchMailInput = z.infer<typeof dispatchMailInputSchema>;

/* -------------------------------------------------------------------------- */
/* LinkedIn-assisted job source (no scraping/login/automation)                */
/* -------------------------------------------------------------------------- */

export const jobSourceKindSchema = z.enum(['linkedin_link', 'linkedin_alert']);
export type JobSourceKind = z.infer<typeof jobSourceKindSchema>;

export const jobSourceStatusSchema = z.enum([
  'pending_review',
  'prepared',
  'handed_off',
  'submitted_by_owner',
  'confirmed',
  'abandoned',
]);
export type JobSourceStatus = z.infer<typeof jobSourceStatusSchema>;

/**
 * A job opportunity the owner pasted as a LinkedIn link or that arrived as a
 * LinkedIn job-alert email imported from Gmail. LinkedIn is a source only:
 * preparation produces real owner-provided details (posting text, company,
 * location) and a reviewed application draft; submission is handed off to the
 * owner. Alert sources carry the owner-pasted HTTPS LinkedIn job URL in
 * `jobUrl` (their `ref` is the imported-message id), so the owner always has a
 * clickable link at handoff. Each lifecycle stage has its own timestamp —
 * `preparedAt`, `handedOffAt`, `submittedAt` (owner-reported), and
 * `confirmedAt` are never conflated, and each transition is only valid from
 * the previous stage.
 */
export const jobSourceSchema = z.object({
  id: z.string(),
  kind: jobSourceKindSchema,
  ref: z.string(),
  /** Owner-pasted HTTPS LinkedIn job URL (required for alert sources). */
  jobUrl: z.string().nullable(),
  title: z.string().nullable(),
  role: z.string(),
  company: z.string(),
  location: z.string(),
  postingText: z.string(),
  caseId: z.string().nullable(),
  status: jobSourceStatusSchema,
  preparedAt: z.string().nullable(),
  handedOffAt: z.string().nullable(),
  submittedAt: z.string().nullable(),
  confirmedAt: z.string().nullable(),
  abandonedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type JobSource = z.infer<typeof jobSourceSchema>;

/** Bound on owner-pasted posting text (a generous but fixed cap). */
export const JOB_POSTING_TEXT_MAX = 20_000;

/**
 * Registration requires the actual job posting text plus company and location,
 * so preparation never fabricates material: no generic placeholder is ever
 * presented as prepared application material. Alert-sourced jobs additionally
 * require an owner-pasted HTTPS LinkedIn job URL (`jobUrl`), because the
 * imported-message reference alone gives the owner nothing to click at
 * handoff; for link sources `ref` already is the LinkedIn URL.
 */
export const createJobSourceInputSchema = z.object({
  kind: jobSourceKindSchema,
  ref: z.string().min(1),
  jobUrl: z.string().min(1).optional(),
  title: z.string().nullable().optional(),
  role: z.string().min(1),
  company: z.string().min(1),
  location: z.string().min(1),
  postingText: z.string().min(1).max(JOB_POSTING_TEXT_MAX),
});
export type CreateJobSourceInput = z.infer<typeof createJobSourceInputSchema>;

/**
 * Owner-selected profile facts for provider-assisted draft generation. Access
 * is claim-granular: only the listed claim ids (plus the case itself, which
 * carries the owner-provided posting text) are granted to the provider run;
 * an empty list means no memory facts are shared. The provider is never asked
 * to invent applicant facts.
 */
export const generateJobDraftInputSchema = z.object({
  claimIds: z.array(z.string().min(1)),
});
export type GenerateJobDraftInput = z.infer<typeof generateJobDraftInputSchema>;

/* -------------------------------------------------------------------------- */
/* At-rest secret key lifecycle (owner passphrase)                            */
/* -------------------------------------------------------------------------- */

export const secretKeyPassphraseInputSchema = z.object({
  passphrase: z.string().min(1),
});
export type SecretKeyPassphraseInput = z.infer<typeof secretKeyPassphraseInputSchema>;

export const secretKeyStatusSchema = z.object({
  configured: z.boolean(),
  unlocked: z.boolean(),
});
export type SecretKeyStatus = z.infer<typeof secretKeyStatusSchema>;
