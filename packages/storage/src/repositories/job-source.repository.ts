import type { JobSource, JobSourceKind, JobSourceStatus } from '@alter-ego/shared';
import type { DatabaseConnection } from '../database';
import { newId } from '../id';

interface JobSourceRow {
  id: string;
  kind: JobSourceKind;
  ref: string;
  job_url: string | null;
  title: string | null;
  role: string;
  company: string;
  location: string;
  posting_text: string;
  case_id: string | null;
  status: JobSourceStatus;
  prepared_at: string | null;
  handed_off_at: string | null;
  submitted_at: string | null;
  confirmed_at: string | null;
  abandoned_at: string | null;
  created_at: string;
  updated_at: string;
}

function toJobSource(row: JobSourceRow): JobSource {
  return {
    id: row.id,
    kind: row.kind,
    ref: row.ref,
    jobUrl: row.job_url,
    title: row.title,
    role: row.role,
    company: row.company,
    location: row.location,
    postingText: row.posting_text,
    caseId: row.case_id,
    status: row.status,
    preparedAt: row.prepared_at,
    handedOffAt: row.handed_off_at,
    submittedAt: row.submitted_at,
    confirmedAt: row.confirmed_at,
    abandonedAt: row.abandoned_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * LinkedIn-assisted job opportunities. The owner supplies the real posting text
 * plus company/location; preparation produces actual material (case + reviewed
 * draft), and each lifecycle stage carries its own timestamp. Every transition
 * method guards on the previous stage in the UPDATE itself, so an invalid
 * transition changes nothing and returns null — the service reports it as a
 * validation error.
 */
export class JobSourceRepository {
  constructor(private readonly db: DatabaseConnection) {}

  create(input: {
    kind: JobSourceKind;
    ref: string;
    jobUrl: string | null;
    title: string | null;
    role: string;
    company: string;
    location: string;
    postingText: string;
  }): JobSource {
    const id = newId();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO job_source (
           id, kind, ref, job_url, title, role, company, location, posting_text,
           status, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_review', ?, ?)`,
      )
      .run(
        id,
        input.kind,
        input.ref,
        input.jobUrl,
        input.title,
        input.role,
        input.company,
        input.location,
        input.postingText,
        now,
        now,
      );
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

  linkCase(id: string, caseId: string): JobSource | null {
    this.db
      .prepare('UPDATE job_source SET case_id = ?, updated_at = ? WHERE id = ? AND case_id IS NULL')
      .run(caseId, new Date().toISOString(), id);
    return this.getById(id);
  }

  /** Records that preparation finished (case opened, real material exists). */
  markPrepared(id: string): JobSource | null {
    const now = new Date().toISOString();
    const result = this.db
      .prepare(
        "UPDATE job_source SET status = 'prepared', prepared_at = ?, updated_at = ? WHERE id = ? AND status = 'pending_review'",
      )
      .run(now, now, id);
    return result.changes === 1 ? this.getById(id) : null;
  }

  /** Records hand-off to the owner (only from prepared). */
  markHandedOff(id: string): JobSource | null {
    const now = new Date().toISOString();
    const result = this.db
      .prepare(
        "UPDATE job_source SET status = 'handed_off', handed_off_at = ?, updated_at = ? WHERE id = ? AND status = 'prepared'",
      )
      .run(now, now, id);
    return result.changes === 1 ? this.getById(id) : null;
  }

  /** Records the owner's report that they submitted on LinkedIn (only from handed_off). */
  markSubmittedByOwner(id: string): JobSource | null {
    const now = new Date().toISOString();
    const result = this.db
      .prepare(
        "UPDATE job_source SET status = 'submitted_by_owner', submitted_at = ?, updated_at = ? WHERE id = ? AND status = 'handed_off'",
      )
      .run(now, now, id);
    return result.changes === 1 ? this.getById(id) : null;
  }

  /**
   * Records a confirmed outcome. Only valid from `submitted_by_owner` — a
   * handoff can never jump straight to confirmed.
   */
  markConfirmed(id: string): JobSource | null {
    const now = new Date().toISOString();
    const result = this.db
      .prepare(
        "UPDATE job_source SET status = 'confirmed', confirmed_at = ?, updated_at = ? WHERE id = ? AND status = 'submitted_by_owner'",
      )
      .run(now, now, id);
    return result.changes === 1 ? this.getById(id) : null;
  }

  /** Abandons a source before the owner submitted (terminal). */
  markAbandoned(id: string): JobSource | null {
    const now = new Date().toISOString();
    const result = this.db
      .prepare(
        `UPDATE job_source SET status = 'abandoned', abandoned_at = ?, updated_at = ?
         WHERE id = ? AND status IN ('pending_review','prepared','handed_off')`,
      )
      .run(now, now, id);
    return result.changes === 1 ? this.getById(id) : null;
  }
}
