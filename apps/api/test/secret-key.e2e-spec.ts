import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppModule } from '../src/app.module';
import { setupOwner, type AuthenticatedAgent } from './auth.helpers';

/**
 * HTTP-level integration for the at-rest secret-key lifecycle used by the
 * Mail & Jobs view: owner-only status, setup (refuses replacement), lock,
 * unlock (wrong passphrase rejected without changing state), and truthful
 * booleans with no passphrase ever echoed back. Synthetic fixtures only.
 */
describe('Secret key HTTP lifecycle', () => {
  let app: INestApplication;
  let server: Server;
  let dir: string;
  let origin: string;
  let owner: AuthenticatedAgent;

  const KEY_PASSPHRASE = 'synthetic-key-passphrase';

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'alter-ego-secret-key-'));
    process.env.ALTER_EGO_DATA_DIR = dir;

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    server = app.getHttpServer() as Server;
    await app.listen(0, '127.0.0.1');
    const { port } = server.address() as AddressInfo;
    origin = `http://127.0.0.1:${port}`;
    owner = await setupOwner(server, origin);
  });

  afterAll(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
    delete process.env.ALTER_EGO_DATA_DIR;
  });

  function post(path: string, body: unknown) {
    return owner.agent
      .post(path)
      .set('Origin', origin)
      .set('X-CSRF-Token', owner.csrfToken)
      .send(body as object);
  }

  it('rejects unauthenticated access to the secret key status', async () => {
    const res = await request(server).get('/api/integrations/secret-key/status');
    expect(res.status).toBe(401);
  });

  it('reports not configured before setup and never echoes a passphrase', async () => {
    const res = await owner.agent.get('/api/integrations/secret-key/status');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ configured: false, unlocked: false });

    const setupRes = await post('/api/integrations/secret-key/setup', {
      passphrase: KEY_PASSPHRASE,
    });
    expect(setupRes.status).toBe(201);
    expect(setupRes.body).toEqual({ configured: true, unlocked: true });
    expect(JSON.stringify(setupRes.body)).not.toContain(KEY_PASSPHRASE);
  });

  it('refuses to replace an existing key (setup is one-time)', async () => {
    const res = await post('/api/integrations/secret-key/setup', {
      passphrase: 'a-different-passphrase',
    });
    expect(res.status).toBe(409);
    const status = await owner.agent.get('/api/integrations/secret-key/status');
    expect(status.body).toEqual({ configured: true, unlocked: true });
  });

  it('locks, then rejects a wrong passphrase without changing state', async () => {
    const lockRes = await post('/api/integrations/secret-key/lock', {});
    expect(lockRes.status).toBe(201);
    expect(lockRes.body).toEqual({ configured: true, unlocked: false });

    const wrongRes = await post('/api/integrations/secret-key/unlock', {
      passphrase: 'wrong-passphrase',
    });
    expect(wrongRes.status).toBe(401);
    const status = await owner.agent.get('/api/integrations/secret-key/status');
    expect(status.body).toEqual({ configured: true, unlocked: false });
    expect(JSON.stringify(wrongRes.body)).not.toContain('wrong-passphrase');
  });

  it('unlocks with the correct passphrase after a lock', async () => {
    const res = await post('/api/integrations/secret-key/unlock', {
      passphrase: KEY_PASSPHRASE,
    });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ configured: true, unlocked: true });
    expect(JSON.stringify(res.body)).not.toContain(KEY_PASSPHRASE);
  });
});
