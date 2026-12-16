import { embeddingStatusSchema } from '@alter-ego/shared';
import type { EmbeddingStatus } from '@alter-ego/shared';
import { getJson, postJson } from './client';

export function fetchEmbeddingStatus(): Promise<EmbeddingStatus> {
  return getJson<unknown>('/api/embeddings/status').then((v) => embeddingStatusSchema.parse(v));
}

export function downloadEmbeddingModel(): Promise<EmbeddingStatus> {
  return postJson<unknown>('/api/embeddings/download', {}).then((v) =>
    embeddingStatusSchema.parse(v),
  );
}

export function rebuildEmbeddings(): Promise<EmbeddingStatus> {
  return postJson<unknown>('/api/embeddings/rebuild', {}).then((v) =>
    embeddingStatusSchema.parse(v),
  );
}
