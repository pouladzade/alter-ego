import type { Entity, EntityKind } from '@alter-ego/shared';
import type { DatabaseConnection } from '../database';
import { newId } from '../id';

interface EntityRow {
  id: string;
  kind: EntityKind;
  is_owner: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

function toEntity(row: EntityRow): Entity {
  return {
    id: row.id,
    kind: row.kind,
    isOwner: row.is_owner === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

/** Typed access to the `entity` table. */
export class EntityRepository {
  constructor(private readonly db: DatabaseConnection) {}

  create(kind: EntityKind, isOwner = false): Entity {
    const now = new Date().toISOString();
    const id = newId();
    this.db
      .prepare(
        `INSERT INTO entity (id, kind, is_owner, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(id, kind, isOwner ? 1 : 0, now, now);
    return {
      id,
      kind,
      isOwner,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
  }

  getById(id: string): Entity | null {
    const row = this.db.prepare('SELECT * FROM entity WHERE id = ?').get(id) as
      EntityRow | undefined;
    return row ? toEntity(row) : null;
  }

  findOwner(): Entity | null {
    const row = this.db.prepare('SELECT * FROM entity WHERE is_owner = 1').get() as
      EntityRow | undefined;
    return row ? toEntity(row) : null;
  }

  /**
   * Returns the single owner entity, creating it on first use. The partial
   * unique index guarantees at most one owner identity per installation.
   */
  ensureOwner(): Entity {
    const existing = this.findOwner();
    if (existing) {
      return existing;
    }
    return this.create('person', true);
  }

  list(): Entity[] {
    const rows = this.db
      .prepare('SELECT * FROM entity WHERE deleted_at IS NULL ORDER BY created_at')
      .all() as EntityRow[];
    return rows.map(toEntity);
  }
}
