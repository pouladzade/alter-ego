import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';
import request from 'supertest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AuthStatus } from '@alter-ego/shared';
import { AppModule } from '../src/app.module';
import { setupOwner, signInOwner, TEST_PASSPHRASE } from './auth.helpers';

let app: INestApplication;
let server: Server;
let dir: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'alter-ego-auth-'));
  process.env.ALTER_EGO_DATA_DIR = dir;

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication();
  app.setGlobalPrefix('api');
  await app.init();
  server = app.getHttpServer() as Server;
});

afterAll(async () => {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
  delete process.env.ALTER_EGO_DATA_DIR;
});

describe('owner authentication boundary', () => {
  it('denies sensitive routes when unauthenticated, even with caller-supplied headers', async () => {
    const res = await request(server)
      .get('/api/knowledge/owner')
      .set('X-Owner', 'true')
      .set('X-Principal', 'owner');
    expect(res.status).toBe(401);
  });

  it('keeps health public', async () => {
    const res = await request(server).get('/api/health');
    expect(res.status).toBe(200);
  });

  it('completes first-launch setup and reports authenticated status', async () => {
    const auth = await setupOwner(server);
    expect(auth.csrfToken.length).toBeGreaterThan(20);

    const status = await auth.agent.get('/api/auth/status');
    const body = status.body as AuthStatus;
    expect(body.configured).toBe(true);
    expect(body.authenticated).toBe(true);

    const owner = await auth.agent.get('/api/knowledge/owner');
    expect(owner.status).toBe(200);
  });

  it('rejects a second setup (no takeover after first launch)', async () => {
    const res = await request(server)
      .post('/api/auth/setup')
      .send({ passphrase: 'another-passphrase' });
    expect(res.status).toBe(409);
  });

  it('rejects sign-in with the wrong passphrase', async () => {
    const res = await request(server)
      .post('/api/auth/signin')
      .send({ passphrase: 'wrong-passphrase' });
    expect(res.status).toBe(401);
  });
});

describe('CSRF and origin protection', () => {
  it('requires a CSRF token on state-changing requests', async () => {
    const auth = request.agent(server);
    const signIn = await auth.post('/api/auth/signin').send({ passphrase: TEST_PASSPHRASE });
    expect(signIn.status).toBe(201);

    const res = await auth.post('/api/knowledge/claims').send({
      subjectEntityId: 'x',
      field: 'f',
      valueType: 'text',
      value: 'v',
      sourceKind: 'owner_stated',
    });
    expect(res.status).toBe(403);
  });

  it('rejects an invalid CSRF token', async () => {
    const auth = request.agent(server);
    await auth.post('/api/auth/signin').send({ passphrase: TEST_PASSPHRASE });
    const res = await auth.post('/api/knowledge/claims').set('X-CSRF-Token', 'forged-token').send({
      subjectEntityId: 'x',
      field: 'f',
      valueType: 'text',
      value: 'v',
      sourceKind: 'owner_stated',
    });
    expect(res.status).toBe(403);
  });

  it('rejects a cross-origin (non-loopback) request', async () => {
    const auth = await signInOwner(server);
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
    const auth = await signInOwner(server);
    const out = await auth.agent.post('/api/auth/signout').set('X-CSRF-Token', auth.csrfToken);
    expect(out.status).toBe(201);

    const after = await auth.agent.get('/api/knowledge/owner');
    expect(after.status).toBe(401);
  });
});
