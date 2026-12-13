import type { AuditDecision, AuditEntry } from '@alter-ego/shared';
import type { DatabaseConnection } from '../database';
import { newId } from '../id';

interface AuditRow {
  id: string;
  actor: string;
  action: string;
  decision: AuditDecision;
  target_type: string | null;
  target_id: string | null;
  reason: string | null;
  created_at: string;
}

function toEntry(row: AuditRow): AuditEntry {
  return {
    id: row.id,
    actor: row.actor,
    action: row.action,
    decision: row.decision,
    targetType: row.target_type,
    targetId: row.target_id,
    reason: row.reason,
    createdAt: row.created_at,
  };
}

/**
 * Append-only audit of every authority decision and external effect. Rows are
 * inserted by the Authority module and never updated in place.
 */
export class AuditRepository {
  constructor(private readonly db: DatabaseConnection) {}

  record(input: {
    actor: string;
    action: string;
    decision: AuditDecision;
    targetType: string | null;
    targetId: string | null;
    reason: string | null;
  }): AuditEntry {
    const id = newId();
    this.db
      .prepare(
        `INSERT INTO audit_log (id, actor, action, decision, target_type, target_id, reason, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.actor,
        input.action,
        input.decision,
        input.targetType,
        input.targetId,
        input.reason,
        new Date().toISOString(),
      );
    const row = this.db.prepare('SELECT * FROM audit_log WHERE id = ?').get(id) as
      AuditRow | undefined;
    if (!row) {
      throw new Error('failed to record audit entry');
    }
    return toEntry(row);
  }

  list(limit = 200): AuditEntry[] {
    const rows = this.db
      .prepare('SELECT * FROM audit_log ORDER BY created_at DESC, id DESC LIMIT ?')
      .all(limit) as AuditRow[];
    return rows.map(toEntry);
  }
}
