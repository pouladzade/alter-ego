import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseConnection } from '@alter-ego/storage';
import {
  ActionRepository,
  AppMetaRepository,
  CaseRepository,
  ClaimRepository,
  DraftRepository,
  EntityRepository,
  GrantRepository,
  MailConnectionRepository,
  MailDispatchRepository,
  MailImportRepository,
} from '@alter-ego/storage';
import { AppModule } from '../src/app.module';
import type { AuthorizationContext } from '../src/authorization/authorization-context';
import { AuthorityService } from '../src/authority/authority.service';
import { DomainsService } from '../src/domains/domains.service';
import { MailService, MAIL_TOKEN_CLIENT, MAIL_API_CLIENT } from '../src/integrations/mail.service';
import { JobSourceService } from '../src/integrations/jobs.service';
import type { GmailApiClient, GmailMessage } from '../src/integrations/gmail-api';
import { MailSendUnknownError } from '../src/integrations/gmail-api';
import type { MailSearchHit } from '@alter-ego/shared';
import { JOB_POSTING_TEXT_MAX, createJobSourceInputSchema } from '@alter-ego/shared';
import type { OAuthTokens, TokenClient } from '../src/integrations/gmail-oauth';
import { KEY_PROVIDER, type KeyProvider } from '../src/integrations/key-provider';
import { DATABASE } from '../src/storage/storage.module';
import { PROVIDER_ADAPTER } from '../src/provider/provider.service';
import { FakeProviderAdapter } from './fake-provider';

const OWNER_CTX: AuthorizationContext = {
  principal: 'owner',
  purpose: 'test',
  grantee: { kind: 'owner', id: 'owner' },
};

const FULL_SCOPE =
  'https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send';
const READ_ONLY_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';

class FakeTokenClient implements TokenClient {
  exchangeScope = FULL_SCOPE;
  receivedVerifier: string | null = null;
  receivedClientSecret: string | null = null;
  exchangeError: Error | null = null;

  async exchangeCode(params: {
    code: string;
    redirectUri: string;
    codeVerifier: string;
    clientSecret?: string;
  }): Promise<OAuthTokens> {
    this.receivedVerifier = params.codeVerifier;
    this.receivedClientSecret = params.clientSecret ?? null;
    if (this.exchangeError) {
      return Promise.reject(this.exchangeError);
    }
    return Promise.resolve({
      accessToken: 'ya29.fake-access-token',
      refreshToken: '1//fake-refresh-token',
      expiresInSeconds: 3600,
      scope: this.exchangeScope,
    });
  }

  refresh(): Promise<OAuthTokens> {
    return Promise.resolve({
      accessToken: 'ya29.fake-access-token',
      refreshToken: null,
      expiresInSeconds: 3600,
      scope: FULL_SCOPE,
    });
  }
}

class FakeGmailApiClient implements GmailApiClient {
  sendError: Error | null = null;
  sentLookup: { id: string } | null = null;
  lastSend: { mime: string; threadId: string | null } | null = null;
  profileEmail = 'owner@example.test';

  listMessages(): Promise<MailSearchHit[]> {
    return Promise.resolve([
      {
        id: 'msg-1',
        threadId: 'thread-1',
        subject: 'Interview',
        from: 'recruiter@example.test',
        date: '2026-12-13T00:00:00Z',
      },
    ]);
  }

  getMessage(id: string): Promise<GmailMessage> {
    return Promise.resolve({
      id,
      threadId: 'thread-1',
      rfc822MessageId: `<${id}@mail.example>`,
      subject: 'Interview',
      from: 'recruiter@example.test',
      to: null,
      date: '2026-12-13T00:00:00Z',
      body: '<p>Hello <b>there</b>&nbsp;candidate.</p>',
    });
  }

  getProfile(): Promise<{ email: string }> {
    return Promise.resolve({ email: this.profileEmail });
  }

  send(mime: string, threadId: string | null): Promise<{ id: string; threadId: string }> {
    this.lastSend = { mime, threadId };
    if (this.sendError) {
      return Promise.reject(this.sendError);
    }
    return Promise.resolve({ id: 'sent-id', threadId: threadId ?? 'sent-thread' });
  }

  searchSent(): Promise<{ id: string } | null> {
    return Promise.resolve(this.sentLookup);
  }
}

let app: INestApplication;
let dir: string;
let db: DatabaseConnection;
let tokenClient: FakeTokenClient;
let apiClient: FakeGmailApiClient;
let mail: MailService;
let domains: DomainsService;
let authority: AuthorityService;
let jobs: JobSourceService;
let connections: MailConnectionRepository;
let actions: ActionRepository;
let drafts: DraftRepository;
let grants: GrantRepository;
let dispatches: MailDispatchRepository;
let appMeta: AppMetaRepository;
let imports: MailImportRepository;
let keyProvider: KeyProvider;
let cases: CaseRepository;
let claims: ClaimRepository;
let entities: EntityRepository;
/** Mutable fake provider config so individual tests can flip availability. */
const providerConfig: {
  availability: 'available' | 'unavailable' | 'blocked';
  reason: string | null;
} = {
  availability: 'available',
  reason: null,
};
const providerAdapter = new FakeProviderAdapter(providerConfig);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'alter-ego-integrations-'));
  process.env.ALTER_EGO_DATA_DIR = dir;
  tokenClient = new FakeTokenClient();
  apiClient = new FakeGmailApiClient();

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(MAIL_TOKEN_CLIENT)
    .useValue(tokenClient)
    .overrideProvider(MAIL_API_CLIENT)
    .useValue(apiClient)
    .overrideProvider(PROVIDER_ADAPTER)
    .useValue(providerAdapter)
    .compile();

  app = moduleRef.createNestApplication();
  app.setGlobalPrefix('api');
  await app.init();

  db = app.get(DATABASE);
  mail = app.get(MailService);
  domains = app.get(DomainsService);
  authority = app.get(AuthorityService);
  jobs = app.get(JobSourceService);
  connections = app.get(MailConnectionRepository);
  actions = app.get(ActionRepository);
  drafts = app.get(DraftRepository);
  grants = app.get(GrantRepository);
  dispatches = app.get(MailDispatchRepository);
  appMeta = app.get(AppMetaRepository);
  imports = app.get(MailImportRepository);
  keyProvider = app.get(KEY_PROVIDER);
  keyProvider.setup('synthetic-test-passphrase');
  cases = app.get(CaseRepository);
  claims = app.get(ClaimRepository);
  entities = app.get(EntityRepository);
});

afterAll(async () => {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
  delete process.env.ALTER_EGO_DATA_DIR;
});

/** Configures + authorizes a connected Gmail connection (happy path). */
async function connect(): Promise<void> {
  const view = mail.configure(OWNER_CTX, 'synthetic-client-id');
  const authUrl = view.authorizationUrl;
  if (!authUrl) {
    throw new Error('missing authorization url');
  }
  const state = new URL(authUrl).searchParams.get('state');
  if (!state) {
    throw new Error('missing oauth state');
  }
  await mail.complete(OWNER_CTX, 'synthetic-auth-code', state);
}

/** Connects, imports, drafts, submits, and approves a reply. */
async function prepareApprovedReply(): Promise<{ actionId: string; draftId: string }> {
  await connect();
  await mail.importMessage(OWNER_CTX, {
    gmailMessageId: 'msg-1',
    gmailThreadId: 'thread-1',
    source: 'message',
  });
  const imported = mail.listImports(OWNER_CTX).at(-1);
  if (!imported) {
    throw new Error('import missing');
  }
  const draft = mail.draftReply(OWNER_CTX, imported.id, 'Thanks for reaching out.');
  const submitted = domains.submitDraftForApproval(OWNER_CTX, draft.id);
  const approvalId = submitted.approvalId;
  const actionId = submitted.actionId;
  if (!approvalId || !actionId) {
    throw new Error('submission missing approval/action');
  }
  domains.decideApproval(OWNER_CTX, approvalId, 'approved', null);
  return { actionId, draftId: draft.id };
}

describe('Gmail mailbox search and owner-selected import', () => {
  it('returns recognizable search hits so no raw ids need to be copied', async () => {
    await connect();
    const hits = await mail.searchMessages(OWNER_CTX, 'from:recruiter@example.test');
    expect(hits).toHaveLength(1);
    expect(hits[0]?.subject).toBe('Interview');
    expect(hits[0]?.from).toBe('recruiter@example.test');
    expect(hits[0]?.date).toBe('2026-12-13T00:00:00Z');
    expect(hits[0]?.id).toBe('msg-1');
    expect(hits[0]?.threadId).toBe('thread-1');
  });

  it('completes the full flow from a search-selected message: import → draft → approval → authorize → dispatch', async () => {
    await connect();
    const hits = await mail.searchMessages(OWNER_CTX, '');
    const hit = hits[0];
    if (!hit) {
      throw new Error('search hit missing');
    }

    // Import the message the owner selected from search results.
    await mail.importMessage(OWNER_CTX, {
      gmailMessageId: hit.id,
      gmailThreadId: hit.threadId,
      source: 'message',
    });
    const imported = mail.listImports(OWNER_CTX).at(-1);
    if (!imported) {
      throw new Error('import missing');
    }
    expect(imported.subject).toBe('Interview');
    expect(imported.provenance).toBe(`gmail:${hit.id}:${hit.threadId}`);

    // Draft → submit → exact-payload approval → authorize → dispatch.
    const draft = mail.draftReply(OWNER_CTX, imported.id, 'Hello from the search-selected flow.');
    const submitted = domains.submitDraftForApproval(OWNER_CTX, draft.id);
    if (!submitted.approvalId || !submitted.actionId) {
      throw new Error('submission missing approval/action');
    }
    domains.decideApproval(OWNER_CTX, submitted.approvalId, 'approved', null);
    mail.authorizeSend(OWNER_CTX, submitted.actionId);

    const result = await mail.dispatch(OWNER_CTX, submitted.actionId);
    expect(result.outcome).toBe('confirmed_success');
    expect(actions.getById(submitted.actionId)?.state).toBe('ConfirmedSuccess');
    expect(apiClient.lastSend?.threadId).toBe('thread-1');
  });
});

describe('Gmail OAuth scope denial', () => {
  it('rejects a connection when the consent omits the send scope', async () => {
    tokenClient.exchangeScope = READ_ONLY_SCOPE;
    const view = mail.configure(OWNER_CTX, 'synthetic-client-id');
    const authUrl = view.authorizationUrl;
    if (!authUrl) {
      throw new Error('missing authorization url');
    }
    const state = new URL(authUrl).searchParams.get('state');
    if (!state) {
      throw new Error('missing oauth state');
    }
    await expect(mail.complete(OWNER_CTX, 'synthetic-auth-code', state)).rejects.toThrow(
      expect.objectContaining({ code: 'PERMISSION_DENIED' }),
    );
    const latest = connections.list().at(-1);
    expect(latest?.status).toBe('error');
    // The authorization URL shown to the owner advertises the requested scopes.
    expect(authUrl).toContain(encodeURIComponent('https://www.googleapis.com/auth/gmail.send'));
    tokenClient.exchangeScope = FULL_SCOPE;
  });
});

describe('Gmail connection lifecycle', () => {
  it('reports connected, then revoked truthfully', async () => {
    await connect();
    const connected = mail.status(OWNER_CTX);
    expect(connected.connected).toBe(true);
    expect(connected.email).toBe('owner@example.test');
    expect(connected.scopes).toHaveLength(2);

    const revoked = mail.revoke(OWNER_CTX);
    expect(revoked.status).toBe('revoked');
    const latest = connections.list().at(-1);
    expect(latest?.refreshTokenRef).toBeNull();
    expect(mail.status(OWNER_CTX).connected).toBe(false);
  });
});

describe('Gmail dispatch authority', () => {
  it('blocks dispatch when the act grant is revoked', async () => {
    const { actionId } = await prepareApprovedReply();
    mail.authorizeSend(OWNER_CTX, actionId);
    const action = actions.getById(actionId);
    if (!action?.runId) {
      throw new Error('action run missing');
    }
    // Revoke the act grant for this action's own run (other tests may have
    // created grants for other runs).
    const actGrant = grants
      .list()
      .find((g) => g.perm === 'act' && g.granteeId === action.runId && g.revokedAt === null);
    if (!actGrant) {
      throw new Error('act grant missing');
    }
    grants.revoke(actGrant.id, 'revoked for test');
    await expect(mail.dispatch(OWNER_CTX, actionId)).rejects.toThrow(
      expect.objectContaining({ code: 'STALE_GRANT' }),
    );
  });

  it('blocks dispatch when the approval is revoked (stale approval)', async () => {
    const { actionId, draftId } = await prepareApprovedReply();
    mail.authorizeSend(OWNER_CTX, actionId);
    const approvalId = drafts.getById(draftId)?.approvalId;
    if (!approvalId) {
      throw new Error('approval missing');
    }
    authority.revokeApproval(OWNER_CTX, approvalId, 'stale approval');
    await expect(mail.dispatch(OWNER_CTX, actionId)).rejects.toThrow(
      expect.objectContaining({ code: 'STALE_GRANT' }),
    );
  });

  it('blocks dispatch when the recipient changes after approval (payload mismatch)', async () => {
    const { actionId, draftId } = await prepareApprovedReply();
    mail.authorizeSend(OWNER_CTX, actionId);
    db.prepare('UPDATE draft SET recipient = ? WHERE id = ?').run('tampered@example.test', draftId);
    await expect(mail.dispatch(OWNER_CTX, actionId)).rejects.toThrow(
      expect.objectContaining({ code: 'APPROVAL_MISMATCH' }),
    );
  });
});

describe('Gmail send, unknown outcome, and reconciliation', () => {
  it('sends successfully after approval and records a sent dispatch', async () => {
    const { actionId } = await prepareApprovedReply();
    mail.authorizeSend(OWNER_CTX, actionId);

    const result = await mail.dispatch(OWNER_CTX, actionId);
    expect(result.outcome).toBe('confirmed_success');
    expect(actions.getById(actionId)?.state).toBe('ConfirmedSuccess');
    expect(result.dispatch?.status).toBe('sent');
    expect(result.dispatch?.sentMessageId).toBe('sent-id');
    expect(result.dispatch?.rfc822MessageId).toContain('@alter-ego.local');
  });

  it('keeps an unknown outcome pending when Sent has no match (absence is not failure)', async () => {
    apiClient.sendError = new MailSendUnknownError('network timeout');
    const { actionId } = await prepareApprovedReply();
    mail.authorizeSend(OWNER_CTX, actionId);

    const result = await mail.dispatch(OWNER_CTX, actionId);
    expect(result.outcome).toBe('outcome_unknown');
    expect(actions.getById(actionId)?.state).toBe('OutcomeUnknown');
    expect(result.dispatch?.status).toBe('unknown');

    apiClient.sentLookup = null;
    const reconciled = await mail.reconcile(OWNER_CTX, actionId);
    expect(reconciled.outcome).toBe('still_unknown');
    // Absence of the rfc822msgid in Sent is not proof of failure.
    expect(actions.getById(actionId)?.state).toBe('OutcomeUnknown');
    apiClient.sendError = null;
  });

  it('reconciles an unknown outcome to success when Sent contains the rfc822msgid', async () => {
    apiClient.sendError = new MailSendUnknownError('network timeout');
    const { actionId } = await prepareApprovedReply();
    mail.authorizeSend(OWNER_CTX, actionId);

    await mail.dispatch(OWNER_CTX, actionId);
    expect(actions.getById(actionId)?.state).toBe('OutcomeUnknown');

    apiClient.sentLookup = { id: 'found-sent-id' };
    const reconciled = await mail.reconcile(OWNER_CTX, actionId);
    expect(reconciled.outcome).toBe('confirmed_success');
    expect(actions.getById(actionId)?.state).toBe('ConfirmedSuccess');
    apiClient.sendError = null;
  });

  it('never dispatches the same action twice', async () => {
    const { actionId } = await prepareApprovedReply();
    mail.authorizeSend(OWNER_CTX, actionId);

    await mail.dispatch(OWNER_CTX, actionId);
    expect(actions.getById(actionId)?.state).toBe('ConfirmedSuccess');

    await expect(mail.dispatch(OWNER_CTX, actionId)).rejects.toThrow();
    const rows = dispatches.list().filter((d) => d.actionId === actionId);
    expect(rows).toHaveLength(1);
  });
});

describe('LinkedIn-assisted job application flow', () => {
  function createLinkSource(role = 'backend engineer'): string {
    return jobs.create(OWNER_CTX, {
      kind: 'linkedin_link',
      ref: 'https://www.linkedin.com/jobs/view/123',
      title: 'Backend Engineer',
      role,
      company: 'Acme Corp',
      location: 'Remote',
      postingText: 'We seek a backend engineer with TypeScript experience.',
    }).id;
  }

  function composeReviewedDraft(sourceId: string): void {
    const source = jobs.list(OWNER_CTX).find((s) => s.id === sourceId);
    if (!source?.caseId) {
      throw new Error('source has no case');
    }
    const draft = domains.createDraft(OWNER_CTX, source.caseId, {
      kind: 'job_application',
      subject: `Application: ${source.role} at ${source.company}`,
      body: 'Hello, I am applying for this role.',
      recipient: 'owner',
      target: source.ref,
    });
    const submitted = domains.submitDraftForApproval(OWNER_CTX, draft.id);
    if (!submitted.approvalId) {
      throw new Error('submission missing approval');
    }
    domains.decideApproval(OWNER_CTX, submitted.approvalId, 'approved', null);
  }

  it('prepares real owner-provided material and walks the full staged lifecycle', () => {
    const id = createLinkSource();
    const pending = jobs.list(OWNER_CTX).find((s) => s.id === id);
    expect(pending?.status).toBe('pending_review');
    expect(pending?.postingText).toContain('TypeScript');
    expect(pending?.preparedAt).toBeNull();

    const prepared = jobs.prepare(OWNER_CTX, id);
    expect(prepared.status).toBe('prepared');
    expect(prepared.preparedAt).not.toBeNull();
    expect(prepared.handedOffAt).toBeNull();
    expect(prepared.submittedAt).toBeNull();
    expect(prepared.confirmedAt).toBeNull();
    // The case carries the owner-provided details — no placeholder payload.
    const caseRecord = cases.getById(prepared.caseId as string);
    expect(caseRecord).not.toBeNull();
    expect((caseRecord?.payload as Record<string, unknown>).postingText).toContain('TypeScript');
    expect((caseRecord?.payload as Record<string, unknown>).sourceRef).toBe(
      'https://www.linkedin.com/jobs/view/123',
    );
    // Preparation never composes a placeholder draft.
    expect(drafts.listByCase(prepared.caseId as string)).toHaveLength(0);

    // Handoff is refused until a reviewed draft exists.
    expect(() => jobs.handOff(OWNER_CTX, id)).toThrow(/reviewed application draft/);

    composeReviewedDraft(id);
    const handedOff = jobs.handOff(OWNER_CTX, id);
    expect(handedOff.status).toBe('handed_off');
    expect(handedOff.handedOffAt).not.toBeNull();
    expect(handedOff.confirmedAt).toBeNull();

    // Confirming directly after handoff is invalid: the owner must report the
    // submission first.
    expect(() => jobs.confirm(OWNER_CTX, id)).toThrow(/only owner-reported submissions/);

    const submitted = jobs.markSubmitted(OWNER_CTX, id);
    expect(submitted.status).toBe('submitted_by_owner');
    expect(submitted.submittedAt).not.toBeNull();
    expect(submitted.confirmedAt).toBeNull();

    const confirmed = jobs.confirm(OWNER_CTX, id);
    expect(confirmed.status).toBe('confirmed');
    expect(confirmed.confirmedAt).not.toBeNull();
  });

  it('rejects invalid transitions at the service boundary', () => {
    const id = createLinkSource('frontend engineer');
    jobs.prepare(OWNER_CTX, id);

    // A second prepare is invalid.
    expect(() => jobs.prepare(OWNER_CTX, id)).toThrow(/only pending_review sources/);
    // Reporting a submission before handoff is invalid.
    expect(() => jobs.markSubmitted(OWNER_CTX, id)).toThrow(/only handed_off sources/);
    // Confirming before any submission is invalid.
    expect(() => jobs.confirm(OWNER_CTX, id)).toThrow(/only owner-reported submissions/);

    composeReviewedDraft(id);
    jobs.handOff(OWNER_CTX, id);
    // A second handoff is invalid.
    expect(() => jobs.handOff(OWNER_CTX, id)).toThrow(/only prepared sources/);

    jobs.markSubmitted(OWNER_CTX, id);
    // A second submission report is invalid.
    expect(() => jobs.markSubmitted(OWNER_CTX, id)).toThrow(/only handed_off sources/);
    jobs.confirm(OWNER_CTX, id);
    // Abandon is invalid once submitted/confirmed.
    expect(() => jobs.abandon(OWNER_CTX, id)).toThrow(/cannot abandon/);

    // Abandon is valid before submission and is terminal.
    const other = createLinkSource('qa engineer');
    expect(jobs.abandon(OWNER_CTX, other).status).toBe('abandoned');
    expect(() => jobs.prepare(OWNER_CTX, other)).toThrow(/only pending_review sources/);
  });

  it('generates a tailored draft from the posting text and granted claims only', async () => {
    const id = createLinkSource();
    jobs.prepare(OWNER_CTX, id);

    const owner = entities.ensureOwner();
    const granted = claims.create(
      {
        subjectEntityId: owner.id,
        field: 'name',
        valueType: 'text',
        value: 'Ada',
        sourceKind: 'owner_stated',
      },
      'accepted',
    );
    claims.create(
      {
        subjectEntityId: owner.id,
        field: 'health',
        valueType: 'text',
        value: 'sensitive-health-value',
        sourceKind: 'owner_stated',
      },
      'accepted',
    );

    const { run, draft } = await jobs.generateDraft(OWNER_CTX, id, [granted.id]);

    expect(run.state).toBe('completed');
    expect(draft).not.toBeNull();
    expect(draft?.kind).toBe('job_application');
    // The posting text is authorized case context and reaches the draft.
    expect(draft?.body).toContain('TypeScript experience');
    // Only the granted claim is shared; the sibling claim never leaks.
    expect(draft?.body).toContain('name: Ada');
    expect(draft?.body).not.toContain('sensitive-health-value');
    // The draft pins the source link as its target for the approval snapshot.
    expect(draft?.target).toBe('https://www.linkedin.com/jobs/view/123');
    // Generate requires the source to be prepared first.
    const fresh = createLinkSource('pm');
    await expect(jobs.generateDraft(OWNER_CTX, fresh, [granted.id])).rejects.toThrow(
      /prepare it first/,
    );
  });

  it('filters each job draft run to exactly the selected claims (earlier selections are never re-disclosed)', async () => {
    const id = createLinkSource();
    jobs.prepare(OWNER_CTX, id);

    const owner = entities.ensureOwner();
    const nameClaim = claims.create(
      {
        subjectEntityId: owner.id,
        field: 'name',
        valueType: 'text',
        value: 'Ada',
        sourceKind: 'owner_stated',
      },
      'accepted',
    );
    const phoneClaim = claims.create(
      {
        subjectEntityId: owner.id,
        field: 'phone',
        valueType: 'text',
        value: 'private-phone-value',
        sourceKind: 'owner_stated',
      },
      'accepted',
    );
    const skillClaim = claims.create(
      {
        subjectEntityId: owner.id,
        field: 'skill',
        valueType: 'text',
        value: 'TypeScript',
        sourceKind: 'owner_stated',
      },
      'accepted',
    );

    // First run: the owner selects name + phone.
    const first = await jobs.generateDraft(OWNER_CTX, id, [nameClaim.id, phoneClaim.id]);
    expect(first.run.state).toBe('completed');
    expect(first.draft?.body).toContain('name: Ada');
    expect(first.draft?.body).toContain('private-phone-value');
    expect(first.draft?.body).not.toContain('skill: TypeScript');

    // Second run: the owner selects only the skill claim. The case-scoped
    // grants for name/phone persist, but the run's context must be filtered to
    // exactly the selected claims — the earlier selection never leaks again.
    const second = await jobs.generateDraft(OWNER_CTX, id, [skillClaim.id]);
    expect(second.run.state).toBe('completed');
    expect(second.draft?.body).toContain('skill: TypeScript');
    expect(second.draft?.body).not.toContain('name: Ada');
    expect(second.draft?.body).not.toContain('private-phone-value');

    // The provider request that produced the second draft carries only the
    // selected claim — proof at the disclosure boundary, not just in the draft.
    const secondCall = providerAdapter.calls.filter((c) => c.kind === 'draft').at(-1);
    expect(secondCall?.context).toContain('skill: TypeScript');
    expect(secondCall?.context).not.toContain('Ada');
    expect(secondCall?.context).not.toContain('private-phone-value');
  });

  it('blocks handoff while a newer editing revision exists, even with an older approved draft', () => {
    const id = createLinkSource('senior engineer');
    jobs.prepare(OWNER_CTX, id);
    composeReviewedDraft(id); // revision 1 is approved

    // A newer editing revision exists now.
    const source = jobs.list(OWNER_CTX).find((s) => s.id === id);
    const approved = drafts.listByCase(source?.caseId ?? '').find((d) => d.status === 'approved');
    if (!approved) {
      throw new Error('approved draft missing');
    }
    const revised = domains.reviseDraft(OWNER_CTX, approved.id, {
      subject: approved.subject,
      body: 'Edited body v2',
      recipient: approved.recipient,
      target: approved.target,
    });
    expect(revised.status).toBe('editing');

    // Handoff must refuse: the LATEST revision is not yet reviewed.
    expect(() => jobs.handOff(OWNER_CTX, id)).toThrow(/reviewed application draft/);

    // Approving the latest revision unblocks the handoff.
    const submitted = domains.submitDraftForApproval(OWNER_CTX, revised.id);
    if (!submitted.approvalId) {
      throw new Error('submission missing approval');
    }
    domains.decideApproval(OWNER_CTX, submitted.approvalId, 'approved', null);
    expect(jobs.handOff(OWNER_CTX, id).status).toBe('handed_off');
  });

  it('persists the pasted job URL for alert sources and pins it as the approved draft target', async () => {
    const conn = connections.create({ clientId: 'synthetic-client-id' });
    const imported = imports.create({
      connectionId: conn.id,
      gmailMessageId: 'alert-msg-2',
      gmailThreadId: 'alert-thread-2',
      rfc822MessageId: '<alert-msg-2@mail.example>',
      subject: 'New job alert',
      fromAddress: 'jobs-listings@linkedin.com',
      toAddress: null,
      date: null,
      body: 'a job alert',
      bodySha256: 'b'.repeat(64),
      source: 'alert',
      provenance: 'gmail:alert-msg-2:alert-thread-2',
      grantId: 'grant-2',
    });
    const id = jobs.create(OWNER_CTX, {
      kind: 'linkedin_alert',
      ref: imported.id,
      jobUrl: 'https://www.linkedin.com/jobs/view/777',
      role: 'backend engineer',
      company: 'Acme Corp',
      location: 'Remote',
      postingText: 'We seek a backend engineer with TypeScript experience.',
    }).id;
    jobs.prepare(OWNER_CTX, id);

    const source = jobs.list(OWNER_CTX).find((s) => s.id === id);
    expect(source?.jobUrl).toBe('https://www.linkedin.com/jobs/view/777');
    // The case pins the clickable job URL, not the imported-message id.
    const caseRecord = cases.getById(source?.caseId ?? '');
    expect((caseRecord?.payload as Record<string, unknown>).sourceRef).toBe(
      'https://www.linkedin.com/jobs/view/777',
    );

    // The provider-generated draft pins the job URL as its target so the
    // approved snapshot carries the clickable link.
    const { draft } = await jobs.generateDraft(OWNER_CTX, id, []);
    expect(draft?.target).toBe('https://www.linkedin.com/jobs/view/777');
  });

  it('bounds pasted posting text at the API schema', () => {
    const base = {
      kind: 'linkedin_link' as const,
      ref: 'https://www.linkedin.com/jobs/view/1',
      role: 'engineer',
      company: 'X',
      location: 'Y',
    };
    const atBound = createJobSourceInputSchema.safeParse({
      ...base,
      postingText: 'x'.repeat(JOB_POSTING_TEXT_MAX),
    });
    expect(atBound.success).toBe(true);
    const overBound = createJobSourceInputSchema.safeParse({
      ...base,
      postingText: 'x'.repeat(JOB_POSTING_TEXT_MAX + 1),
    });
    expect(overBound.success).toBe(false);
  });

  it('shows a truthful blocked provider status and still allows a manual draft', async () => {
    providerConfig.availability = 'unavailable';
    providerConfig.reason = 'no supported adapter runtime';
    try {
      const id = createLinkSource('designer');
      jobs.prepare(OWNER_CTX, id);

      const { run, draft } = await jobs.generateDraft(OWNER_CTX, id, []);
      expect(draft).toBeNull();
      expect(run.state).toBe('failed');
      expect(run.blockedReason).toContain('no supported adapter runtime');

      // The owner can still compose a manual draft through the domain flow.
      composeReviewedDraft(id);
      const source = jobs.list(OWNER_CTX).find((s) => s.id === id);
      const manualDrafts = drafts.listByCase(source?.caseId ?? '');
      expect(manualDrafts.length).toBe(1);
      expect(manualDrafts[0]?.status).toBe('approved');
      expect(jobs.handOff(OWNER_CTX, id).status).toBe('handed_off');
    } finally {
      providerConfig.availability = 'available';
      providerConfig.reason = null;
    }
  });

  it('accepts a LinkedIn job alert referencing an imported message and rejects others', () => {
    const conn = connections.create({ clientId: 'synthetic-client-id' });
    const imported = imports.create({
      connectionId: conn.id,
      gmailMessageId: 'alert-msg-1',
      gmailThreadId: 'alert-thread-1',
      rfc822MessageId: '<alert-msg-1@mail.example>',
      subject: 'New job alert',
      fromAddress: 'jobs-listings@linkedin.com',
      toAddress: null,
      date: null,
      body: 'a job alert',
      bodySha256: 'a'.repeat(64),
      source: 'alert',
      provenance: 'gmail:alert-msg-1:alert-thread-1',
      grantId: 'grant-1',
    });

    const alert = jobs.create(OWNER_CTX, {
      kind: 'linkedin_alert',
      ref: imported.id,
      jobUrl: 'https://www.linkedin.com/jobs/view/999',
      role: 'frontend engineer',
      company: 'Acme Corp',
      location: 'Berlin',
      postingText: 'We seek a frontend engineer.',
    });
    expect(alert.status).toBe('pending_review');
    // The imported-alert provenance stays separate from the pasted job URL.
    expect(alert.ref).toBe(imported.id);
    expect(alert.jobUrl).toBe('https://www.linkedin.com/jobs/view/999');

    // A non-existent import reference is rejected (provenance validation).
    expect(() =>
      jobs.create(OWNER_CTX, {
        kind: 'linkedin_alert',
        ref: 'does-not-exist',
        jobUrl: 'https://www.linkedin.com/jobs/view/999',
        role: 'engineer',
        company: 'X',
        location: 'Y',
        postingText: 'z',
      }),
    ).toThrow(expect.objectContaining({ code: 'VALIDATION' }));

    // An alert source without the owner-pasted job URL is rejected: the
    // imported-message id alone gives no clickable link at handoff.
    expect(() =>
      jobs.create(OWNER_CTX, {
        kind: 'linkedin_alert',
        ref: imported.id,
        role: 'engineer',
        company: 'X',
        location: 'Y',
        postingText: 'z',
      }),
    ).toThrow(/LinkedIn job URL/);

    // A pasted job URL that is not an https:// linkedin.com URL is rejected.
    expect(() =>
      jobs.create(OWNER_CTX, {
        kind: 'linkedin_alert',
        ref: imported.id,
        jobUrl: 'https://evil.example/jobs/1',
        role: 'engineer',
        company: 'X',
        location: 'Y',
        postingText: 'z',
      }),
    ).toThrow(expect.objectContaining({ code: 'VALIDATION' }));

    // A non-LinkedIn link is rejected.
    expect(() =>
      jobs.create(OWNER_CTX, {
        kind: 'linkedin_link',
        ref: 'https://evil.example/jobs/1',
        role: 'engineer',
        company: 'X',
        location: 'Y',
        postingText: 'z',
      }),
    ).toThrow(expect.objectContaining({ code: 'VALIDATION' }));

    // A plain-HTTP LinkedIn URL is rejected (HTTPS is required).
    expect(() =>
      jobs.create(OWNER_CTX, {
        kind: 'linkedin_link',
        ref: 'http://www.linkedin.com/jobs/view/123',
        role: 'engineer',
        company: 'X',
        location: 'Y',
        postingText: 'z',
      }),
    ).toThrow(expect.objectContaining({ code: 'VALIDATION' }));
  });
});

describe('Gmail OAuth PKCE and state', () => {
  it('includes a code challenge and method in the authorization URL', () => {
    const view = mail.configure(OWNER_CTX, 'synthetic-client-id');
    const authUrl = view.authorizationUrl;
    expect(authUrl).not.toBeNull();
    const parsed = new URL(authUrl as string);
    expect(parsed.searchParams.get('code_challenge')).toBeTruthy();
    expect(parsed.searchParams.get('code_challenge_method')).toBe('S256');
  });

  it('rejects a forged state', async () => {
    mail.configure(OWNER_CTX, 'synthetic-client-id');
    await expect(mail.complete(OWNER_CTX, 'synthetic-auth-code', 'forged-state')).rejects.toThrow(
      expect.objectContaining({ code: 'VALIDATION' }),
    );
  });

  it('rejects a replayed state (state is one-time)', async () => {
    const view = mail.configure(OWNER_CTX, 'synthetic-client-id');
    const state = new URL(view.authorizationUrl as string).searchParams.get('state') as string;
    await mail.complete(OWNER_CTX, 'synthetic-auth-code', state);
    // A second completion with the same state must fail (state already consumed).
    await expect(mail.complete(OWNER_CTX, 'synthetic-auth-code', state)).rejects.toThrow();
  });

  it('rejects an expired state', async () => {
    mail.configure(OWNER_CTX, 'synthetic-client-id');
    const connection = connections.list().at(-1);
    expect(connection).toBeTruthy();
    // Force the pending state to be already expired.
    const key = `gmail_oauth_state:${(connection as { id: string }).id}`;
    const raw = appMeta.get(key);
    expect(raw).toBeTruthy();
    const pending = JSON.parse(raw as string) as {
      state: string;
      verifier: string;
      challenge: string;
      expiresAt: number;
    };
    appMeta.set(key, JSON.stringify({ ...pending, expiresAt: Date.now() - 1000 }));
    await expect(mail.complete(OWNER_CTX, 'synthetic-auth-code', pending.state)).rejects.toThrow(
      expect.objectContaining({ code: 'VALIDATION' }),
    );
  });

  it('passes the PKCE verifier and optional client secret to the token exchange', async () => {
    const view = mail.configure(OWNER_CTX, 'synthetic-client-id', 'synthetic-client-secret');
    const state = new URL(view.authorizationUrl as string).searchParams.get('state') as string;
    await mail.complete(OWNER_CTX, 'synthetic-auth-code', state);
    expect(tokenClient.receivedVerifier).toBeTruthy();
    expect((tokenClient.receivedVerifier as string).length).toBeGreaterThanOrEqual(43);
    expect(tokenClient.receivedClientSecret).toBe('synthetic-client-secret');
  });
});

describe('Gmail threading and header safety', () => {
  it('binds the reply to the imported thread and preserves In-Reply-To/References', async () => {
    const { actionId } = await prepareApprovedReply();
    mail.authorizeSend(OWNER_CTX, actionId);
    await mail.dispatch(OWNER_CTX, actionId);

    expect(apiClient.lastSend).not.toBeNull();
    const sent = apiClient.lastSend as { mime: string; threadId: string | null };
    expect(sent.threadId).toBe('thread-1');
    expect(sent.mime).toContain('In-Reply-To: <msg-1@mail.example>');
    expect(sent.mime).toContain('References: <msg-1@mail.example>');
    // The untrusted X-Thread-Id header is never emitted.
    expect(sent.mime).not.toContain('X-Thread-Id');
  });

  it('blocks dispatch when the thread binding changed after approval', async () => {
    const { actionId, draftId } = await prepareApprovedReply();
    mail.authorizeSend(OWNER_CTX, actionId);
    // Tamper with the case payload's thread after approval.
    const draft = drafts.getById(draftId);
    if (!draft) {
      throw new Error('draft missing');
    }
    db.prepare('UPDATE "case" SET payload = ? WHERE id = ?').run(
      JSON.stringify({
        subject: 'Interview',
        threadRef: 'tampered-thread',
        messageId: '<msg-1@mail.example>',
      }),
      draft.caseId,
    );
    await expect(mail.dispatch(OWNER_CTX, actionId)).rejects.toThrow(
      expect.objectContaining({ code: 'APPROVAL_MISMATCH' }),
    );
  });
});
