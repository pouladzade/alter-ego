import type { DatabaseConnection } from '../database';
import type { Migration } from '../migrate';

/**
 * Stores the embedding itself next to its bookkeeping row. Vectors are small
 * (384 float32 values) and searched by an exact scan, which stays fast at a
 * personal-archive scale and needs no extra index to rebuild.
 */
export const embeddingVectorsMigration: Migration = {
  version: 13,
  name: 'embedding-vectors',
  up: (db: DatabaseConnection) => {
    db.exec(`
      ALTER TABLE passage_embedding ADD COLUMN vector BLOB;
      CREATE INDEX passage_embedding_model ON passage_embedding (embedder_ref, model_version, invalidated_at);
    `);
  },
};
