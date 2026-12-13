/**
 * Embedded semantic vector search boundary.
 *
 * The storage layer can persist vectors (`passage_embedding`, sqlite-vec), but
 * semantic search requires a pinned local embedding model. That embedder choice
 * is an unresolved Gate (docs/13-decisions.md), so Stage 1 reports the boundary
 * honestly rather than faking vectors. Model adapters must not receive
 * unrestricted document search, and this adapter exposes no search surface.
 */
export interface VectorSearchCapability {
  available: boolean;
  reason?: string;
}

export interface VectorSearchAdapter {
  capability(): VectorSearchCapability;
  embed(texts: string[]): Promise<Float32Array[]>;
}

export class UnavailableVectorSearchAdapter implements VectorSearchAdapter {
  capability(): VectorSearchCapability {
    return {
      available: false,
      reason: 'no pinned local embedding model adopted (embedder Gate unresolved)',
    };
  }

  embed(texts: string[]): Promise<Float32Array[]> {
    return Promise.reject(
      new Error(`UNSUPPORTED_CAPABILITY: no embedder for ${texts.length} passage(s) in Stage 1`),
    );
  }
}
