import type {
  Claim,
  CreateClaimInput,
  DecideClaimInput,
  ReviewState,
  SupersedeClaimInput,
} from '@alter-ego/shared';
import { validateClaimValue } from '@alter-ego/shared';
import type { DatabaseConnection } from '../database';
import { newId } from '../id';

interface ClaimRow {
  id: string;
  subject_entity_id: string;
  field: string;
  value_type: Claim['valueType'];
  value: string;
  source_kind: Claim['sourceKind'];
  source_ref: string | null;
  source_span: string | null;
  review_state: ReviewState;
  valid_from: string | null;
  valid_to: string | null;
  supersedes_claim_id: string | null;
  superseded_at: string | null;
  sensitivity: string;
  processing_scope: string;
  recorded_at: string;
  created_at: string;
}

function toClaim(row: ClaimRow): Claim {
  return {
    id: row.id,
    subjectEntityId: row.subject_entity_id,
    field: row.field,
    valueType: row.value_type,
    value: row.value,
    sourceKind: row.source_kind,
    sourceRef: row.source_ref,
    sourceSpan: row.source_span,
    reviewState: row.review_state,
    validFrom: row.valid_from,
    validTo: row.valid_to,
    supersedesClaimId: row.supersedes_claim_id,
    supersededAt: row.superseded_at,
    sensitivity: row.sensitivity,
    processingScope: row.processing_scope,
    recordedAt: row.recorded_at,
    createdAt: row.created_at,
  };
}

/** Typed access to the `claim` table plus the `memory_update` ledger. */
export class ClaimRepository {
  constructor(private readonly db: DatabaseConnection) {}

  create(input: CreateClaimInput, reviewState: ReviewState = 'proposed'): Claim {
    const now = new Date().toISOString();
    const reason = validateClaimValue(input.valueType, input.value);
    if (reason !== null) {
      throw new Error(`invalid claim value: ${reason}`);
    }
    const id = newId();
    this.db
      .prepare(
        `INSERT INTO claim (
           id, subject_entity_id, field, value_type, value, source_kind,
           source_ref, source_span, review_state, valid_from, valid_to,
           sensitivity, processing_scope, recorded_at, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.subjectEntityId,
        input.field,
        input.valueType,
        input.value,
        input.sourceKind,
        input.sourceRef ?? null,
        input.sourceSpan ?? null,
        reviewState,
        input.validFrom ?? null,
        input.validTo ?? null,
        input.sensitivity ?? 'private',
        input.processingScope ?? 'owner',
        now,
        now,
      );
    this.recordUpdate(
      'created',
      'owner',
      `claim created: ${input.field}`,
      input.subjectEntityId,
      id,
    );
    return this.getById(id) as Claim;
  }

  getById(id: string): Claim | null {
    const row = this.db.prepare('SELECT * FROM claim WHERE id = ?').get(id) as ClaimRow | undefined;
    return row ? toClaim(row) : null;
  }

  listBySubject(subjectEntityId: string): Claim[] {
    const rows = this.db
      .prepare('SELECT * FROM claim WHERE subject_entity_id = ? ORDER BY created_at')
      .all(subjectEntityId) as ClaimRow[];
    return rows.map(toClaim);
  }

  listByField(subjectEntityId: string, field: string): Claim[] {
    const rows = this.db
      .prepare('SELECT * FROM claim WHERE subject_entity_id = ? AND field = ? ORDER BY created_at')
      .all(subjectEntityId, field) as ClaimRow[];
    return rows.map(toClaim);
  }

  /**
   * Returns claims that are accepted, not superseded, and currently valid:
   * `valid_to` is null (open-ended) or not before today (UTC calendar date).
   */
  listCurrent(subjectEntityId: string, field?: string): Claim[] {
    const today = new Date().toISOString().slice(0, 10);
    const rows = (
      field
        ? this.db
            .prepare(
              `SELECT * FROM claim
               WHERE subject_entity_id = ? AND field = ? AND review_state = 'accepted'
                 AND superseded_at IS NULL
                 AND (valid_to IS NULL OR valid_to >= ?)
               ORDER BY created_at`,
            )
            .all(subjectEntityId, field, today)
        : this.db
            .prepare(
              `SELECT * FROM claim
               WHERE subject_entity_id = ? AND review_state = 'accepted'
                 AND superseded_at IS NULL
                 AND (valid_to IS NULL OR valid_to >= ?)
               ORDER BY created_at`,
            )
            .all(subjectEntityId, today)
    ) as ClaimRow[];
    return rows.map(toClaim);
  }

  decide(id: string, decision: DecideClaimInput['decision']): Claim {
    const existing = this.getById(id);
    if (!existing) {
      throw new Error(`claim not found: ${id}`);
    }
    const state: ReviewState =
      decision === 'accepted' ? 'accepted' : decision === 'disputed' ? 'disputed' : 'withdrawn';
    this.db.prepare('UPDATE claim SET review_state = ? WHERE id = ?').run(state, id);
    this.recordUpdate(
      'corrected',
      'owner',
      `review decision: ${decision}`,
      existing.subjectEntityId,
      id,
    );
    return this.getById(id) as Claim;
  }

  /**
   * Supersedes a claim with a successor, never mutating the old row's value,
   * predicate, or provenance. The old row is marked `superseded` (review state
   * and timestamp); the successor is a new accepted row pointing back at it.
   */
  supersede(oldId: string, input: SupersedeClaimInput): { successor: Claim; superseded: Claim } {
    const existing = this.getById(oldId);
    if (!existing) {
      throw new Error(`claim not found: ${oldId}`);
    }
    if (existing.supersededAt !== null) {
      throw new Error(`claim already superseded: ${oldId}`);
    }
    const reason = validateClaimValue(input.valueType, input.value);
    if (reason !== null) {
      throw new Error(`invalid claim value: ${reason}`);
    }

    const now = new Date().toISOString();
    const successorId = newId();
    const run = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO claim (
             id, subject_entity_id, field, value_type, value, source_kind,
             source_ref, source_span, review_state, valid_from, valid_to,
             supersedes_claim_id, sensitivity, processing_scope, recorded_at, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'accepted', ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          successorId,
          existing.subjectEntityId,
          existing.field,
          input.valueType,
          input.value,
          input.sourceKind,
          input.sourceRef ?? null,
          input.sourceSpan ?? null,
          input.validFrom ?? null,
          input.validTo ?? null,
          existing.id,
          existing.sensitivity,
          existing.processingScope,
          now,
          now,
        );
      this.db
        .prepare("UPDATE claim SET review_state = 'superseded', superseded_at = ? WHERE id = ?")
        .run(now, existing.id);
      this.recordUpdate(
        'superseded',
        'owner',
        `claim superseded: ${existing.field}`,
        existing.subjectEntityId,
        successorId,
      );
    });
    run();

    return {
      successor: this.getById(successorId) as Claim,
      superseded: this.getById(existing.id) as Claim,
    };
  }

  private recordUpdate(
    kind: 'created' | 'corrected' | 'superseded' | 'merged' | 'deleted',
    actor: string,
    description: string,
    entityId: string,
    claimId: string,
  ): void {
    this.db
      .prepare(
        `INSERT INTO memory_update (id, kind, actor, description, entity_id, claim_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(newId(), kind, actor, description, entityId, claimId, new Date().toISOString());
  }
}
