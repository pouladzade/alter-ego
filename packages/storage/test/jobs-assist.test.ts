import { describe, it, expect } from 'vitest';
import { openDatabase, runMigrations, allMigrations, JobSourceRepository } from '../src';
import { jobsApplicationAssistMigration } from '../src/migrations/009-jobs-application-assist';

/**
 * LinkedIn-assisted job application V1 slice. The migration restructures
 * `job_source` around owner-provided posting details and separate stage
 * timestamps, and the repository guards every transition on the previous
 * stage so an invalid transition changes nothing. Synthetic fixtures only.
 */
describe('jobs-application-assist migration', () => {
  it('carries legacy rows into the new shape and recovers posting details from the case payload', () => {
    const db = openDatabase(':memory:');
    try {
      // Apply everything before migration 009 (the legacy job_source schema).
      runMigrations(
        db,
        allMigrations.filter((m) => m.version < 9),
      );

      // A jobs case carrying the details the old schema kept off the source row.
      db.prepare(
        `INSERT INTO "case" (id, goal_id, domain, schema_version, state, payload, created_at, updated_at)
         VALUES ('case-1', NULL, 'jobs', 1, 'drafting', ?, '2026-12-13T00:00:00Z', '2026-12-13T00:00:00Z')`,
      ).run(
        JSON.stringify({
          role: 'backend engineer',
          location: 'Berlin',
          company: 'Acme Corp',
          postingText: 'We seek a backend engineer.',
        }),
      );
      // A legacy alert case whose payload carries the clickable source link the
      // old schema used for its pinned target (a valid HTTPS LinkedIn URL).
      db.prepare(
        `INSERT INTO "case" (id, goal_id, domain, schema_version, state, payload, created_at, updated_at)
         VALUES ('case-2', NULL, 'jobs', 1, 'drafting', ?, '2026-12-13T00:00:00Z', '2026-12-13T00:00:00Z')`,
      ).run(
        JSON.stringify({
          role: 'pm',
          location: 'Remote',
          company: 'Globex',
          postingText: 'We seek a pm.',
          sourceRef: 'https://www.linkedin.com/jobs/view/3',
        }),
      );
      // A legacy alert case whose source link is not a LinkedIn URL (must not
      // become a job_url — provenance stays with the imported message).
      db.prepare(
        `INSERT INTO "case" (id, goal_id, domain, schema_version, state, payload, created_at, updated_at)
         VALUES ('case-3', NULL, 'jobs', 1, 'drafting', ?, '2026-12-13T00:00:00Z', '2026-12-13T00:00:00Z')`,
      ).run(
        JSON.stringify({
          role: 'qa',
          location: 'Remote',
          company: 'Initech',
          postingText: 'We seek a qa.',
          sourceRef: 'alert-import-4',
        }),
      );

      // Legacy rows: prepared (with attempted_at), handed_off, confirmed, and
      // the unused 'preparing' status.
      const insert = db.prepare(
        `INSERT INTO job_source (id, kind, ref, title, role, case_id, status,
           attempted_at, handed_off_at, confirmed_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      insert.run(
        'js-1',
        'linkedin_link',
        'https://www.linkedin.com/jobs/view/1',
        'Backend Engineer',
        'backend engineer',
        'case-1',
        'prepared',
        '2026-12-13T01:00:00Z',
        null,
        null,
        '2026-12-13T00:00:00Z',
        '2026-12-13T01:00:00Z',
      );
      insert.run(
        'js-2',
        'linkedin_link',
        'https://www.linkedin.com/jobs/view/2',
        null,
        'designer',
        null,
        'handed_off',
        '2026-12-13T02:00:00Z',
        '2026-12-13T03:00:00Z',
        null,
        '2026-12-13T02:00:00Z',
        '2026-12-13T03:00:00Z',
      );
      insert.run(
        'js-3',
        'linkedin_alert',
        'alert-import-1',
        null,
        'pm',
        'case-2',
        'confirmed',
        '2026-12-13T04:00:00Z',
        '2026-12-13T05:00:00Z',
        '2026-12-13T06:00:00Z',
        '2026-12-13T04:00:00Z',
        '2026-12-13T06:00:00Z',
      );
      insert.run(
        'js-4',
        'linkedin_link',
        'https://www.linkedin.com/jobs/view/4',
        null,
        'qa',
        null,
        'preparing',
        null,
        null,
        null,
        '2026-12-13T07:00:00Z',
        '2026-12-13T07:00:00Z',
      );
      insert.run(
        'js-5',
        'linkedin_alert',
        'alert-import-4',
        null,
        'qa',
        'case-3',
        'prepared',
        '2026-12-13T08:00:00Z',
        null,
        null,
        '2026-12-13T08:00:00Z',
        '2026-12-13T08:00:00Z',
      );

      const applied = runMigrations(db, [jobsApplicationAssistMigration]);
      expect(applied).toBe(1);

      const sources = new JobSourceRepository(db);
      const withCase = sources.getById('js-1');
      expect(withCase?.company).toBe('Acme Corp');
      expect(withCase?.location).toBe('Berlin');
      expect(withCase?.postingText).toBe('We seek a backend engineer.');
      expect(withCase?.status).toBe('prepared');
      expect(withCase?.preparedAt).toBe('2026-12-13T01:00:00Z');
      expect(withCase?.confirmedAt).toBeNull();
      // A link source carries its URL in ref; job_url stays null.
      expect(withCase?.jobUrl).toBeNull();

      // Without a case payload, the title is the company fallback.
      const withoutCase = sources.getById('js-2');
      expect(withoutCase?.company).toBe('');
      expect(withoutCase?.status).toBe('handed_off');
      expect(withoutCase?.preparedAt).toBe('2026-12-13T02:00:00Z');
      expect(withoutCase?.handedOffAt).toBe('2026-12-13T03:00:00Z');

      // submitted_at is recovered from the last update on legacy confirmed rows.
      const confirmed = sources.getById('js-3');
      expect(confirmed?.status).toBe('confirmed');
      expect(confirmed?.submittedAt).toBe('2026-12-13T06:00:00Z');
      expect(confirmed?.confirmedAt).toBe('2026-12-13T06:00:00Z');
      // An alert row recovers its clickable job URL from the case payload only
      // when it is a valid HTTPS LinkedIn URL.
      expect(confirmed?.jobUrl).toBe('https://www.linkedin.com/jobs/view/3');

      // A non-LinkedIn source reference never becomes a job_url: the imported
      // message keeps its provenance separate from any pasted job URL.
      expect(sources.getById('js-5')?.jobUrl).toBeNull();

      // The unused 'preparing' status is mapped to pending_review.
      expect(sources.getById('js-4')?.status).toBe('pending_review');
    } finally {
      db.close();
    }
  });

  it('enforces the new status enum in the rebuilt table', () => {
    const db = openDatabase(':memory:');
    try {
      runMigrations(db, allMigrations);
      expect(() =>
        db
          .prepare(
            `INSERT INTO job_source (id, kind, ref, title, role, company, location, posting_text, status, created_at, updated_at)
             VALUES ('js-5', 'linkedin_link', 'https://www.linkedin.com/jobs/view/5', NULL, 'dev', 'X', 'Y', 'Z', 'preparing', 't', 't')`,
          )
          .run(),
      ).toThrow(/CHECK/i);
    } finally {
      db.close();
    }
  });

  it('persists the owner-pasted job URL on the source row', () => {
    const db = openDatabase(':memory:');
    try {
      runMigrations(db, allMigrations);
      const sources = new JobSourceRepository(db);

      const link = sources.create({
        kind: 'linkedin_link',
        ref: 'https://www.linkedin.com/jobs/view/10',
        jobUrl: null,
        title: null,
        role: 'engineer',
        company: 'X',
        location: 'Y',
        postingText: 'z',
      });
      expect(link.jobUrl).toBeNull();

      const alert = sources.create({
        kind: 'linkedin_alert',
        ref: 'import-1',
        jobUrl: 'https://www.linkedin.com/jobs/view/11',
        title: null,
        role: 'engineer',
        company: 'X',
        location: 'Y',
        postingText: 'z',
      });
      expect(alert.ref).toBe('import-1');
      expect(alert.jobUrl).toBe('https://www.linkedin.com/jobs/view/11');
    } finally {
      db.close();
    }
  });
});

function makeSource(repo: JobSourceRepository): string {
  return repo.create({
    kind: 'linkedin_link',
    ref: 'https://www.linkedin.com/jobs/view/9',
    jobUrl: null,
    title: null,
    role: 'backend engineer',
    company: 'Acme Corp',
    location: 'Remote',
    postingText: 'We seek a backend engineer.',
  }).id;
}

describe('job source guarded transitions', () => {
  it('moves pending_review → prepared → handed_off → submitted_by_owner → confirmed with separate timestamps', () => {
    const db = openDatabase(':memory:');
    try {
      runMigrations(db, allMigrations);
      const sources = new JobSourceRepository(db);
      const id = makeSource(sources);

      const prepared = sources.markPrepared(id);
      expect(prepared?.status).toBe('prepared');
      expect(prepared?.preparedAt).not.toBeNull();
      expect(prepared?.confirmedAt).toBeNull();

      const handedOff = sources.markHandedOff(id);
      expect(handedOff?.status).toBe('handed_off');
      expect(handedOff?.handedOffAt).not.toBeNull();
      expect(handedOff?.confirmedAt).toBeNull();

      const submitted = sources.markSubmittedByOwner(id);
      expect(submitted?.status).toBe('submitted_by_owner');
      expect(submitted?.submittedAt).not.toBeNull();
      expect(submitted?.confirmedAt).toBeNull();

      const confirmed = sources.markConfirmed(id);
      expect(confirmed?.status).toBe('confirmed');
      expect(confirmed?.confirmedAt).not.toBeNull();
    } finally {
      db.close();
    }
  });

  it('rejects every invalid transition by leaving the row unchanged', () => {
    const db = openDatabase(':memory:');
    try {
      runMigrations(db, allMigrations);
      const sources = new JobSourceRepository(db);
      const id = makeSource(sources);

      // handed_off is not valid from pending_review.
      expect(sources.markHandedOff(id)).toBeNull();
      // submitted_by_owner is not valid from pending_review.
      expect(sources.markSubmittedByOwner(id)).toBeNull();
      // confirm is not valid from pending_review (or ever from handed_off).
      expect(sources.markConfirmed(id)).toBeNull();

      expect(sources.markPrepared(id)?.status).toBe('prepared');
      // confirm can never jump straight past the owner-reported submission.
      expect(sources.markConfirmed(id)).toBeNull();
      // A second prepare is not valid from prepared.
      expect(sources.markPrepared(id)).toBeNull();

      expect(sources.markHandedOff(id)?.status).toBe('handed_off');
      // Confirm directly after handoff is invalid (submitted_by_owner required).
      expect(sources.markConfirmed(id)).toBeNull();
      // A second handoff is invalid.
      expect(sources.markHandedOff(id)).toBeNull();

      expect(sources.markSubmittedByOwner(id)?.status).toBe('submitted_by_owner');
      // A second submitted report is invalid.
      expect(sources.markSubmittedByOwner(id)).toBeNull();

      expect(sources.markConfirmed(id)?.status).toBe('confirmed');
      // Abandon is invalid once the owner submitted/confirmed.
      expect(sources.markAbandoned(id)).toBeNull();
      // Confirm again is invalid.
      expect(sources.markConfirmed(id)).toBeNull();
    } finally {
      db.close();
    }
  });

  it('abandons only from pending_review, prepared, or handed_off', () => {
    const db = openDatabase(':memory:');
    try {
      runMigrations(db, allMigrations);
      const sources = new JobSourceRepository(db);

      const fromPending = makeSource(sources);
      expect(sources.markAbandoned(fromPending)?.status).toBe('abandoned');
      expect(sources.getById(fromPending)?.abandonedAt).not.toBeNull();

      const fromPrepared = makeSource(sources);
      sources.markPrepared(fromPrepared);
      expect(sources.markAbandoned(fromPrepared)?.status).toBe('abandoned');

      const fromHandedOff = makeSource(sources);
      sources.markPrepared(fromHandedOff);
      sources.markHandedOff(fromHandedOff);
      expect(sources.markAbandoned(fromHandedOff)?.status).toBe('abandoned');
    } finally {
      db.close();
    }
  });
});
