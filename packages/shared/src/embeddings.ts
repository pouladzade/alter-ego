import { z } from 'zod';

/** State of the local embedding model, as reported by `GET /api/embeddings/status`. */
export const embeddingStatusSchema = z.object({
  state: z.enum(['missing', 'downloading', 'ready', 'error']),
  /** Plain-words explanation when the state is not `ready`. */
  reason: z.string().optional(),
  model: z.object({ name: z.string(), sizeBytes: z.number() }),
  download: z.object({ receivedBytes: z.number(), totalBytes: z.number() }).optional(),
  /** Passages that can be searched, and how many of them have a vector. */
  passages: z.number(),
  embedded: z.number(),
  indexing: z.boolean(),
});
export type EmbeddingStatus = z.infer<typeof embeddingStatusSchema>;
