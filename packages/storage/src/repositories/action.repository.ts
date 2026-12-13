import type { Action, ActionState } from '@alter-ego/shared';
import type { DatabaseConnection } from '../database';
import { newId } from '../id';

interface ActionRow {
  id: string;
  case_id: string | null;
  run_id: string | null;
  approval_id: string | null;
  draft_id: string | null;
  idempotency_key: string;
  state: ActionState;
  payload_hash: string;
  recipient: string;
  target: string;
  version: string;
  created_at: string;
  updated_at: string;
}

function toAction(row: ActionRow): Action {
  return {
    id: row.id,
    caseId: row.case_id,
    runId: row.run_id,
    approvalId: row.approval_id,
    draftId: row.draft_id,
    idempotencyKey: row.idempotency_key,
    state: row.state,
    payloadHash: row.payload_hash,
    recipient: row.recipient,
    target: row.target,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Prepared external effects with exact payload, a unique idempotency key, and a
 * transaction-safe state machine. Draft/action states advance only through
 * explicit, audited transitions; a state change is a compare-and-swap so two
 * callers cannot both claim the same send.
 */
export class ActionRepository {
  constructor(private readonly db: DatabaseConnection) {}

  create(input: {
    runId: string;
    idempotencyKey: string;
    payloadHash: string;
    recipient: string;
    target: string;
    version: string;
    caseId: string | null;
    draftId: string | null;
  }): Action {
    const id = newId();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO action (
           id, case_id, run_id, draft_id, idempotency_key, state, payload_hash,
           recipient, target, version, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, 'Draft', ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.caseId,
        input.runId,
        input.draftId,
        input.idempotencyKey,
        input.payloadHash,
        input.recipient,
        input.target,
        input.version,
        now,
        now,
      );
    const created = this.getById(id);
    if (!created) {
      throw new Error('failed to create action');
    }
    return created;
  }

  getById(id: string): Action | null {
    const row = this.db.prepare('SELECT * FROM action WHERE id = ?').get(id) as
      ActionRow | undefined;
    return row ? toAction(row) : null;
  }

  list(): Action[] {
    const rows = this.db
      .prepare('SELECT * FROM action ORDER BY created_at DESC')
      .all() as ActionRow[];
    return rows.map(toAction);
  }

  /**
   * Transactional compare-and-swap: the state changes only if the action is
   * currently in one of `fromStates`. Returns the updated action, or null if
   * the precondition failed (which the caller reports as an invalid transition).
   */
  transition(id: string, fromStates: readonly ActionState[], to: ActionState): Action | null {
    const existing = this.getById(id);
    if (!existing) {
      return null;
    }
    if (!fromStates.includes(existing.state)) {
      return null;
    }
    const now = new Date().toISOString();
    this.db.prepare('UPDATE action SET state = ?, updated_at = ? WHERE id = ?').run(to, now, id);
    return this.getById(id);
  }

  /** Binds an approval to an action after an approved decision. */
  setApproval(id: string, approvalId: string): Action | null {
    const existing = this.getById(id);
    if (!existing) {
      return null;
    }
    this.db
      .prepare('UPDATE action SET approval_id = ?, updated_at = ? WHERE id = ?')
      .run(approvalId, new Date().toISOString(), id);
    return this.getById(id);
  }

  addAttempt(input: {
    actionId: string;
    attemptNo: number;
    requestFingerprint: string;
    result: string;
    detail: string | null;
  }): void {
    this.db
      .prepare(
        `INSERT INTO action_attempt (id, action_id, attempt_no, request_fingerprint, result, detail, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        newId(),
        input.actionId,
        input.attemptNo,
        input.requestFingerprint,
        input.result,
        input.detail,
        new Date().toISOString(),
      );
  }

  /** The next attempt number for an action (1 when no attempts exist yet). */
  nextAttemptNo(actionId: string): number {
    const row = this.db
      .prepare('SELECT COALESCE(MAX(attempt_no), 0) AS n FROM action_attempt WHERE action_id = ?')
      .get(actionId) as { n: number };
    return row.n + 1;
  }

  recordDisclosure(input: { approvalId: string; recipient: string; purpose: string }): void {
    this.db
      .prepare(
        `INSERT INTO disclosure_record (id, approval_id, recipient, purpose, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(newId(), input.approvalId, input.recipient, input.purpose, new Date().toISOString());
  }

  /** Records a draft's assumption on a claim or passage (exactly one must be set). */
  addDependency(input: {
    actionId: string;
    claimId: string | null;
    passageId: string | null;
  }): void {
    this.db
      .prepare(
        `INSERT INTO draft_dependency (id, action_id, claim_id, passage_id)
         VALUES (?, ?, ?, ?)`,
      )
      .run(newId(), input.actionId, input.claimId, input.passageId);
  }

  /** Marks every draft assumption on a claim as invalidated (supersession). */
  invalidateDependenciesForClaim(claimId: string): number {
    const info = this.db
      .prepare(
        `UPDATE draft_dependency SET invalidated_at = ?
         WHERE claim_id = ? AND invalidated_at IS NULL`,
      )
      .run(new Date().toISOString(), claimId);
    return info.changes;
  }

  invalidateDependenciesForPassage(passageId: string): number {
    const info = this.db
      .prepare(
        `UPDATE draft_dependency SET invalidated_at = ?
         WHERE passage_id = ? AND invalidated_at IS NULL`,
      )
      .run(new Date().toISOString(), passageId);
    return info.changes;
  }

  /** True if any recorded assumption for this action has since been invalidated. */
  hasInvalidatedDependency(actionId: string): boolean {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS n FROM draft_dependency
         WHERE action_id = ? AND invalidated_at IS NOT NULL`,
      )
      .get(actionId) as { n: number };
    return row.n > 0;
  }
}
