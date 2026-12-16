import { z } from 'zod';

export const appVersion = '0.2.0';

export const capabilityStatusSchema = z.object({
  available: z.boolean(),
  reason: z.string().optional(),
});

export const healthReportSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  version: z.string(),
  uptimeSeconds: z.number(),
  capabilities: z.object({
    database: capabilityStatusSchema,
    fullTextSearch: capabilityStatusSchema,
    vectorSearch: capabilityStatusSchema,
    embedding: capabilityStatusSchema,
    provider: capabilityStatusSchema,
    browser: capabilityStatusSchema,
    backup: capabilityStatusSchema,
    retention: capabilityStatusSchema,
    gmail: capabilityStatusSchema.optional(),
    linkedin: capabilityStatusSchema.optional(),
  }),
  setup: z.object({
    databaseInitialized: z.boolean(),
    migrationsApplied: z.number(),
  }),
});

export type CapabilityStatus = z.infer<typeof capabilityStatusSchema>;
export type HealthReport = z.infer<typeof healthReportSchema>;
