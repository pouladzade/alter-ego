import { z } from 'zod';

/** How a claim value must be interpreted. `value` is validated against this on write. */
export const valueTypeSchema = z.enum([
  'text',
  'integer',
  'decimal',
  'date',
  'boolean',
  'money',
  'reference',
]);
export type ValueType = z.infer<typeof valueTypeSchema>;

/** Review state of a claim. */
export const reviewStateSchema = z.enum([
  'proposed',
  'accepted',
  'disputed',
  'superseded',
  'withdrawn',
]);
export type ReviewState = z.infer<typeof reviewStateSchema>;

/** Where a claim came from. */
export const sourceKindSchema = z.enum(['owner_stated', 'extracted', 'inferred', 'system']);
export type SourceKind = z.infer<typeof sourceKindSchema>;

/** Entity kind from the canonical data model. */
export const entityKindSchema = z.enum([
  'person',
  'organisation',
  'place',
  'event',
  'document',
  'goal',
  'case',
]);
export type EntityKind = z.infer<typeof entityKindSchema>;

/** A role an evidence item plays with respect to a claim. */
export const evidenceRoleSchema = z.enum(['supports', 'contradicts']);
export type EvidenceRole = z.infer<typeof evidenceRoleSchema>;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const MONEY_RE = /^-?\d+:[A-Z]{3}$/;

export function isDateOnly(value: string): boolean {
  return DATE_RE.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

export function isUtcInstant(value: string): boolean {
  return UTC_RE.test(value) && !Number.isNaN(Date.parse(value));
}

/**
 * Validates a claim value against its declared type. Returns `null` when valid,
 * otherwise a human-readable reason. `money` is encoded as `"minorUnits:ISO4217"`
 * (e.g. `"150000:EUR"`) so currency is never lost and no floating point is used.
 */
export function validateClaimValue(valueType: ValueType, value: string): string | null {
  switch (valueType) {
    case 'text':
      return null;
    case 'integer':
      return /^-?\d+$/.test(value) ? null : 'must be a base-10 integer';
    case 'decimal':
      return /^-?\d+(\.\d+)?$/.test(value) ? null : 'must be a decimal number string';
    case 'date':
      return isDateOnly(value) ? null : 'must be a YYYY-MM-DD calendar date';
    case 'boolean':
      return value === 'true' || value === 'false' ? null : 'must be "true" or "false"';
    case 'money':
      return MONEY_RE.test(value) ? null : 'must be "minorUnits:ISO4217" (e.g. "150000:EUR")';
    case 'reference':
      return value.length > 0 ? null : 'reference value must not be empty';
  }
}

export const createClaimInputSchema = z
  .object({
    subjectEntityId: z.string().min(1),
    field: z.string().min(1),
    valueType: valueTypeSchema,
    value: z.string(),
    sourceKind: sourceKindSchema,
    sourceRef: z.string().nullable().optional(),
    sourceSpan: z.string().nullable().optional(),
    validFrom: z.string().nullable().optional(),
    validTo: z.string().nullable().optional(),
    sensitivity: z.string().optional(),
    processingScope: z.string().optional(),
  })
  .refine((input) => validateClaimValue(input.valueType, input.value) === null, {
    message: 'value does not match valueType',
    path: ['value'],
  })
  .refine(
    (input) => input.validFrom == null || input.validTo == null || input.validFrom <= input.validTo,
    { message: 'validFrom must not be after validTo', path: ['validTo'] },
  );
export type CreateClaimInput = z.infer<typeof createClaimInputSchema>;

export const decideClaimInputSchema = z.object({
  decision: z.enum(['accepted', 'disputed', 'withdrawn']),
});
export type DecideClaimInput = z.infer<typeof decideClaimInputSchema>;

export const supersedeClaimInputSchema = z
  .object({
    value: z.string(),
    valueType: valueTypeSchema,
    sourceKind: sourceKindSchema,
    sourceRef: z.string().nullable().optional(),
    sourceSpan: z.string().nullable().optional(),
    validFrom: z.string().nullable().optional(),
    validTo: z.string().nullable().optional(),
  })
  .refine((input) => validateClaimValue(input.valueType, input.value) === null, {
    message: 'value does not match valueType',
    path: ['value'],
  })
  .refine(
    (input) => input.validFrom == null || input.validTo == null || input.validFrom <= input.validTo,
    { message: 'validFrom must not be after validTo', path: ['validTo'] },
  );
export type SupersedeClaimInput = z.infer<typeof supersedeClaimInputSchema>;

export const claimSchema = z.object({
  id: z.string(),
  subjectEntityId: z.string(),
  field: z.string(),
  valueType: valueTypeSchema,
  value: z.string(),
  sourceKind: sourceKindSchema,
  sourceRef: z.string().nullable(),
  sourceSpan: z.string().nullable(),
  reviewState: reviewStateSchema,
  validFrom: z.string().nullable(),
  validTo: z.string().nullable(),
  supersedesClaimId: z.string().nullable(),
  supersededAt: z.string().nullable(),
  sensitivity: z.string(),
  processingScope: z.string(),
  recordedAt: z.string(),
  createdAt: z.string(),
});
export type Claim = z.infer<typeof claimSchema>;

export const entitySchema = z.object({
  id: z.string(),
  kind: entityKindSchema,
  isOwner: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable(),
});
export type Entity = z.infer<typeof entitySchema>;

export const evidenceItemSchema = z.object({
  id: z.string(),
  kind: z.string(),
  contentHash: z.string(),
  passageId: z.string().nullable(),
  recordedAt: z.string(),
});
export type EvidenceItem = z.infer<typeof evidenceItemSchema>;

export const claimEvidenceSchema = z.object({
  evidenceItemId: z.string(),
  role: evidenceRoleSchema,
  passage: z
    .object({
      passageId: z.string(),
      text: z.string(),
      relativePath: z.string().nullable(),
      pageNo: z.number().nullable(),
      versionNo: z.number().nullable(),
      documentId: z.string().nullable(),
    })
    .nullable(),
});
export type ClaimEvidence = z.infer<typeof claimEvidenceSchema>;
