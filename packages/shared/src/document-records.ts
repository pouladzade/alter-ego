import { z } from 'zod';

/* -------------------------------------------------------------------------- */
/* Document records, types and sets                                           */
/* Specification: tasks/23-document-records-and-sets.md, docs/26.             */
/* -------------------------------------------------------------------------- */

/** A calendar date, always `YYYY-MM-DD`. */
export const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** One typed field of a document type; its value may never reach the model. */
export const documentFieldSchema = z.object({
  name: z.string().min(1),
  label: z.string().min(1),
  kind: z.enum(['text', 'date', 'number']),
  class: z.enum(['normal', 'never_model']),
});
export type DocumentField = z.infer<typeof documentFieldSchema>;

export const documentGroupSchema = z.enum([
  'work',
  'tax',
  'finance',
  'housing',
  'identity',
  'personal',
]);
export type DocumentGroup = z.infer<typeof documentGroupSchema>;

export const documentPeriodSchema = z.enum(['none', 'year', 'month']);
export type DocumentPeriod = z.infer<typeof documentPeriodSchema>;

/** A class of documents, shipped as a JSON file and loaded at start. */
export const documentTypeSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  group: documentGroupSchema,
  period: documentPeriodSchema,
  expires: z.boolean(),
  fields: z.array(documentFieldSchema),
});
export type DocumentType = z.infer<typeof documentTypeSchema>;

export const documentSetSlotSchema = z.object({
  label: z.string().min(1),
  types: z.array(z.string().min(1)).min(1),
  min: z.number().int().min(0),
  validNow: z.boolean().optional(),
});
export type DocumentSetSlot = z.infer<typeof documentSetSlotSchema>;

/** A checklist of documents, shipped as a JSON file and loaded at start. */
export const documentSetSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  for: z.enum(['none', 'year', 'month']),
  slots: z.array(documentSetSlotSchema).min(1),
});
export type DocumentSet = z.infer<typeof documentSetSchema>;

/** GET /api/documents/types: the types and sets, for the forms. */
export const documentTypesResponseSchema = z.object({
  types: z.array(documentTypeSchema),
  sets: z.array(documentSetSchema),
});
export type DocumentTypesResponse = z.infer<typeof documentTypesResponseSchema>;

export const documentReviewSchema = z.enum(['proposed', 'confirmed']);
export type DocumentReview = z.infer<typeof documentReviewSchema>;

/** One record of one document, as stored and returned by the API. */
export const documentRecordSchema = z.object({
  id: z.string(),
  documentId: z.string(),
  docType: z.string(),
  groupName: z.string(),
  title: z.string().nullable(),
  issuer: z.string().nullable(),
  issued: z.string().nullable(),
  validUntil: z.string().nullable(),
  period: z.string().nullable(),
  fields: z.record(z.string(), z.string()),
  review: documentReviewSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type DocumentRecord = z.infer<typeof documentRecordSchema>;

/** An optional free-text field that arrives as '' or null and is kept as null. */
function optionalText(max: number) {
  return z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .optional();
}

/** An optional `YYYY-MM-DD` value, empty or null kept as null. */
const optionalIsoDate = z
  .union([z.literal(''), z.string().trim().regex(ISO_DATE_RE, 'Use the date as YYYY-MM-DD.')])
  .transform((value) => (value === '' ? null : value))
  .nullable()
  .optional();

/** An optional `YYYY` or `YYYY-MM` period, empty or null kept as null. */
const optionalPeriod = z
  .union([
    z.literal(''),
    z
      .string()
      .trim()
      .regex(/^\d{4}$/, 'Use a year such as 2025.'),
    z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}$/, 'Use a month such as 2025-03.'),
  ])
  .transform((value) => (value === '' ? null : value))
  .nullable()
  .optional();

/** PUT /api/documents/:documentId/record, and the clone's propose tool. */
export const documentRecordInputSchema = z.strictObject({
  docType: z.string().trim().min(1, 'Choose a type.'),
  groupName: documentGroupSchema.optional(),
  title: optionalText(300),
  issuer: optionalText(300),
  issued: optionalIsoDate,
  validUntil: optionalIsoDate,
  period: optionalPeriod,
  fields: z
    .record(z.string(), z.string().max(300, 'Keep each field under 300 characters.'))
    .optional(),
});
export type DocumentRecordInput = z.input<typeof documentRecordInputSchema>;

/** One slot of what is missing, worked out on request and never stored. */
export const documentSetMissingSlotSchema = z.object({
  label: z.string(),
  need: z.number(),
  have: z.number(),
  missing: z.number(),
});
export type DocumentSetMissingSlot = z.infer<typeof documentSetMissingSlotSchema>;

/** GET /api/documents/sets/:setId/missing?period=2025. */
export const documentSetMissingResponseSchema = z.object({
  set: documentSetSchema,
  period: z.string().nullable(),
  slots: z.array(documentSetMissingSlotSchema),
});
export type DocumentSetMissingResponse = z.infer<typeof documentSetMissingResponseSchema>;

/** A confirmed record with a date that ends soon (or already ended). */
export const documentEndingSchema = documentRecordSchema.extend({
  daysUntil: z.number(),
});
export type DocumentEnding = z.infer<typeof documentEndingSchema>;

/** GET /api/documents/ending?days=90. */
export const documentsEndingResponseSchema = z.object({
  days: z.number(),
  records: z.array(documentEndingSchema),
});
export type DocumentsEndingResponse = z.infer<typeof documentsEndingResponseSchema>;
