import type { Draft, DraftKind, DraftStatus, DomainKind } from '@alter-ego/shared';
import type { DatabaseConnection } from '../database';
import { newId } from '../id';

interface DraftRow {
  id: string;
  case_id: string;
  domain: DomainKind;
  schema_version: number;
  kind: DraftKind;
  subject: string;
  body: string;
  recipient: string;
  target: string;
  revision: number;
  status: DraftStatus;
  stale: number;
  action_id: string | null;
  approval_id: string | null;
  created_at: string;
  updated_at: string;
}

function toDraft(row: DraftRow): Draft {
  return {
    id: row.id,
    caseId: row.case_id,
    domain: row.domain,
    schemaVersion: row.schema_version,
    kind: row.kind,
    subject: row.subject,
    body: row.body,
    recipient: row.recipient,
    target: row.target,
    revision: row.revision,
    status: row.status,
    stale: row.stale === 1,
    actionId: row.action_id,
    approvalId: row.approval_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Durable, manually composed job/email drafts. Each revision is a new
 * append-only row; the previous revision is marked `superseded`. Drafts record
 * the claims they assumed so a later claim correction can flag them stale.
 */
export class DraftRepository {
  constructor(private readonly db: DatabaseConnection) {}

  create(input: {
    caseId: string;
    domain: DomainKind;
    schemaVersion: number;
    kind: DraftKind;
    subject: string;
    body: string;
    recipient: string;
    target: string;
    revision: number;
    assumptions: string[];
  }): Draft {
    const id = newId();
    const now = new Date().toISOString();
    const run = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO draft (
             id, case_id, domain, schema_version, kind, subject, body, recipient,
             target, revision, status, stale, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'editing', 0, ?, ?)`,
        )
        .run(
          id,
          input.caseId,
          input.domain,
          input.schemaVersion,
          input.kind,
          input.subject,
          input.body,
          input.recipient,
          input.target,
          input.revision,
          now,
          now,
        );
      for (const claimId of input.assumptions) {
        this.db
          .prepare('INSERT INTO draft_assumption (id, draft_id, claim_id) VALUES (?, ?, ?)')
          .run(newId(), id, claimId);
      }
    });
    run();
    const created = this.getById(id);
    if (!created) {
      throw new Error('failed to create draft');
    }
    return created;
  }

  getById(id: string): Draft | null {
    const row = this.db.prepare('SELECT * FROM draft WHERE id = ?').get(id) as DraftRow | undefined;
    return row ? toDraft(row) : null;
  }

  list(): Draft[] {
    const rows = this.db.prepare('SELECT * FROM draft ORDER BY created_at').all() as DraftRow[];
    return rows.map(toDraft);
  }

  listByCase(caseId: string): Draft[] {
    const rows = this.db
      .prepare('SELECT * FROM draft WHERE case_id = ? ORDER BY revision')
      .all(caseId) as DraftRow[];
    return rows.map(toDraft);
  }

  /** The latest (highest-revision) draft for a case, regardless of status. */
  latestByCase(caseId: string): Draft | null {
    const row = this.db
      .prepare('SELECT * FROM draft WHERE case_id = ? ORDER BY revision DESC LIMIT 1')
      .get(caseId) as DraftRow | undefined;
    return row ? toDraft(row) : null;
  }

  /** The draft linked to an approval, if any. */
  findByApprovalId(approvalId: string): Draft | null {
    const row = this.db
      .prepare('SELECT * FROM draft WHERE approval_id = ? ORDER BY revision DESC LIMIT 1')
      .get(approvalId) as DraftRow | undefined;
    return row ? toDraft(row) : null;
  }

  /** Highest revision number for a case (0 when no drafts exist). */
  nextRevision(caseId: string): number {
    const row = this.db
      .prepare('SELECT COALESCE(MAX(revision), 0) AS n FROM draft WHERE case_id = ?')
      .get(caseId) as { n: number };
    return row.n + 1;
  }

  setStatus(id: string, status: DraftStatus): Draft | null {
    const existing = this.getById(id);
    if (!existing) {
      return null;
    }
    this.db
      .prepare('UPDATE draft SET status = ?, updated_at = ? WHERE id = ?')
      .run(status, new Date().toISOString(), id);
    return this.getById(id);
  }

  /** Links a draft to its prepared action and approval (exact-payload binding). */
  linkApproval(id: string, actionId: string, approvalId: string): Draft | null {
    const existing = this.getById(id);
    if (!existing) {
      return null;
    }
    this.db
      .prepare('UPDATE draft SET action_id = ?, approval_id = ?, updated_at = ? WHERE id = ?')
      .run(actionId, approvalId, new Date().toISOString(), id);
    return this.getById(id);
  }

  /** Flags a draft stale because an assumed claim was superseded. */
  markStale(id: string): Draft | null {
    const existing = this.getById(id);
    if (!existing) {
      return null;
    }
    this.db
      .prepare('UPDATE draft SET stale = 1, updated_at = ? WHERE id = ?')
      .run(new Date().toISOString(), id);
    return this.getById(id);
  }

  /** Marks every draft assuming a claim as stale; returns the affected draft ids. */
  markStaleForClaim(claimId: string): string[] {
    const now = new Date().toISOString();
    const rows = this.db
      .prepare('SELECT DISTINCT draft_id AS id FROM draft_assumption WHERE claim_id = ?')
      .all(claimId) as Array<{ id: string }>;
    for (const row of rows) {
      this.db
        .prepare(
          'UPDATE draft_assumption SET invalidated_at = ? WHERE draft_id = ? AND claim_id = ? AND invalidated_at IS NULL',
        )
        .run(now, row.id, claimId);
      this.db.prepare('UPDATE draft SET stale = 1, updated_at = ? WHERE id = ?').run(now, row.id);
    }
    return rows.map((row) => row.id);
  }

  /** True if the draft assumes the given claim and that assumption is invalidated. */
  hasInvalidatedAssumption(draftId: string): boolean {
    const row = this.db
      .prepare(
        'SELECT COUNT(*) AS n FROM draft_assumption WHERE draft_id = ? AND invalidated_at IS NOT NULL',
      )
      .get(draftId) as { n: number };
    return row.n > 0;
  }
}
