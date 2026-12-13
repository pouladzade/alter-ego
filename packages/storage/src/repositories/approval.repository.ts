import type { Approval, ApprovalDecision, ApprovalSnapshot } from '@alter-ego/shared';
import type { DatabaseConnection } from '../database';
import { newId } from '../id';

interface ApprovalRow {
  id: string;
  case_id: string | null;
  action_id: string | null;
  run_id: string | null;
  decision: ApprovalDecision;
  valid_until: string | null;
  decided_at: string | null;
  decided_reason: string | null;
  revoked_at: string | null;
  revoked_reason: string | null;
  created_at: string;
}

interface ApprovalSnapshotRow {
  id: string;
  approval_id: string;
  payload_hash: string;
  recipient: string;
  target: string;
  version: string;
  fingerprint: string;
  created_at: string;
}

function toSnapshot(row: ApprovalSnapshotRow): ApprovalSnapshot {
  return {
    id: row.id,
    approvalId: row.approval_id,
    payloadHash: row.payload_hash,
    recipient: row.recipient,
    target: row.target,
    version: row.version,
    fingerprint: row.fingerprint,
    createdAt: row.created_at,
  };
}

function toApproval(row: ApprovalRow, snapshot: ApprovalSnapshot): Approval {
  return {
    id: row.id,
    caseId: row.case_id,
    actionId: row.action_id,
    runId: row.run_id,
    decision: row.decision,
    validUntil: row.valid_until,
    decidedAt: row.decided_at,
    decidedReason: row.decided_reason,
    revokedAt: row.revoked_at,
    revokedReason: row.revoked_reason,
    createdAt: row.created_at,
    snapshot,
  };
}

/**
 * Owner approval of an exact external effect, bound to an immutable
 * `approval_snapshot` (SHA-256 payload hash plus recipient/target/version
 * fingerprint). Any later edit requires a new snapshot and a new decision.
 */
export class ApprovalRepository {
  constructor(private readonly db: DatabaseConnection) {}

  createWithSnapshot(input: {
    actionId: string;
    runId: string | null;
    caseId: string | null;
    payloadHash: string;
    recipient: string;
    target: string;
    version: string;
    fingerprint: string;
    validUntil: string | null;
  }): Approval {
    const now = new Date().toISOString();
    const approvalId = newId();
    const run = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO approval (
             id, case_id, action_id, run_id, decision, valid_until, created_at
           ) VALUES (?, ?, ?, ?, 'pending', ?, ?)`,
        )
        .run(approvalId, input.caseId, input.actionId, input.runId, input.validUntil, now);
      this.db
        .prepare(
          `INSERT INTO approval_snapshot (
             id, approval_id, payload_hash, recipient, target, version, fingerprint, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          newId(),
          approvalId,
          input.payloadHash,
          input.recipient,
          input.target,
          input.version,
          input.fingerprint,
          now,
        );
    });
    run();
    const created = this.getById(approvalId);
    if (!created) {
      throw new Error('failed to create approval');
    }
    return created;
  }

  getById(id: string): Approval | null {
    const row = this.db.prepare('SELECT * FROM approval WHERE id = ?').get(id) as
      ApprovalRow | undefined;
    if (!row) {
      return null;
    }
    const snapshotRow = this.db
      .prepare(
        'SELECT * FROM approval_snapshot WHERE approval_id = ? ORDER BY created_at DESC LIMIT 1',
      )
      .get(id) as ApprovalSnapshotRow | undefined;
    if (!snapshotRow) {
      return null;
    }
    return toApproval(row, toSnapshot(snapshotRow));
  }

  list(): Approval[] {
    const rows = this.db
      .prepare('SELECT * FROM approval ORDER BY created_at DESC')
      .all() as ApprovalRow[];
    return rows
      .map((row) => {
        const snapshotRow = this.db
          .prepare(
            'SELECT * FROM approval_snapshot WHERE approval_id = ? ORDER BY created_at DESC LIMIT 1',
          )
          .get(row.id) as ApprovalSnapshotRow | undefined;
        return snapshotRow ? toApproval(row, toSnapshot(snapshotRow)) : null;
      })
      .filter((approval): approval is Approval => approval !== null);
  }

  decide(id: string, decision: 'approved' | 'rejected', reason: string | null): Approval | null {
    const existing = this.getById(id);
    if (!existing) {
      return null;
    }
    this.db
      .prepare('UPDATE approval SET decision = ?, decided_at = ?, decided_reason = ? WHERE id = ?')
      .run(decision, new Date().toISOString(), reason, id);
    return this.getById(id);
  }

  /** Revokes an approval, making it ineffective at the dispatch boundary. */
  revoke(id: string, reason: string): Approval | null {
    const existing = this.getById(id);
    if (!existing || existing.revokedAt !== null) {
      return null;
    }
    this.db
      .prepare('UPDATE approval SET revoked_at = ?, revoked_reason = ? WHERE id = ?')
      .run(new Date().toISOString(), reason, id);
    return this.getById(id);
  }

  /** True when the approval has expired past its validity window. */
  isExpired(approval: Approval, now = new Date().toISOString()): boolean {
    return approval.validUntil !== null && approval.validUntil <= now;
  }
}
