import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AuthStatus } from '@alter-ego/shared';
import { AppModule } from '../src/app.module';
import { setupOwner, signInOwner, TEST_PASSPHRASE } from './auth.helpers';
import { BootstrapSecretService, BOOTSTRAP_TOKEN_HEADER } from '../src/auth/bootstrap-secret';

interface TestContext {
  app: INestApplication;
  server: Server;
  origin: string;
  close: () => Promise<void>;
}

async function startApp(): Promise<TestContext> {
  const dir = mkdtempSync(join(tmpdir(), 'alter-ego-auth-'));
  process.env.ALTER_EGO_DATA_DIR = dir;

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication();
  app.setGlobalPrefix('api');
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

describe('first-launch bootstrap protection', () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await startApp();
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('keeps health public', async () => {
    const res = await request(ctx.server).get('/api/health');
    expect(res.status).toBe(200);
  });

  it('denies sensitive routes when unauthenticated, even with caller-supplied headers', async () => {
    const res = await request(ctx.server)
      .get('/api/knowledge/owner')
      .set('X-Owner', 'true')
      .set('X-Principal', 'owner');
    expect(res.status).toBe(401);
  });

  it('rejects a cross-origin setup attempt', async () => {
    const res = await request(ctx.server)
      .post('/api/auth/setup')
      .set('Origin', 'https://evil.example')
      .send({ passphrase: TEST_PASSPHRASE });
    expect(res.status).toBe(403);

    const status = await request(ctx.server).get('/api/auth/status');
    expect((status.body as AuthStatus).configured).toBe(false);
  });

  it('rejects a cross-origin sign-in attempt', async () => {
    const res = await request(ctx.server)
      .post('/api/auth/signin')
      .set('Origin', 'https://evil.example')
      .send({ passphrase: TEST_PASSPHRASE });
    expect(res.status).toBe(403);
  });

  it('rejects setup with a spoofed Host header', async () => {
    const res = await request(ctx.server)
      .post('/api/auth/setup')
      .set('Origin', ctx.origin)
      .set('Host', 'evil.example')
      .send({ passphrase: TEST_PASSPHRASE });
    expect(res.status).toBe(403);
  });

  it('rejects setup with a missing Origin', async () => {
    const res = await request(ctx.server)
      .post('/api/auth/setup')
      .send({ passphrase: TEST_PASSPHRASE });
    expect(res.status).toBe(403);
  });

  it('rejects setup with a wrong-port Origin', async () => {
    const res = await request(ctx.server)
      .post('/api/auth/setup')
      .set('Origin', 'http://127.0.0.1:1')
      .send({ passphrase: TEST_PASSPHRASE });
    expect(res.status).toBe(403);
  });

  it('rejects a text/plain form setup', async () => {
    const res = await request(ctx.server)
      .post('/api/auth/setup')
      .set('Origin', ctx.origin)
      .set('Content-Type', 'text/plain')
      .send(`passphrase=${TEST_PASSPHRASE}`);
    expect(res.status).toBe(403);
  });

  it('rejects a urlencoded form setup', async () => {
    const res = await request(ctx.server)
      .post('/api/auth/setup')
      .set('Origin', ctx.origin)
      .type('form')
      .send({ passphrase: TEST_PASSPHRASE });
    expect(res.status).toBe(403);
  });

  it('rejects a forwarded-host spoof on setup', async () => {
    const res = await request(ctx.server)
      .post('/api/auth/setup')
      .set('Origin', ctx.origin)
      .set('X-Forwarded-Host', '127.0.0.1')
      .set('Host', 'evil.example')
      .send({ passphrase: TEST_PASSPHRASE });
    expect(res.status).toBe(403);
  });

  it('completes legitimate local UI setup and reports authenticated status', async () => {
    const auth = await setupOwner(ctx.server, ctx.origin);
    expect(auth.csrfToken.length).toBeGreaterThan(20);

    const status = await auth.agent.get('/api/auth/status');
    const body = status.body as AuthStatus;
    expect(body.configured).toBe(true);
    expect(body.authenticated).toBe(true);

    const owner = await auth.agent.get('/api/knowledge/owner');
    expect(owner.status).toBe(200);
  });

  it('rejects a second setup (no takeover after first launch)', async () => {
    const res = await request(ctx.server)
      .post('/api/auth/setup')
      .set('Origin', ctx.origin)
      .send({ passphrase: 'another-passphrase' });
    expect(res.status).toBe(409);
  });

  it('rejects sign-in with the wrong passphrase', async () => {
    const res = await request(ctx.server)
      .post('/api/auth/signin')
      .set('Origin', ctx.origin)
      .send({ passphrase: 'wrong-passphrase' });
    expect(res.status).toBe(401);
  });
});

describe('CLI bootstrap secret setup path', () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await startApp();
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('rejects setup with an invalid bootstrap secret', async () => {
    const res = await request(ctx.server)
      .post('/api/auth/setup')
      .set(BOOTSTRAP_TOKEN_HEADER, 'not-the-secret')
      .send({ passphrase: TEST_PASSPHRASE });
    expect(res.status).toBe(403);
  });

  it('completes setup via the one-time bootstrap secret without an Origin', async () => {
    const service = ctx.app.get(BootstrapSecretService);
    const secret = readFileSync(service.filePath, 'utf8').trim();

    const res = await request(ctx.server)
      .post('/api/auth/setup')
      .set(BOOTSTRAP_TOKEN_HEADER, secret)
      .send({ passphrase: TEST_PASSPHRASE });
    expect(res.status).toBe(201);

    const status = await request(ctx.server).get('/api/auth/status');
    expect((status.body as AuthStatus).configured).toBe(true);
  });
});

describe('setup race atomicity', () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await startApp();
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('allows exactly one of several concurrent setup requests', async () => {
    const attempts = await Promise.all(
      Array.from({ length: 6 }, () =>
        request(ctx.server)
          .post('/api/auth/setup')
          .set('Origin', ctx.origin)
          .send({ passphrase: TEST_PASSPHRASE })
          .then((res) => res.status),
      ),
    );

    const created = attempts.filter((status) => status === 201).length;
    const conflicts = attempts.filter((status) => status === 409).length;
    expect(created).toBe(1);
    expect(conflicts).toBe(5);
  });
});

describe('CSRF and origin protection', () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await startApp();
    // Complete first-launch setup so sign-in is possible in this block.
    await setupOwner(ctx.server, ctx.origin);
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('ends a browser session after an hour, and keeps the desktop window signed in until sign-out', async () => {
    const cookieOf = (res: request.Response): string =>
      [(res.headers as Record<string, string | string[] | undefined>)['set-cookie'] ?? []]
        .flat()
        .join();
    const signIn = async (extra: object) => {
      const agent = request.agent(ctx.server);
      const res = await agent
        .post('/api/auth/signin')
        .set('Origin', ctx.origin)
        .send({ passphrase: TEST_PASSPHRASE, ...extra })
        .expect(201);
      return { agent, res, csrf: (res.body as { csrfToken: string }).csrfToken };
    };
    const tab = await signIn({});
    expect(cookieOf(tab.res)).toContain('Max-Age=3600');
    expect(cookieOf(await tab.agent.get('/api/auth/csrf').expect(200))).toBe('');

    const window = await signIn({ stay: true });
    const days400 = `Max-Age=${400 * 24 * 3600}`;
    expect(cookieOf(window.res)).toContain(days400);
    const loaded = await window.agent.get('/api/auth/csrf').expect(200);
    expect(cookieOf(loaded)).toContain(days400);
    expect((loaded.body as { csrfToken: string }).csrfToken).toBe(window.csrf);

    await window.agent
      .post('/api/auth/signout')
      .set('Origin', ctx.origin)
      .set('X-CSRF-Token', window.csrf)
      .expect(201);
    await window.agent.get('/api/auth/csrf').expect(401);
  });

  it('requires a CSRF token on state-changing requests', async () => {
    const auth = await signInOwner(ctx.server, ctx.origin);
    const res = await auth.agent.post('/api/knowledge/claims').send({
      subjectEntityId: 'x',
      field: 'f',
      valueType: 'text',
      value: 'v',
      sourceKind: 'owner_stated',
    });
    expect(res.status).toBe(403);
  });

  it('rejects an invalid CSRF token', async () => {
    const auth = await signInOwner(ctx.server, ctx.origin);
    const res = await auth.agent
      .post('/api/knowledge/claims')
      .set('X-CSRF-Token', 'forged-token')
      .send({
        subjectEntityId: 'x',
        field: 'f',
        valueType: 'text',
        value: 'v',
        sourceKind: 'owner_stated',
      });
    expect(res.status).toBe(403);
  });

  it('rejects a cross-origin (non-loopback) request', async () => {
    const auth = await signInOwner(ctx.server, ctx.origin);
    const res = await auth.agent
      .post('/api/knowledge/claims')
      .set('X-CSRF-Token', auth.csrfToken)
      .set('Origin', 'https://evil.example')
      .send({
        subjectEntityId: 'x',
        field: 'f',
        valueType: 'text',
        value: 'v',
        sourceKind: 'owner_stated',
      });
    expect(res.status).toBe(403);
  });

  it('revokes the session on sign-out', async () => {
    const auth = await signInOwner(ctx.server, ctx.origin);
    const out = await auth.agent.post('/api/auth/signout').set('X-CSRF-Token', auth.csrfToken);
    expect(out.status).toBe(201);

    const after = await auth.agent.get('/api/knowledge/owner');
    expect(after.status).toBe(401);
  });
});
