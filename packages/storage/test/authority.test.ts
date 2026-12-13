import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  openDatabase,
  runMigrations,
  allMigrations,
  GrantRepository,
  ApprovalRepository,
  AuditRepository,
  ActionRepository,
  WorkflowRepository,
} from '../src';
import type { DatabaseConnection } from '../src';

let db: DatabaseConnection;
let dir: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'alter-ego-authority-storage-'));
  db = openDatabase(join(dir, 'test.sqlite'));
  runMigrations(db, allMigrations);
});

afterAll(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('authority schema and repositories', () => {
  it('stores grants and revokes them', () => {
    const grants = new GrantRepository(db);
    const grant = grants.create({
      granteeKind: 'run',
      granteeId: 'run-1',
      perm: 'read',
      resourceKind: 'document',
      resourceId: 'doc-1',
      purpose: 'test',
    });
    expect(grants.listActive('run', 'run-1', 'read', 'document', 'doc-1')).toHaveLength(1);

    const revoked = grants.revoke(grant.id, 'done');
    expect(revoked?.revokedAt).not.toBeNull();
    expect(grants.listActive('run', 'run-1', 'read', 'document', 'doc-1')).toHaveLength(0);
  });

  it('pins an exact approval snapshot and records decisions', () => {
    const approvals = new ApprovalRepository(db);
    const approval = approvals.createWithSnapshot({
      actionId: 'action-1',
      runId: 'run-1',
      caseId: null,
      payloadHash: 'a'.repeat(64),
      recipient: 'r@example.test',
      target: 'portal.example',
      version: '1',
      fingerprint: 'f'.repeat(64),
      validUntil: null,
    });
    expect(approval.snapshot.payloadHash).toBe('a'.repeat(64));
    const decided = approvals.decide(approval.id, 'approved', null);
    expect(decided?.decision).toBe('approved');
  });

  it('records audit entries append-only', () => {
    const audit = new AuditRepository(db);
    const before = audit.list(1000).length;
    audit.record({
      actor: 'owner',
      action: 'evaluate.read',
      decision: 'deny',
      targetType: 'document',
      targetId: 'doc-1',
      reason: 'no grant',
    });
    expect(audit.list(1000).length).toBe(before + 1);
  });

  it('transitions actions transactionally and flags invalidated dependencies', () => {
    const actions = new ActionRepository(db);
    const workflows = new WorkflowRepository(db);
    const run = workflows.startRun(null);
    const action = actions.create({
      runId: run.id,
      idempotencyKey: 'key-1',
      payloadHash: 'b'.repeat(64),
      recipient: 'r@example.test',
      target: 'portal.example',
      version: '1',
      caseId: null,
      draftId: null,
    });
    expect(action.state).toBe('Draft');
    // Invalid transition is rejected.
    expect(actions.transition(action.id, ['PendingApproval'], 'Approved')).toBeNull();
    // Valid transition succeeds.
    const pending = actions.transition(action.id, ['Draft'], 'PendingApproval');
    expect(pending?.state).toBe('PendingApproval');
    expect(actions.hasInvalidatedDependency(action.id)).toBe(false);
  });
});
