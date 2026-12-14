import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { RequestMethod, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppMetaRepository, MailConnectionRepository } from '@alter-ego/storage';
import { AppModule } from '../src/app.module';
import { setupOwner, signInOwner } from './auth.helpers';
import { MAIL_TOKEN_CLIENT, MAIL_API_CLIENT } from '../src/integrations/mail.service';
import type { GmailApiClient, GmailMessage } from '../src/integrations/gmail-api';
import type { OAuthTokens, TokenClient } from '../src/integrations/gmail-oauth';
import type { MailSearchHit } from '@alter-ego/shared';
import { KEY_PROVIDER, type KeyProvider } from '../src/integrations/key-provider';

const FULL_SCOPE =
  'https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send';

class FakeTokenClient implements TokenClient {
  exchangeCode(): Promise<OAuthTokens> {
    return Promise.resolve({
      accessToken: 'ya29.fake-access-token',
      refreshToken: '1//fake-refresh-token',
      expiresInSeconds: 3600,
      scope: FULL_SCOPE,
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
  listMessages(): Promise<MailSearchHit[]> {
    return Promise.resolve([]);
  }

  getMessage(id: string): Promise<GmailMessage> {
    return Promise.resolve({
      id,
      threadId: 'thread-1',
      rfc822MessageId: `<${id}@mail.example>`,
      subject: 'Hi',
      from: 'recruiter@example.test',
      to: null,
      date: null,
      body: 'body',
    });
  }

  getProfile(): Promise<{ email: string }> {
    return Promise.resolve({ email: 'owner@example.test' });
  }

  send(): Promise<{ id: string; threadId: string }> {
    return Promise.resolve({ id: 'sent-id', threadId: 'thread-1' });
  }

  searchSent(): Promise<{ id: string } | null> {
    return Promise.resolve(null);
  }
}

interface TestContext {
  app: INestApplication;
  server: Server;
  origin: string;
  close: () => Promise<void>;
}

async function startApp(): Promise<TestContext> {
  const dir = mkdtempSync(join(tmpdir(), 'alter-ego-oauth-callback-'));
  process.env.ALTER_EGO_DATA_DIR = dir;

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(MAIL_TOKEN_CLIENT)
    .useValue(new FakeTokenClient())
    .overrideProvider(MAIL_API_CLIENT)
    .useValue(new FakeGmailApiClient())
    .compile();

  const app = moduleRef.createNestApplication();
  app.setGlobalPrefix('api', {
    exclude: [{ path: 'oauth2callback', method: RequestMethod.GET }],
  });
  await app.init();
  const server = app.getHttpServer() as Server;
  await app.listen(0, '127.0.0.1');
  const { port } = server.address() as AddressInfo;

  return {
    app,
    server,
    origin: `http://127.0.0.1:${port}`,
    close: async () => {
      await app.close();
      rmSync(dir, { recursive: true, force: true });
      delete process.env.ALTER_EGO_DATA_DIR;
    },
  };
}

/** Configures Gmail over HTTP (as an authenticated agent) and returns the OAuth `state`. */
async function configureAndGetState(
  ctx: TestContext,
  agent: ReturnType<typeof request.agent>,
  csrfToken: string,
): Promise<string> {
  const configured = await agent
    .post('/api/integrations/gmail/configure')
    .set('Origin', ctx.origin)
    .set('X-CSRF-Token', csrfToken)
    .send({ clientId: 'synthetic-client-id' });
  if (configured.status !== 201) {
    throw new Error(`configure failed: ${configured.status}`);
  }
  const authorizationUrl = (configured.body as { authorizationUrl: string | null })
    .authorizationUrl;
  const state = authorizationUrl ? new URL(authorizationUrl).searchParams.get('state') : null;
  if (!state) {
    throw new Error('missing oauth state');
  }
  return state;
}

describe('OAuth loopback callback flow', () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await startApp();
    // Unlock the at-rest key so a successful completion can seal the refresh token.
    ctx.app.get<KeyProvider>(KEY_PROVIDER).setup('synthetic-test-passphrase');
    // Complete first-launch setup once; subsequent tests sign in.
    await setupOwner(ctx.server, ctx.origin);
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('serves the public callback page at the pinned redirect URI', async () => {
    const res = await request(ctx.server).get('/oauth2callback');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    // The page is static and non-sensitive: it performs the state change via a
    // same-origin authenticated POST, never on the unauthenticated GET.
    expect(res.text).toContain('/api/integrations/gmail/complete');
    expect(res.text).toContain('/api/auth/csrf');
    expect(res.text).toContain('history.replaceState');
  });

  it('returns the callback page for a Google error without any server state change', async () => {
    const res = await request(ctx.server).get('/oauth2callback?error=access_denied');
    expect(res.status).toBe(200);
    expect(res.text).toContain('Google authorization failed');
  });

  it('rejects completion without an authenticated session', async () => {
    const res = await request(ctx.server)
      .post('/api/integrations/gmail/complete')
      .send({ code: 'code', state: 'state' });
    expect(res.status).toBe(401);
  });

  it('rejects completion without a CSRF token', async () => {
    const auth = await signInOwner(ctx.server, ctx.origin);
    const res = await auth.agent
      .post('/api/integrations/gmail/complete')
      .set('Origin', ctx.origin)
      .send({ code: 'code', state: 'state' });
    expect(res.status).toBe(403);
  });

  it('completes the loopback exchange over authenticated HTTP', async () => {
    const auth = await signInOwner(ctx.server, ctx.origin);
    const state = await configureAndGetState(ctx, auth.agent, auth.csrfToken);

    // The callback page fetches a fresh session-bound CSRF token, then POSTs.
    const csrf = await auth.agent.get('/api/auth/csrf');
    expect(csrf.status).toBe(200);
    const csrfToken = (csrf.body as { csrfToken: string }).csrfToken;

    const completed = await auth.agent
      .post('/api/integrations/gmail/complete')
      .set('Origin', ctx.origin)
      .set('X-CSRF-Token', csrfToken)
      .send({ code: 'synthetic-auth-code', state });
    expect(completed.status).toBe(201);
    expect((completed.body as { email: string }).email).toBe('owner@example.test');
  });

  it('rejects a forged state', async () => {
    const auth = await signInOwner(ctx.server, ctx.origin);
    await configureAndGetState(ctx, auth.agent, auth.csrfToken);

    const res = await auth.agent
      .post('/api/integrations/gmail/complete')
      .set('Origin', ctx.origin)
      .set('X-CSRF-Token', auth.csrfToken)
      .send({ code: 'code', state: 'forged-state' });
    expect(res.status).toBe(400);
  });

  it('rejects a replayed state (state is one-time)', async () => {
    const auth = await signInOwner(ctx.server, ctx.origin);
    const state = await configureAndGetState(ctx, auth.agent, auth.csrfToken);

    const first = await auth.agent
      .post('/api/integrations/gmail/complete')
      .set('Origin', ctx.origin)
      .set('X-CSRF-Token', auth.csrfToken)
      .send({ code: 'code', state });
    expect(first.status).toBe(201);

    const replay = await auth.agent
      .post('/api/integrations/gmail/complete')
      .set('Origin', ctx.origin)
      .set('X-CSRF-Token', auth.csrfToken)
      .send({ code: 'code', state });
    expect(replay.status).toBe(400);
  });

  it('rejects an expired state', async () => {
    const auth = await signInOwner(ctx.server, ctx.origin);
    const state = await configureAndGetState(ctx, auth.agent, auth.csrfToken);

    // Force the pending state to be already expired.
    const connections = ctx.app.get(MailConnectionRepository);
    const connection = connections.list().at(-1);
    expect(connection).toBeTruthy();
    const appMeta = ctx.app.get(AppMetaRepository);
    const key = `gmail_oauth_state:${(connection as { id: string }).id}`;
    const raw = appMeta.get(key);
    expect(raw).toBeTruthy();
    const pending = JSON.parse(raw as string) as { expiresAt: number };
    appMeta.set(key, JSON.stringify({ ...pending, expiresAt: Date.now() - 1000 }));

    const res = await auth.agent
      .post('/api/integrations/gmail/complete')
      .set('Origin', ctx.origin)
      .set('X-CSRF-Token', auth.csrfToken)
      .send({ code: 'code', state });
    expect(res.status).toBe(400);
  });

  it('rejects a cross-site (non-loopback) completion request', async () => {
    const auth = await signInOwner(ctx.server, ctx.origin);
    const res = await auth.agent
      .post('/api/integrations/gmail/complete')
      .set('Origin', 'https://evil.example')
      .set('X-CSRF-Token', auth.csrfToken)
      .send({ code: 'code', state: 'state' });
    expect(res.status).toBe(403);
  });
});
