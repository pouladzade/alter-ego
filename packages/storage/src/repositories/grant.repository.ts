import type {
  CreateGrantInput,
  Grant,
  GranteeKind,
  Permission,
  ResourceKind,
} from '@alter-ego/shared';
import type { DatabaseConnection } from '../database';
import { newId } from '../id';

interface GrantRow {
  id: string;
  grantee_kind: GranteeKind;
  grantee_id: string;
  perm: Permission;
  resource_kind: ResourceKind;
  resource_id: string;
  purpose: string;
  case_id: string | null;
  valid_from: string;
  valid_until: string | null;
  revoked_at: string | null;
  revoked_reason: string | null;
  created_at: string;
}

function toGrant(row: GrantRow): Grant {
  return {
    id: row.id,
    granteeKind: row.grantee_kind,
    granteeId: row.grantee_id,
    perm: row.perm,
    resourceKind: row.resource_kind,
    resourceId: row.resource_id,
    purpose: row.purpose,
    caseId: row.case_id,
    validFrom: row.valid_from,
    validUntil: row.valid_until,
    revokedAt: row.revoked_at,
    revokedReason: row.revoked_reason,
    createdAt: row.created_at,
  };
}

/**
 * Scoped grants authorizing a grantee (run, agent, case, or owner) to perform
 * one permission over one resource kind and id. Grants are evaluated fresh at
 * the moment of use; revocation and expiry are handled by the Authority module.
 */
export class GrantRepository {
  constructor(private readonly db: DatabaseConnection) {}

  create(input: CreateGrantInput): Grant {
    const id = newId();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO grant (
           id, grantee_kind, grantee_id, perm, resource_kind, resource_id,
           purpose, case_id, valid_from, valid_until, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.granteeKind,
        input.granteeId,
        input.perm,
        input.resourceKind,
        input.resourceId,
        input.purpose,
        input.caseId ?? null,
        now,
        input.validUntil ?? null,
        now,
      );
    const created = this.getById(id);
    if (!created) {
      throw new Error('failed to create grant');
    }
    return created;
  }

  getById(id: string): Grant | null {
    const row = this.db.prepare('SELECT * FROM grant WHERE id = ?').get(id) as GrantRow | undefined;
    return row ? toGrant(row) : null;
  }

  list(): Grant[] {
    const rows = this.db.prepare('SELECT * FROM grant ORDER BY created_at').all() as GrantRow[];
    return rows.map(toGrant);
  }

  /** Lists non-revoked grants matching a grantee, permission, and resource. */
  listActive(
    granteeKind: GranteeKind,
    granteeId: string,
    perm: Permission,
    resourceKind: ResourceKind,
    resourceId: string,
  ): Grant[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM grant
         WHERE grantee_kind = ? AND grantee_id = ? AND perm = ?
           AND resource_kind = ? AND (resource_id = ? OR resource_id = '*')
           AND revoked_at IS NULL`,
      )
      .all(granteeKind, granteeId, perm, resourceKind, resourceId) as GrantRow[];
    return rows.map(toGrant);
  }

  revoke(id: string, reason: string): Grant | null {
    const existing = this.getById(id);
    if (!existing || existing.revokedAt !== null) {
      return null;
    }
    this.db
      .prepare('UPDATE grant SET revoked_at = ?, revoked_reason = ? WHERE id = ?')
      .run(new Date().toISOString(), reason, id);
    return this.getById(id);
  }
}
