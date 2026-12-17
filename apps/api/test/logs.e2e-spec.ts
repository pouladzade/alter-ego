import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { LogPage } from '@alter-ego/shared';
import { mkdtempSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module';
import { AgentService } from '../src/agent/agent.service';
import { LogsService } from '../src/logs/logs.service';
import { setupOwner } from './auth.helpers';

let app: INestApplication;
let server: Server;
let dir: string;
let origin: string;
let owner: Awaited<ReturnType<typeof setupOwner>>;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'alter-ego-logs-e2e-'));
  process.env.ALTER_EGO_DATA_DIR = dir;
  process.env.ALTER_EGO_WINDOW_DIR = join(dir, 'window');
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
  delete process.env.ALTER_EGO_WINDOW_DIR;
});

const read = async (query = 'level=debug'): Promise<LogPage> =>
  (await owner.agent.get(`/api/logs?${query}`).expect(200)).body as LogPage;
const post = (body: object) =>
  owner.agent
    .post('/api/logs')
    .set('Origin', origin)
    .set('X-CSRF-Token', owner.csrfToken)
    .send(body);

describe('the system log over HTTP', () => {
  it('writes down requests with the number the page gets, and faults with their details', async () => {
    const broken = vi.spyOn(app.get(AgentService), 'list').mockImplementation(() => {
      throw new Error('synthetic fault');
    });
    const res = await owner.agent.get('/api/agent/tasks').expect(500);
    broken.mockRestore();
    const id = res.headers['x-request-id'] as string;
    expect(id).toMatch(/^[0-9a-f]{8}$/);
    const { entries } = await read('level=warn');
    expect(entries.find((e) => e.request === id)).toMatchObject({
      level: 'error',
      source: 'server',
      area: 'http',
      message: 'GET /api/agent/tasks failed with 500',
    });
    expect(entries.find((e) => e.message === 'Error: synthetic fault')?.data).toMatchObject({
      where: `GET /api/agent/tasks (request ${id})`,
    });
  });

  it('takes what the pages write, and only from the signed-in owner', async () => {
    await post({
      page: 'p1',
      kind: 'window',
      entries: [
        {
          at: new Date().toISOString(),
          level: 'warn',
          area: 'voice',
          message: 'The microphone could not be opened',
        },
      ],
    }).expect(204);
    await post({ page: 'p1', kind: 'window', entries: [] }).expect(400);
    await request(server).post('/api/logs').send({}).expect(401);
    await request(server).get('/api/logs').expect(401);
    const { entries } = await read('source=page');
    expect(entries[0]).toMatchObject({
      source: 'page',
      area: 'voice',
      data: { page: 'window p1' },
    });
  });

  it('copies the work of the experts, and does not write down its own reading', async () => {
    app.get(AgentService).recordEvent('status', 'Started Jobs.', { taskId: 'task-1' });
    app.get(LogsService).follow();
    const { entries } = await read('source=agent&task=task-1');
    expect(entries.map((e) => e.message)).toEqual(['Started Jobs.']);
    expect((await read('q=%2Fapi%2Flogs')).entries).toEqual([]);
    await owner.agent.get('/api/logs?level=nothing').expect(400);
  });
});
