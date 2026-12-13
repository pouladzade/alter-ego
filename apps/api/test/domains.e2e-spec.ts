import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import type { Draft, Goal, WorkflowCheckpoint } from '@alter-ego/shared';
import { ActionRepository, WorkflowRepository } from '@alter-ego/storage';
import { AppModule } from '../src/app.module';
import { AuthorityService } from '../src/authority/authority.service';
import { DomainsService } from '../src/domains/domains.service';
import { ConversationsService } from '../src/conversations/conversations.service';
import { PROVIDER_ADAPTER } from '../src/provider/provider.service';
import { FakeProviderAdapter } from './fake-provider';
import type { AuthorizationContext } from '../src/authorization/authorization-context';
import { setupOwner } from './auth.helpers';

const OWNER_CTX: AuthorizationContext = {
  principal: 'owner',
  purpose: 'test',
  grantee: { kind: 'owner', id: 'owner' },
};

let app: INestApplication;
let server: Server;
let origin: string;
let domains: DomainsService;
let conversations: ConversationsService;
let authority: AuthorityService;
let actions: ActionRepository;
let workflows: WorkflowRepository;

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'alter-ego-domains-'));
  process.env.ALTER_EGO_DATA_DIR = dir;

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PROVIDER_ADAPTER)
    .useValue(new FakeProviderAdapter({ availability: 'unavailable', reason: 'test' }))
    .compile();
  app = moduleRef.createNestApplication();
  app.setGlobalPrefix('api');
  await app.listen(0, '127.0.0.1');
  server = app.getHttpServer() as Server;
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  domains = app.get(DomainsService);
  conversations = app.get(ConversationsService);
  authority = app.get(AuthorityService);
  actions = app.get(ActionRepository);
  workflows = app.get(WorkflowRepository);
});

afterAll(async () => {
  await app.close();
  if (process.env.ALTER_EGO_DATA_DIR) {
    rmSync(process.env.ALTER_EGO_DATA_DIR, { recursive: true, force: true });
  }
  delete process.env.ALTER_EGO_DATA_DIR;
});

/** Runs the full compose → submit → approve path and returns the approved draft. */
function composeAndApprove(input: { subject: string; body: string; recipient: string }): {
  draft: Draft;
  caseId: string;
} {
  const caseRecord = domains.createCase(OWNER_CTX, {
    domain: 'jobs',
    payload: { role: 'engineer', location: 'remote' },
  });
  const draft = domains.createDraft(OWNER_CTX, caseRecord.id, {
    kind: 'job_application',
    subject: input.subject,
    body: input.body,
    recipient: input.recipient,
    target: 'portal.example',
  });
  const submitted = domains.submitDraftForApproval(OWNER_CTX, draft.id);
  const approval = authority.listApprovals(OWNER_CTX).find((a) => a.id === submitted.approvalId);
  if (!approval) {
    throw new Error('approval missing');
  }
  domains.decideApproval(OWNER_CTX, approval.id, 'approved', null);
  const updated = domains.listDrafts(OWNER_CTX, caseRecord.id).find((d) => d.id === draft.id);
  if (!updated) {
    throw new Error('draft missing');
  }
  return { draft: updated, caseId: caseRecord.id };
}

describe('API auth', () => {
  it('denies unauthenticated access to domain and conversation routes', async () => {
    await request(server).get('/api/domains/cases').expect(401);
    await request(server).get('/api/conversations').expect(401);
    await request(server).get('/api/domains/activity').expect(401);
  });

  it('authenticates the owner via the setup flow and lists activity', async () => {
    const { agent } = await setupOwner(server, origin);
    await agent.get('/api/domains/activity').expect(200);
  });
});

describe('end-to-end draft/approval path', () => {
  it('completes goal → case → draft → approval with an approved draft', () => {
    const goal = domains.createGoal(OWNER_CTX, { kind: 'job_search', title: 'backend roles' });
    const caseRecord = domains.createCase(OWNER_CTX, {
      goalId: goal.id,
      domain: 'jobs',
      payload: { role: 'engineer', location: 'remote' },
    });
    const draft = domains.createDraft(OWNER_CTX, caseRecord.id, {
      kind: 'job_application',
      subject: 'application',
      body: 'cover letter',
      recipient: 'recruiter@example.test',
      target: 'portal.example',
    });
    const submitted = domains.submitDraftForApproval(OWNER_CTX, draft.id);
    const approval = authority.listApprovals(OWNER_CTX).find((a) => a.id === submitted.approvalId);
    if (!approval) {
      throw new Error('approval missing');
    }
    domains.decideApproval(OWNER_CTX, approval.id, 'approved', null);
    const updated = domains.listDrafts(OWNER_CTX, caseRecord.id).find((d) => d.id === draft.id);
    expect(updated?.status).toBe('approved');
    expect(domains.listCases(OWNER_CTX).find((c) => c.id === caseRecord.id)?.state).toBe(
      'approved',
    );
  });

  it('persists owner messages and never fabricates an agent reply', async () => {
    const conversation = conversations.createConversation(OWNER_CTX, {
      caseId: null,
      title: 'test',
    });
    const first = await conversations.sendMessage(OWNER_CTX, conversation.id, 'hello there');
    const ownerMessage = first[0];
    const reply = first[1];
    if (!ownerMessage || !reply) {
      throw new Error('expected two messages');
    }
    expect(ownerMessage.author).toBe('owner');
    expect(ownerMessage.body).toBe('hello there');
    expect(reply.author).toBe('system');
    expect(reply.body).toContain('Provider unavailable');

    const second = await conversations.sendMessage(OWNER_CTX, conversation.id, '/help');
    const helpReply = second[1];
    if (!helpReply) {
      throw new Error('expected a help reply');
    }
    expect(helpReply.author).toBe('coordinator');
  });
});

describe('draft revision invalidates approval', () => {
  it('revokes the prior approval and supersedes the prior revision', () => {
    const { draft } = composeAndApprove({
      subject: 'v1',
      body: 'first',
      recipient: 'r@example.test',
    });
    const approvalId = draft.approvalId as string;
    expect(authority.listApprovals(OWNER_CTX).find((a) => a.id === approvalId)?.decision).toBe(
      'approved',
    );

    const revised = domains.reviseDraft(OWNER_CTX, draft.id, {
      subject: 'v2',
      body: 'second',
      recipient: 'r@example.test',
      target: 'portal.example',
    });
    expect(revised.revision).toBe(2);
    expect(revised.status).toBe('editing');

    const oldApproval = authority.listApprovals(OWNER_CTX).find((a) => a.id === approvalId);
    expect(oldApproval?.revokedAt).not.toBeNull();
    expect(domains.listDrafts(OWNER_CTX).find((d) => d.id === draft.id)?.status).toBe('superseded');
  });
});

describe('goal pause/stop and case transitions', () => {
  it('pauses, resumes, and stops a goal', () => {
    const goal: Goal = domains.createGoal(OWNER_CTX, { kind: 'email', title: 'mail follow-ups' });
    expect(domains.setGoalState(OWNER_CTX, goal.id, { state: 'paused' }).state).toBe('paused');
    expect(domains.setGoalState(OWNER_CTX, goal.id, { state: 'active' }).state).toBe('active');
    expect(domains.setGoalState(OWNER_CTX, goal.id, { state: 'abandoned' }).state).toBe(
      'abandoned',
    );
    expect(() => domains.setGoalState(OWNER_CTX, goal.id, { state: 'active' })).toThrow(
      expect.objectContaining({ code: 'VALIDATION' }),
    );
  });

  it('rejects an invalid case transition', () => {
    const caseRecord = domains.createCase(OWNER_CTX, {
      domain: 'email',
      payload: { subject: 'hi' },
    });
    expect(() => domains.transitionCase(OWNER_CTX, caseRecord.id, 'approved')).toThrow(
      expect.objectContaining({ code: 'VALIDATION' }),
    );
    expect(domains.transitionCase(OWNER_CTX, caseRecord.id, 'drafting').state).toBe('drafting');
  });
});

describe('workflow checkpoint resume', () => {
  it('writes a checkpoint, waits on a question, and resumes from it', () => {
    const run = domains.startRun(OWNER_CTX, {
      caseId: null,
      definitionKey: 'job_apply',
      definitionVersion: 1,
      inputSnapshotHash: null,
    });
    const step = domains.addStep(OWNER_CTX, run.id, 'compose');
    domains.completeStep(OWNER_CTX, step.id, null);

    const checkpoint = domains.checkpoint(OWNER_CTX, run.id, {
      stepId: step.id,
      kind: 'progress',
      payload: { draftId: 'draft-1' },
    });
    expect(checkpoint.kind).toBe('progress');

    domains.checkpoint(OWNER_CTX, run.id, {
      stepId: null,
      kind: 'question',
      payload: { prompt: 'confirm?' },
    });
    expect(workflows.getRun(run.id)?.state).toBe('waiting');

    const resumed = domains.resume(OWNER_CTX, run.id);
    expect(resumed.run.state).toBe('running');
    expect((resumed.checkpoint as WorkflowCheckpoint).kind).toBe('question');
  });
});

describe('unknown outcome blocks retry until reconciliation', () => {
  it('marks an in-flight action unknown and blocks dispatch until reconciled', () => {
    const { draft } = composeAndApprove({ subject: 'x', body: 'y', recipient: 'r@example.test' });
    const action = actions.list().find((a) => a.id === draft.actionId);
    if (!action) {
      throw new Error('action missing');
    }
    actions.transition(action.id, ['Approved'], 'Dispatching');

    const unknown = authority.markOutcomeUnknown(action.id, 'timeout after send');
    expect(unknown.state).toBe('OutcomeUnknown');

    expect(() => authority.dispatch(action.id, 'y', 'stale-token')).toThrow(
      expect.objectContaining({ code: 'VALIDATION' }),
    );

    const reconciled = authority.reconcile(action.id, 'confirmed_failure', 'sent folder empty');
    expect(reconciled.state).toBe('ConfirmedFailure');
  });
});
