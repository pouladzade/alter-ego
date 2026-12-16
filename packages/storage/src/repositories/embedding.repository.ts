import type { DatabaseConnection } from '../database';
import { newId } from '../id';

export interface EmbeddingModelRef {
  embedderRef: string;
  modelVersion: string;
}

export interface UnembeddedPassage {
  id: string;
  text: string;
}

export interface EmbeddingCounts {
  /** Passages that are currently searchable (not invalidated, file not deleted). */
  passages: number;
  /** Of those, how many have a stored vector for the given model. */
  embedded: number;
}

export interface NearestPassage {
  passageId: string;
  score: number;
}

function toBlob(vector: Float32Array): Buffer {
  return Buffer.from(vector.buffer, vector.byteOffset, vector.byteLength);
}

function fromBlob(blob: Buffer): Float32Array {
  const copy = new Uint8Array(blob.byteLength);
  copy.set(blob);
  return new Float32Array(copy.buffer);
}

/**
 * Vectors for passages. A vector belongs to one model (`embedderRef` plus
 * `modelVersion`); switching model leaves old rows unused and they are rebuilt,
 * never mixed. Nearest-neighbour search is an exact cosine scan in memory; the
 * vectors are normalised so cosine similarity is a dot product.
 */
export class EmbeddingRepository {
  constructor(private readonly db: DatabaseConnection) {}

  counts(model: EmbeddingModelRef): EmbeddingCounts {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS passages,
                SUM(CASE WHEN e.id IS NULL THEN 0 ELSE 1 END) AS embedded
         FROM passage p
         JOIN vault_file_version vfv ON vfv.id = p.vault_file_version_id
         JOIN vault_file vf ON vf.id = vfv.vault_file_id
         LEFT JOIN passage_embedding e
           ON e.passage_id = p.id AND e.embedder_ref = ? AND e.model_version = ?
          AND e.invalidated_at IS NULL AND e.vector IS NOT NULL
         WHERE p.invalidated_at IS NULL AND vf.deleted_at IS NULL`,
      )
      .get(model.embedderRef, model.modelVersion) as { passages: number; embedded: number | null };
    return { passages: row.passages, embedded: row.embedded ?? 0 };
  }

  listUnembedded(model: EmbeddingModelRef, limit: number): UnembeddedPassage[] {
    return this.db
      .prepare(
        `SELECT p.id, p.text
         FROM passage p
         JOIN vault_file_version vfv ON vfv.id = p.vault_file_version_id
         JOIN vault_file vf ON vf.id = vfv.vault_file_id
         WHERE p.invalidated_at IS NULL AND vf.deleted_at IS NULL
           AND NOT EXISTS (
             SELECT 1 FROM passage_embedding e
             WHERE e.passage_id = p.id AND e.embedder_ref = ? AND e.model_version = ?
               AND e.invalidated_at IS NULL AND e.vector IS NOT NULL)
         ORDER BY p.rowid
         LIMIT ?`,
      )
      .all(model.embedderRef, model.modelVersion, limit) as UnembeddedPassage[];
  }

  save(model: EmbeddingModelRef, passageId: string, vector: Float32Array): void {
    const blob = toBlob(vector);
    // A previous row for the same passage and model (for example one that was
    // invalidated) is reused so the unique constraint is respected.
    const existing = this.db
      .prepare(
        `SELECT id FROM passage_embedding
         WHERE passage_id = ? AND embedder_ref = ? AND model_version = ?`,
      )
      .get(passageId, model.embedderRef, model.modelVersion) as { id: string } | undefined;
    if (existing) {
      this.db
        .prepare(`UPDATE passage_embedding SET vector = ?, invalidated_at = NULL WHERE id = ?`)
        .run(blob, existing.id);
      return;
    }
    this.db
      .prepare(
        `INSERT INTO passage_embedding (id, passage_id, embedder_ref, model_version, vector)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(newId(), passageId, model.embedderRef, model.modelVersion, blob);
  }

  /** Forgets every stored vector so the next backfill rebuilds them. */
  clear(): number {
    return this.db.prepare(`DELETE FROM passage_embedding`).run().changes;
  }

  nearest(model: EmbeddingModelRef, query: Float32Array, limit: number): NearestPassage[] {
    const rows = this.db
      .prepare(
        `SELECT e.passage_id AS passageId, e.vector AS vector
         FROM passage_embedding e
         JOIN passage p ON p.id = e.passage_id
         JOIN vault_file_version vfv ON vfv.id = p.vault_file_version_id
         JOIN vault_file vf ON vf.id = vfv.vault_file_id
         WHERE e.embedder_ref = ? AND e.model_version = ? AND e.invalidated_at IS NULL
           AND e.vector IS NOT NULL AND p.invalidated_at IS NULL AND vf.deleted_at IS NULL`,
      )
      .all(model.embedderRef, model.modelVersion) as { passageId: string; vector: Buffer }[];
    const scored: NearestPassage[] = [];
    for (const row of rows) {
      const vector = fromBlob(row.vector);
      if (vector.length !== query.length) continue;
      let dot = 0;
      for (let i = 0; i < vector.length; i += 1) dot += (vector[i] ?? 0) * (query[i] ?? 0);
      scored.push({ passageId: row.passageId, score: dot });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit);
  }
}
