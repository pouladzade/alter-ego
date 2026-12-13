import type { DatabaseConnection } from '../database';
import { newId } from '../id';

export interface Relationship {
  id: string;
  subjectEntityId: string;
  objectEntityId: string;
  relType: string;
  claimId: string;
  createdAt: string;
}

interface RelationshipRow {
  id: string;
  subject_entity_id: string;
  object_entity_id: string;
  rel_type: string;
  claim_id: string;
  created_at: string;
}

function toRelationship(row: RelationshipRow): Relationship {
  return {
    id: row.id,
    subjectEntityId: row.subject_entity_id,
    objectEntityId: row.object_entity_id,
    relType: row.rel_type,
    claimId: row.claim_id,
    createdAt: row.created_at,
  };
}

/**
 * Typed edges between entities, derived from an accepted claim. The claim FK
 * is NOT NULL: a relationship always carries the claim that established it.
 */
export class RelationshipRepository {
  constructor(private readonly db: DatabaseConnection) {}

  create(
    subjectEntityId: string,
    objectEntityId: string,
    relType: string,
    claimId: string,
  ): Relationship {
    const id = newId();
    this.db
      .prepare(
        `INSERT INTO relationship (id, subject_entity_id, object_entity_id, rel_type, claim_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(id, subjectEntityId, objectEntityId, relType, claimId, new Date().toISOString());
    const row = this.db
      .prepare('SELECT * FROM relationship WHERE id = ?')
      .get(id) as RelationshipRow;
    return toRelationship(row);
  }

  listForEntity(entityId: string): Relationship[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM relationship
         WHERE subject_entity_id = ? OR object_entity_id = ?
         ORDER BY created_at`,
      )
      .all(entityId, entityId) as RelationshipRow[];
    return rows.map(toRelationship);
  }
}
