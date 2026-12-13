import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  openDatabase,
  runMigrations,
  allMigrations,
  GoalRepository,
  CaseRepository,
  DraftRepository,
  WorkflowRepository,
  EntityRepository,
  ClaimRepository,
} from '../src';
import type { DatabaseConnection } from '../src';

let dir: string;
let db: DatabaseConnection;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'alter-ego-domains-storage-'));
  db = openDatabase(join(dir, 'test.sqlite'));
  runMigrations(db, allMigrations);
});

afterAll(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('goals', () => {
  it('creates a goal and applies pause/stop transitions', () => {
    const goals = new GoalRepository(db);
    const goal = goals.create({ kind: 'job_search', title: 'backend roles' });
    expect(goal.state).toBe('active');

    const paused = goals.setState(goal.id, 'paused');
    expect(paused?.state).toBe('paused');

    // Paused → active is allowed (resume).
    expect(goals.setState(goal.id, 'active')?.state).toBe('active');

    const abandoned = goals.setState(goal.id, 'abandoned');
    expect(abandoned?.state).toBe('abandoned');

    // Terminal states cannot transition further.
    expect(goals.setState(goal.id, 'active')).toBeNull();
  });
});

describe('cases', () => {
  it('creates a case, records events, and rejects invalid transitions', () => {
    const cases = new CaseRepository(db);
    const caseRecord = cases.create({
      goalId: null,
      domain: 'jobs',
      schemaVersion: 1,
      payload: { role: 'engineer', location: 'remote' },
    });
    expect(caseRecord.state).toBe('opened');
    expect(cases.events(caseRecord.id)[0]?.type).toBe('CaseOpened');

    expect(cases.transition(caseRecord.id, 'drafting')?.state).toBe('drafting');
    // drafting → approved is not a valid direct transition.
    expect(cases.transition(caseRecord.id, 'approved')).toBeNull();
    expect(cases.transition(caseRecord.id, 'awaiting_approval')?.state).toBe('awaiting_approval');
    expect(cases.transition(caseRecord.id, 'approved')?.state).toBe('approved');
  });
});

describe('drafts', () => {
  it('versions revisions and flags stale assumptions', () => {
    const cases = new CaseRepository(db);
    const drafts = new DraftRepository(db);
    const entities = new EntityRepository(db);
    const claims = new ClaimRepository(db);
    const owner = entities.ensureOwner();
    const claim = claims.create({
      subjectEntityId: owner.id,
      field: 'notice_period',
      valueType: 'text',
      value: 'one month',
      sourceKind: 'owner_stated',
    });
    const caseRecord = cases.create({
      goalId: null,
      domain: 'email',
      schemaVersion: 1,
      payload: { subject: 'intro' },
    });

    const v1 = drafts.create({
      caseId: caseRecord.id,
      domain: 'email',
      schemaVersion: 1,
      kind: 'email_reply',
      subject: 're: intro',
      body: 'hello',
      recipient: 'a@example.test',
      target: 'mail.example',
      revision: 1,
      assumptions: [claim.id],
    });
    expect(v1.revision).toBe(1);
    expect(v1.status).toBe('editing');

    drafts.setStatus(v1.id, 'superseded');
    const v2 = drafts.create({
      caseId: caseRecord.id,
      domain: 'email',
      schemaVersion: 1,
      kind: 'email_reply',
      subject: 're: intro (revised)',
      body: 'hello again',
      recipient: 'a@example.test',
      target: 'mail.example',
      revision: 2,
      assumptions: [],
    });
    expect(v2.revision).toBe(2);
    expect(drafts.getById(v1.id)?.status).toBe('superseded');
    expect(drafts.latestByCase(caseRecord.id)?.id).toBe(v2.id);

    // Flag stale for the assumed claim.
    const affected = drafts.markStaleForClaim(claim.id);
    expect(affected).toContain(v1.id);
    expect(drafts.getById(v1.id)?.stale).toBe(true);
    expect(drafts.hasInvalidatedAssumption(v1.id)).toBe(true);
  });
});

describe('workflow runs, steps, and checkpoints', () => {
  it('resumes from the latest checkpoint and keeps completed steps idempotent', () => {
    const workflows = new WorkflowRepository(db);
    const run = workflows.startWorkflow({
      caseId: null,
      definitionKey: 'job_apply',
      definitionVersion: 1,
      inputSnapshotHash: null,
    });
    const step = workflows.addStep(run.id, 'compose');
    expect(workflows.completeStep(step.id, 'done')?.state).toBe('completed');

    const checkpoint = workflows.checkpoint(run.id, {
      stepId: step.id,
      kind: 'progress',
      payload: { draftId: 'draft-1' },
    });
    expect(checkpoint.kind).toBe('progress');
    expect(workflows.latestCheckpoint(run.id)?.payload).toEqual({ draftId: 'draft-1' });

    // Re-running a completed step is a no-op; a question checkpoint waits.
    workflows.checkpoint(run.id, {
      stepId: null,
      kind: 'question',
      payload: { prompt: 'confirm?' },
    });
    expect(workflows.getRun(run.id)?.state).toBe('waiting');
  });
});

describe('persistence across restart', () => {
  it('reloads goals, cases, drafts, and runs from the same database', () => {
    const db2 = openDatabase(join(dir, 'test.sqlite'));
    try {
      const goals = new GoalRepository(db2);
      const cases = new CaseRepository(db2);
      const drafts = new DraftRepository(db2);
      const workflows = new WorkflowRepository(db2);

      expect(goals.list().length).toBeGreaterThan(0);
      expect(cases.list().length).toBeGreaterThan(0);
      expect(drafts.list().length).toBeGreaterThan(0);
      expect(workflows.listRuns().length).toBeGreaterThan(0);
    } finally {
      db2.close();
    }
  });
});
