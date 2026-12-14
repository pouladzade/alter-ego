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
  DraftRepository,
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
import type { OAuthTokens, TokenClient } from '../src/integrations/gmail-oauth';
import { KEY_PROVIDER, type KeyProvider } from '../src/integrations/key-provider';
import { DATABASE } from '../src/storage/storage.module';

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

describe('LinkedIn-assisted job source', () => {
  it('records attempted vs confirmed truthfully for a user-pasted link', () => {
    const source = jobs.create(OWNER_CTX, {
      kind: 'linkedin_link',
      ref: 'https://www.linkedin.com/jobs/view/123',
      title: 'Backend Engineer',
      role: 'backend engineer',
    });
    expect(source.status).toBe('pending_review');

    const prepared = jobs.prepare(OWNER_CTX, source.id);
    expect(prepared.status).toBe('prepared');
    expect(prepared.caseId).not.toBeNull();
    expect(prepared.attemptedAt).not.toBeNull();
    expect(prepared.confirmedAt).toBeNull();

    const handedOff = jobs.handOff(OWNER_CTX, source.id);
    expect(handedOff.status).toBe('handed_off');
    expect(handedOff.attemptedAt).not.toBeNull();
    expect(handedOff.confirmedAt).toBeNull();

    const confirmed = jobs.confirm(OWNER_CTX, source.id);
    expect(confirmed.status).toBe('confirmed');
    expect(confirmed.confirmedAt).not.toBeNull();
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
      role: 'frontend engineer',
    });
    expect(alert.status).toBe('pending_review');

    // A non-existent import reference is rejected (provenance validation).
    expect(() =>
      jobs.create(OWNER_CTX, {
        kind: 'linkedin_alert',
        ref: 'does-not-exist',
        role: 'engineer',
      }),
    ).toThrow(expect.objectContaining({ code: 'VALIDATION' }));

    // A non-LinkedIn link is rejected.
    expect(() =>
      jobs.create(OWNER_CTX, {
        kind: 'linkedin_link',
        ref: 'https://evil.example/jobs/1',
        role: 'engineer',
      }),
    ).toThrow(expect.objectContaining({ code: 'VALIDATION' }));

    // A plain-HTTP LinkedIn URL is rejected (HTTPS is required).
    expect(() =>
      jobs.create(OWNER_CTX, {
        kind: 'linkedin_link',
        ref: 'http://www.linkedin.com/jobs/view/123',
        role: 'engineer',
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
