import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { ProblemView } from '@alter-ego/shared';
import { mkdtempSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module';
import { AgentService } from '../src/agent/agent.service';
import { setupOwner } from './auth.helpers';

let app: INestApplication;
let server: Server;
let dir: string;
let origin: string;
let owner: Awaited<ReturnType<typeof setupOwner>>;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'alter-ego-problems-e2e-'));
  process.env.ALTER_EGO_DATA_DIR = dir;
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication({ logger: false });
  app.setGlobalPrefix('api');
  await app.listen(0, '127.0.0.1');
  server = app.getHttpServer() as Server;
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  owner = await setupOwner(server, origin);
});

afterAll(async () => {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
  delete process.env.ALTER_EGO_DATA_DIR;
});

const list = async (): Promise<ProblemView[]> =>
  (await owner.agent.get('/api/problems').expect(200)).body as ProblemView[];
const post = (path: string, body: object) =>
  owner.agent.post(path).set('Origin', origin).set('X-CSRF-Token', owner.csrfToken).send(body);

describe('problems over HTTP', () => {
  it('writes down a fault of the server and answers without its details', async () => {
    const broken = vi.spyOn(app.get(AgentService), 'list').mockImplementation(() => {
      throw new Error('synthetic fault');
    });
    const res = await owner.agent.get('/api/agent/tasks').expect(500);
    broken.mockRestore();
    expect(JSON.stringify(res.body)).not.toContain('synthetic');
    expect(await list()).toMatchObject([
      {
        source: 'server',
        message: 'Error: synthetic fault',
        where: `GET /api/agent/tasks (request ${String(res.headers['x-request-id'])})`,
      },
    ]);
  });

  it('does not write down what the caller did wrong', async () => {
    await owner.agent.get('/api/nothing-here').expect(404);
    await post('/api/problems', { message: '' }).expect(400);
    await owner.agent
      .post('/api/problems')
      .set('Origin', origin)
      .set('X-CSRF-Token', owner.csrfToken)
      .set('Content-Type', 'application/json')
      .send('{"half')
      .expect(400);
    expect(await list()).toHaveLength(1);
  });

  it('takes what the page reports, from the signed-in owner only', async () => {
    await post('/api/problems', { message: 'TypeError: x', where: '#/home' }).expect(204);
    await request(server).post('/api/problems').send({ message: 'y' }).expect(401);
    await request(server).get('/api/problems').expect(401);
    expect((await list()).map((p) => p.source).sort()).toEqual(['page', 'server']);
    const seen = (await post('/api/problems/seen', {}).expect(200)).body as ProblemView[];
    expect(seen.every((p) => !p.fresh)).toBe(true);
  });
});
