import type { JobSource, JobSourceKind, JobSourceStatus } from '@alter-ego/shared';
import type { DatabaseConnection } from '../database';
import { newId } from '../id';

interface JobSourceRow {
  id: string;
  kind: JobSourceKind;
  ref: string;
  title: string | null;
  role: string;
  case_id: string | null;
  status: JobSourceStatus;
  attempted_at: string | null;
  handed_off_at: string | null;
  confirmed_at: string | null;
  created_at: string;
  updated_at: string;
}

function toJobSource(row: JobSourceRow): JobSource {
  return {
    id: row.id,
    kind: row.kind,
    ref: row.ref,
    title: row.title,
    role: row.role,
    caseId: row.case_id,
    status: row.status,
    attemptedAt: row.attempted_at,
    handedOffAt: row.handed_off_at,
    confirmedAt: row.confirmed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * LinkedIn-assisted job opportunities. `attempted_at` records when the
 * application was handed to the owner (an attempted submission, never an
 * automated one); `confirmed_at` records only the owner-confirmed outcome.
 */
export class JobSourceRepository {
  constructor(private readonly db: DatabaseConnection) {}

  create(input: {
    kind: JobSourceKind;
    ref: string;
    title: string | null;
    role: string;
  }): JobSource {
    const id = newId();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO job_source (id, kind, ref, title, role, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'pending_review', ?, ?)`,
      )
      .run(id, input.kind, input.ref, input.title, input.role, now, now);
    const created = this.getById(id);
    if (!created) {
      throw new Error('failed to create job source');
    }
    return created;
  }

  getById(id: string): JobSource | null {
    const row = this.db.prepare('SELECT * FROM job_source WHERE id = ?').get(id) as
      JobSourceRow | undefined;
    return row ? toJobSource(row) : null;
  }

  list(): JobSource[] {
    const rows = this.db
      .prepare('SELECT * FROM job_source ORDER BY created_at')
      .all() as JobSourceRow[];
    return rows.map(toJobSource);
  }

  setStatus(id: string, status: JobSourceStatus): JobSource | null {
    this.db
      .prepare('UPDATE job_source SET status = ?, updated_at = ? WHERE id = ?')
      .run(status, new Date().toISOString(), id);
    return this.getById(id);
  }

  linkCase(id: string, caseId: string): JobSource | null {
    this.db
      .prepare('UPDATE job_source SET case_id = ?, updated_at = ? WHERE id = ?')
      .run(caseId, new Date().toISOString(), id);
    return this.getById(id);
  }

  /** Records that preparation/application material is ready (attempted). */
  markPrepared(id: string): JobSource | null {
    this.db
      .prepare('UPDATE job_source SET status = ?, attempted_at = ?, updated_at = ? WHERE id = ?')
      .run('prepared', new Date().toISOString(), new Date().toISOString(), id);
    return this.getById(id);
  }

  /** Records hand-off of LinkedIn submission to the owner. */
  markHandedOff(id: string): JobSource | null {
    this.db
      .prepare(
        'UPDATE job_source SET status = ?, handed_off_at = ?, attempted_at = COALESCE(attempted_at, ?), updated_at = ? WHERE id = ?',
      )
      .run(
        'handed_off',
        new Date().toISOString(),
        new Date().toISOString(),
        new Date().toISOString(),
        id,
      );
    return this.getById(id);
  }

  /** Records the owner's report that they submitted on LinkedIn. */
  markSubmittedByOwner(id: string): JobSource | null {
    this.db
      .prepare('UPDATE job_source SET status = ?, updated_at = ? WHERE id = ?')
      .run('submitted_by_owner', new Date().toISOString(), id);
    return this.getById(id);
  }

  /** Records a confirmed outcome (owner confirmed the submission succeeded). */
  markConfirmed(id: string): JobSource | null {
    this.db
      .prepare('UPDATE job_source SET status = ?, confirmed_at = ?, updated_at = ? WHERE id = ?')
      .run('confirmed', new Date().toISOString(), new Date().toISOString(), id);
    return this.getById(id);
  }
}
