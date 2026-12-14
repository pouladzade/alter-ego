import type { DatabaseConnection } from '../database';
import type { Migration } from '../migrate';

/** Row shape of the `job_source` table as created by migration 007. */
interface OldJobSourceRow {
  id: string;
  kind: string;
  ref: string;
  title: string | null;
  role: string;
  case_id: string | null;
  status: string;
  attempted_at: string | null;
  handed_off_at: string | null;
  confirmed_at: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * LinkedIn-assisted job application V1 slice.
 *
 * The owner now supplies the actual job posting text plus company and location
 * when registering a source, so preparation can produce real material instead
 * of a generic placeholder. The misleading `attempted_at` column is removed:
 * each stage gets its own truthful timestamp (`prepared_at`, `handed_off_at`,
 * `submitted_at` for the owner-reported submission, `confirmed_at`, and
 * `abandoned_at`), and the status enum drops the unused `preparing` value.
 * Existing rows are carried over; `prepared_at` is taken from the old
 * `attempted_at` (which the old schema stamped at prepare time), `submitted_at`
 * and `abandoned_at` fall back to the last-updated time, and missing posting
 * details are recovered from the linked case payload when present.
 *
 * Rollback story: restore a backup (migrations are forward-only).
 */
export const jobsApplicationAssistMigration: Migration = {
  version: 9,
  name: 'jobs-application-assist',
  up: (db: DatabaseConnection) => {
    db.exec(`
      CREATE TABLE job_source_new (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('linkedin_link','linkedin_alert')),
        ref TEXT NOT NULL,
        title TEXT,
        role TEXT NOT NULL,
        company TEXT NOT NULL,
        location TEXT NOT NULL,
        posting_text TEXT NOT NULL,
        case_id TEXT,
        status TEXT NOT NULL CHECK (status IN (
          'pending_review','prepared','handed_off',
          'submitted_by_owner','confirmed','abandoned'
        )),
        prepared_at TEXT,
        handed_off_at TEXT,
        submitted_at TEXT,
        confirmed_at TEXT,
        abandoned_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);

    const rows = db.prepare('SELECT * FROM job_source').all() as OldJobSourceRow[];
    const insert = db.prepare(
      `INSERT INTO job_source_new (
         id, kind, ref, title, role, company, location, posting_text, case_id,
         status, prepared_at, handed_off_at, submitted_at, confirmed_at,
         abandoned_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const row of rows) {
      let company = '';
      let location = '';
      let postingText = '';
      if (row.case_id) {
        const caseRow = db.prepare('SELECT payload FROM "case" WHERE id = ?').get(row.case_id) as
          { payload: string } | undefined;
        if (caseRow) {
          try {
            const payload = JSON.parse(caseRow.payload) as Record<string, unknown>;
            if (typeof payload.company === 'string') {
              company = payload.company;
            }
            if (typeof payload.location === 'string') {
              location = payload.location;
            }
            if (typeof payload.postingText === 'string') {
              postingText = payload.postingText;
            }
          } catch {
            // Unparseable payload: keep the fallbacks below.
          }
        }
      }
      if (company.length === 0 && row.title !== null) {
        company = row.title;
      }
      const status = row.status === 'preparing' ? 'pending_review' : row.status;
      const submittedAt =
        status === 'submitted_by_owner' || status === 'confirmed' ? row.updated_at : null;
      const abandonedAt = status === 'abandoned' ? row.updated_at : null;
      insert.run(
        row.id,
        row.kind,
        row.ref,
        row.title,
        row.role,
        company,
        location,
        postingText,
        row.case_id,
        status,
        row.attempted_at,
        row.handed_off_at,
        submittedAt,
        row.confirmed_at,
        abandonedAt,
        row.created_at,
        row.updated_at,
      );
    }

    db.exec(`
      DROP TABLE job_source;
      ALTER TABLE job_source_new RENAME TO job_source;
      CREATE INDEX job_source_status ON job_source (status, created_at);
    `);
  },
};
