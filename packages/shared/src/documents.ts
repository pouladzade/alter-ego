import { z } from 'zod';

export const vaultFileSchema = z.object({
  id: z.string(),
  relativePath: z.string(),
  createdAt: z.string(),
  deletedAt: z.string().nullable(),
});
export type VaultFile = z.infer<typeof vaultFileSchema>;

export const vaultFileVersionSchema = z.object({
  id: z.string(),
  vaultFileId: z.string(),
  versionNo: z.number(),
  contentHash: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number(),
  origin: z.string(),
  sourceUrl: z.string().nullable(),
  createdAt: z.string(),
});
export type VaultFileVersion = z.infer<typeof vaultFileVersionSchema>;

export const vaultFileDetailSchema = vaultFileSchema.extend({
  versions: z.array(vaultFileVersionSchema),
});
export type VaultFileDetail = z.infer<typeof vaultFileDetailSchema>;

export const documentSummarySchema = z.object({
  id: z.string(),
  vaultFileVersionId: z.string(),
  vaultFileId: z.string(),
  relativePath: z.string(),
  mimeType: z.string(),
  versionNo: z.number(),
  pageCount: z.number(),
  passageCount: z.number(),
  createdAt: z.string(),
});
export type DocumentSummary = z.infer<typeof documentSummarySchema>;

export const searchHitSchema = z.object({
  passageId: z.string(),
  text: z.string(),
  documentId: z.string(),
  vaultFileVersionId: z.string(),
  vaultFileId: z.string(),
  relativePath: z.string(),
  versionNo: z.number(),
  pageNo: z.number().nullable(),
  startOffset: z.number(),
  endOffset: z.number(),
});
export type SearchHit = z.infer<typeof searchHitSchema>;

export const searchResponseSchema = z.object({
  query: z.string(),
  hits: z.array(searchHitSchema),
});
export type SearchResponse = z.infer<typeof searchResponseSchema>;
