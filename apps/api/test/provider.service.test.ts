import { describe, it, expect } from 'vitest';
import {
  openDatabase,
  runMigrations,
  allMigrations,
  ActionRepository,
  ApprovalRepository,
  AuditRepository,
  CaseRepository,
  ClaimRepository,
  ConversationRepository,
  DraftRepository,
  EntityRepository,
  GrantRepository,
  ProviderRepository,
  WorkflowRepository,
} from '@alter-ego/storage';
import { AuthorityService } from '../src/authority/authority.service';
import type { AuthorizationContext } from '../src/authorization/authorization-context';
import { ProviderService } from '../src/provider/provider.service';
import { FakeProviderAdapter } from './fake-provider';

const OWNER_CTX: AuthorizationContext = {
  principal: 'owner',
  purpose: 'test',
  grantee: { kind: 'owner', id: 'owner' },
};

interface Fixture {
  service: ProviderService;
  cases: CaseRepository;
  claims: ClaimRepository;
  entities: EntityRepository;
  grants: GrantRepository;
  drafts: DraftRepository;
}

function makeFixture(adapter: FakeProviderAdapter): Fixture {
  const db = openDatabase(':memory:');
  runMigrations(db, allMigrations);
  const grants = new GrantRepository(db);
  const approvals = new ApprovalRepository(db);
  const audit = new AuditRepository(db);
  const actions = new ActionRepository(db);
  const workflows = new WorkflowRepository(db);
  const authority = new AuthorityService(grants, approvals, audit, actions, workflows);
  const runs = new ProviderRepository(db);
  const cases = new CaseRepository(db);
  const conversations = new ConversationRepository(db);
  const drafts = new DraftRepository(db);
  const claims = new ClaimRepository(db);
  const entities = new EntityRepository(db);
  const service = new ProviderService(
    runs,
    cases,
    conversations,
    drafts,
    claims,
    entities,
    audit,
    authority,
    adapter,
  );
  return { service, cases, claims, entities, grants, drafts };
}

function makeAcceptedClaim(fixture: Fixture, field: string, value: string): string {
  const owner = fixture.entities.ensureOwner();
  const claim = fixture.claims.create(
    { subjectEntityId: owner.id, field, valueType: 'text', value, sourceKind: 'owner_stated' },
    'accepted',
  );
  return claim.id;
}

function grantCaseAccess(fixture: Fixture, caseId: string, subjectId: string): void {
  for (const perm of ['read', 'process'] as const) {
    fixture.grants.create({
      granteeKind: 'case',
      granteeId: caseId,
      perm,
      resourceKind: 'subject',
      resourceId: subjectId,
      purpose: 'test',
      caseId,
    });
  }
}

describe('ProviderService', () => {
  it('creates a draft and case activity from a bounded draft run', async () => {
    const fixture = makeFixture(new FakeProviderAdapter({ availability: 'available' }));
    makeAcceptedClaim(fixture, 'name', 'Ada');
    const caseRecord = fixture.cases.create({
      goalId: null,
      domain: 'jobs',
      schemaVersion: 1,
      payload: { role: 'engineer', location: 'remote' },
    });
    grantCaseAccess(fixture, caseRecord.id, fixture.entities.ensureOwner().id);

    const { run, draft } = await fixture.service.runDraft(OWNER_CTX, caseRecord.id);

    expect(run.state).toBe('completed');
    expect(draft).not.toBeNull();
    expect(draft?.kind).toBe('job_application');
    expect(draft?.body).toContain('name: Ada');
    expect(draft?.body).toContain('case.jobs');

    const events = fixture.cases.events(caseRecord.id);
    const draftCreated = events.find((e) => e.type === 'DraftCreated');
    expect(draftCreated).toBeDefined();
    expect((draftCreated?.payload as { runId?: string }).runId).toBe(run.id);
    expect(fixture.cases.getById(caseRecord.id)?.state).toBe('drafting');
  });

  it('does not include memory without a grant (no implicit global memory)', async () => {
    const fixture = makeFixture(new FakeProviderAdapter({ availability: 'available' }));
    makeAcceptedClaim(fixture, 'secret', 'should-not-leak');
    const caseRecord = fixture.cases.create({
      goalId: null,
      domain: 'jobs',
      schemaVersion: 1,
      payload: { role: 'engineer', location: 'remote' },
    });

    const { draft } = await fixture.service.runDraft(OWNER_CTX, caseRecord.id);

    expect(draft).not.toBeNull();
    expect(draft?.body).not.toContain('should-not-leak');
    expect(draft?.body).toContain('case.jobs');
  });

  it('requires owner acceptance before a candidate claim becomes memory', async () => {
    const fixture = makeFixture(
      new FakeProviderAdapter({
        availability: 'available',
        candidateClaims: [
          {
            field: 'skills',
            value: 'typescript',
            valueType: 'text',
            sourceKind: 'inferred',
            sourceRef: null,
            proposal: 'provider proposed skills=typescript',
          },
        ],
      }),
    );
    const caseRecord = fixture.cases.create({
      goalId: null,
      domain: 'jobs',
      schemaVersion: 1,
      payload: { role: 'engineer', location: 'remote' },
    });
    const { run } = await fixture.service.runDraft(OWNER_CTX, caseRecord.id);
    expect(run.state).toBe('completed');

    const pending = fixture.service.listCandidateClaims(OWNER_CTX);
    expect(pending.length).toBe(1);
    expect(pending[0]?.state).toBe('pending');
    expect(fixture.claims.listCurrent(fixture.entities.ensureOwner().id, 'skills').length).toBe(0);

    const accepted = fixture.service.decideCandidateClaim(
      OWNER_CTX,
      pending[0]?.id ?? '',
      'accepted',
    );
    expect(accepted.state).toBe('accepted');
    expect(fixture.claims.listCurrent(fixture.entities.ensureOwner().id, 'skills').length).toBe(1);
  });

  it('records a failed run on provider failure', async () => {
    const fixture = makeFixture(
      new FakeProviderAdapter({ availability: 'available', failWith: new Error('boom') }),
    );
    const caseRecord = fixture.cases.create({
      goalId: null,
      domain: 'jobs',
      schemaVersion: 1,
      payload: { role: 'engineer', location: 'remote' },
    });
    const { run, draft } = await fixture.service.runDraft(OWNER_CTX, caseRecord.id);
    expect(run.state).toBe('failed');
    expect(run.error).toBe('boom');
    expect(draft).toBeNull();
  });

  it('records a blocked reason and no draft when isolation does not reproduce', async () => {
    const fixture = makeFixture(
      new FakeProviderAdapter({ availability: 'blocked', reason: 'isolation did not reproduce' }),
    );
    const caseRecord = fixture.cases.create({
      goalId: null,
      domain: 'jobs',
      schemaVersion: 1,
      payload: { role: 'engineer', location: 'remote' },
    });
    const { run, draft } = await fixture.service.runDraft(OWNER_CTX, caseRecord.id);
    expect(run.state).toBe('failed');
    expect(run.blockedReason).toContain('isolation');
    expect(draft).toBeNull();
  });

  it('cancels an in-flight run', async () => {
    const fixture = makeFixture(new FakeProviderAdapter({ availability: 'available', hang: true }));
    const caseRecord = fixture.cases.create({
      goalId: null,
      domain: 'jobs',
      schemaVersion: 1,
      payload: { role: 'engineer', location: 'remote' },
    });
    const pending = fixture.service.runDraft(OWNER_CTX, caseRecord.id);
    // Give the run a tick to reach the running state before cancelling.
    await new Promise((resolve) => setTimeout(resolve, 10));
    const runs = fixture.service.listRuns(OWNER_CTX);
    const running = runs.find((r) => r.state === 'running');
    expect(running).toBeDefined();
    fixture.service.cancelRun(OWNER_CTX, running?.id ?? '');
    const { run, draft } = await pending;
    expect(run.state).toBe('cancelled');
    expect(draft).toBeNull();
  });
});
