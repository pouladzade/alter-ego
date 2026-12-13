import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Action, AuditEntry, Grant } from '@alter-ego/shared';
import { EntityRepository, WorkflowRepository } from '@alter-ego/storage';
import { AppModule } from '../src/app.module';
import { AuthorityService } from '../src/authority/authority.service';
import { KnowledgeService } from '../src/knowledge/knowledge.service';
import type { AuthorizationContext } from '../src/authorization/authorization-context';

const OWNER_CTX: AuthorizationContext = {
  principal: 'owner',
  purpose: 'test',
  grantee: { kind: 'owner', id: 'owner' },
};

let app: INestApplication;
let authority: AuthorityService;
let workflows: WorkflowRepository;

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'alter-ego-authz-'));
  process.env.ALTER_EGO_DATA_DIR = dir;

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication();
  app.setGlobalPrefix('api');
  await app.init();
  authority = app.get(AuthorityService);
  workflows = app.get(WorkflowRepository);
});

afterAll(async () => {
  await app.close();
  if (process.env.ALTER_EGO_DATA_DIR) {
    rmSync(process.env.ALTER_EGO_DATA_DIR, { recursive: true, force: true });
  }
  delete process.env.ALTER_EGO_DATA_DIR;
});

describe('grant evaluation (deny-by-default)', () => {
  it('denies all four permissions without a grant, then allows after granting', () => {
    const grantee = { kind: 'run' as const, id: 'run-eval' };

    expect(authority.evaluateRead(grantee, 'document', 'doc-1', 'test').allowed).toBe(false);
    expect(authority.evaluateProcess(grantee, 'document', 'doc-1', 'test').allowed).toBe(false);
    expect(authority.evaluateDisclose(grantee, 'document', 'doc-1', 'test').allowed).toBe(false);
    expect(authority.evaluateAct(grantee, 'account', 'acct-1', 'test').allowed).toBe(false);

    const grant = authority.createGrant(OWNER_CTX, {
      granteeKind: 'run',
      granteeId: 'run-eval',
      perm: 'read',
      resourceKind: 'document',
      resourceId: 'doc-1',
      purpose: 'test',
    });

    expect(authority.evaluateRead(grantee, 'document', 'doc-1', 'test').allowed).toBe(true);
    // A read grant does not authorize process/disclose/act.
    expect(authority.evaluateProcess(grantee, 'document', 'doc-1', 'test').allowed).toBe(false);
    expect(authority.evaluateDisclose(grantee, 'document', 'doc-1', 'test').allowed).toBe(false);
    expect(authority.evaluateAct(grantee, 'account', 'acct-1', 'test').allowed).toBe(false);

    expect(grant.perm).toBe('read');
  });

  it('denies after revocation and after expiry', () => {
    const grantee = { kind: 'run' as const, id: 'run-revoke' };
    const grant = authority.createGrant(OWNER_CTX, {
      granteeKind: 'run',
      granteeId: 'run-revoke',
      perm: 'act',
      resourceKind: 'account',
      resourceId: 'acct-1',
      purpose: 'test',
    });
    expect(authority.evaluateAct(grantee, 'account', 'acct-1', 'test').allowed).toBe(true);

    authority.revokeGrant(OWNER_CTX, grant.id, 'revoked by test');
    expect(authority.evaluateAct(grantee, 'account', 'acct-1', 'test').allowed).toBe(false);

    const expired = authority.createGrant(OWNER_CTX, {
      granteeKind: 'run',
      granteeId: 'run-revoke',
      perm: 'act',
      resourceKind: 'account',
      resourceId: 'acct-1',
      purpose: 'test',
      validUntil: '2000-01-01T00:00:00.000Z',
    });
    expect(expired.validUntil).toBe('2000-01-01T00:00:00.000Z');
    expect(authority.evaluateAct(grantee, 'account', 'acct-1', 'test').allowed).toBe(false);
  });
});

describe('approval and dispatch flow', () => {
  function prepareApprovedAction(payload: string): {
    action: Action;
    runId: string;
    lease: { fencingToken: string };
    grant: Grant;
  } {
    const run = workflows.startRun(null);
    const target = 'portal.example';
    const grant = authority.createGrant(OWNER_CTX, {
      granteeKind: 'run',
      granteeId: run.id,
      perm: 'act',
      resourceKind: 'account',
      resourceId: target,
      purpose: 'test dispatch',
    });
    const action = authority.prepareAction(OWNER_CTX, {
      runId: run.id,
      recipient: 'recruiter@example.test',
      target,
      payload,
      version: '1',
      purpose: 'test',
    });
    const approval = authority.submitApproval(OWNER_CTX, {
      actionId: action.id,
      recipient: 'recruiter@example.test',
      target,
      payload,
      version: '1',
      purpose: 'test',
      validUntil: null,
    });
    authority.decideApproval(OWNER_CTX, approval.id, 'approved', null);
    const lease = workflows.acquireLease(
      run.id,
      'owner',
      new Date(Date.now() + 60_000).toISOString(),
    );
    const updated = authority.listActions(OWNER_CTX).find((a) => a.id === action.id);
    if (!updated) {
      throw new Error('action missing');
    }
    return { action: updated, runId: run.id, lease, grant };
  }

  it('rejects a payload that changed after approval (APPROVAL_MISMATCH)', () => {
    const { action, lease } = prepareApprovedAction('payload-v1');
    expect(() => authority.dispatch(action.id, 'payload-changed', lease.fencingToken)).toThrow(
      expect.objectContaining({ code: 'APPROVAL_MISMATCH' }),
    );
  });

  it('blocks dispatch with a revoked grant (STALE_GRANT)', () => {
    const { action, lease, grant } = prepareApprovedAction('payload-v2');
    authority.revokeGrant(OWNER_CTX, grant.id, 'revoked');
    expect(() => authority.dispatch(action.id, 'payload-v2', lease.fencingToken)).toThrow(
      expect.objectContaining({ code: 'STALE_GRANT' }),
    );
  });

  it('reports external dispatch as unavailable after passing all checks', () => {
    const { action, lease } = prepareApprovedAction('payload-v3');
    expect(() => authority.dispatch(action.id, 'payload-v3', lease.fencingToken)).toThrow(
      expect.objectContaining({ code: 'UNSUPPORTED_CAPABILITY' }),
    );
  });

  it('rejects invalid transitions (approve twice, submit for non-draft)', () => {
    const run = workflows.startRun(null);
    const action = authority.prepareAction(OWNER_CTX, {
      runId: run.id,
      recipient: 'r@example.test',
      target: 'portal.example',
      payload: 'p',
      version: '1',
      purpose: 'test',
    });
    const approval = authority.submitApproval(OWNER_CTX, {
      actionId: action.id,
      recipient: 'r@example.test',
      target: 'portal.example',
      payload: 'p',
      version: '1',
      purpose: 'test',
      validUntil: null,
    });
    authority.decideApproval(OWNER_CTX, approval.id, 'approved', null);
    // Second decision on an already-decided approval is rejected.
    expect(() => authority.decideApproval(OWNER_CTX, approval.id, 'rejected', null)).toThrow(
      /VALIDATION|already decided/,
    );

    // Submitting a second approval for an action that is no longer Draft fails.
    expect(() =>
      authority.submitApproval(OWNER_CTX, {
        actionId: action.id,
        recipient: 'r@example.test',
        target: 'portal.example',
        payload: 'p',
        version: '1',
        purpose: 'test',
        validUntil: null,
      }),
    ).toThrow(/VALIDATION|Draft/);
  });

  it('invalidates a draft assumption when its claim is superseded', () => {
    const entities = app.get(EntityRepository);
    const knowledge = app.get(KnowledgeService);
    const owner = entities.ensureOwner();
    const claim = knowledge.createClaim(OWNER_CTX, {
      subjectEntityId: owner.id,
      field: 'salary',
      valueType: 'money',
      value: '60000:EUR',
      sourceKind: 'owner_stated',
    });

    const run = workflows.startRun(null);
    const action = authority.prepareAction(OWNER_CTX, {
      runId: run.id,
      recipient: 'r@example.test',
      target: 'portal.example',
      payload: 'draft payload',
      version: '1',
      purpose: 'test',
    });
    authority.addClaimDependency(OWNER_CTX, action.id, claim.id);

    // Supersede the claim, invalidating the draft's assumption.
    knowledge.supersedeClaim(OWNER_CTX, claim.id, {
      value: '65000:EUR',
      valueType: 'money',
      sourceKind: 'owner_stated',
    });

    const approval = authority.submitApproval(OWNER_CTX, {
      actionId: action.id,
      recipient: 'r@example.test',
      target: 'portal.example',
      payload: 'draft payload',
      version: '1',
      purpose: 'test',
      validUntil: null,
    });
    // Approval fails because the draft relied on a now-superseded claim.
    expect(() => authority.decideApproval(OWNER_CTX, approval.id, 'approved', null)).toThrow(
      /APPROVAL_MISMATCH|invalidated/,
    );
  });

  it('writes audit entries for every authority decision', () => {
    const before = authority.listAudit(OWNER_CTX, 1000).length;
    authority.evaluateRead({ kind: 'run', id: 'audit-run' }, 'document', 'doc-1', 'audit test');
    const after = authority.listAudit(OWNER_CTX, 1000);
    expect(after.length).toBeGreaterThan(before);
    const entry = after[0] as AuditEntry;
    expect(entry.action).toBe('evaluate.read');
    expect(entry.decision).toBe('deny');
  });
});
