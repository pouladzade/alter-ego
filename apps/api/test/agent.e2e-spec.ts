import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import http from 'node:http';
import request from 'supertest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AgentEvent } from '@alter-ego/shared';
import { AppModule } from '../src/app.module';
import { AgentService } from '../src/agent/agent.service';
import { setupOwner, TEST_PASSPHRASE } from './auth.helpers';

interface StreamResult {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

let app: INestApplication;
let server: Server;
let origin: string;
let agentService: AgentService;
let owner: { agent: ReturnType<typeof request.agent>; csrfToken: string };

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'alter-ego-agent-'));
  process.env.ALTER_EGO_DATA_DIR = dir;

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication();
  app.setGlobalPrefix('api');
  await app.init();
  server = app.getHttpServer() as Server;
  await app.listen(0, '127.0.0.1');
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  agentService = app.get(AgentService);
  owner = await setupOwner(server, origin);
});

afterAll(async () => {
  await app.close();
  if (process.env.ALTER_EGO_DATA_DIR) {
    rmSync(process.env.ALTER_EGO_DATA_DIR, { recursive: true, force: true });
  }
  delete process.env.ALTER_EGO_DATA_DIR;
});

/** Extracts the session cookie value from a setup/sign-in response. */
function sessionCookie(res: request.Response): string {
  const headers = res.headers as Record<string, string | string[] | undefined>;
  const raw = headers['set-cookie'];
  const parts = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw];
  const session = parts.find((part) => part.startsWith('alter_ego_session='));
  if (!session) {
    throw new Error('session cookie missing from response');
  }
  const value = session.split(';')[0];
  if (!value) {
    throw new Error('session cookie malformed');
  }
  return value;
}

/** Reads the SSE stream until `until` appears in the body, then disconnects. */
function collectStream(options: {
  port: number;
  cookie: string;
  until: string;
}): Promise<StreamResult> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port: options.port,
        path: '/api/agent/events/stream',
        headers: { Cookie: options.cookie, 'Last-Event-ID': '0' },
      },
      (res) => {
        const result: StreamResult = {
          status: res.statusCode ?? 0,
          headers: res.headers,
          body: '',
        };
        res.on('data', (chunk: Buffer) => {
          result.body += chunk.toString('utf8');
          if (result.body.includes(options.until)) {
            req.destroy();
            // Give the server a beat to observe the disconnect and clear its
            // timers before the test ends.
            setTimeout(() => resolve(result), 50);
          }
        });
      },
    );
    req.on('error', (err) => {
      reject(err);
    });
    req.setTimeout(5_000, () => {
      req.destroy();
      reject(new Error('timed out waiting for SSE data'));
    });
    req.end();
  });
}

describe('agent events API', () => {
  it('denies unauthenticated access to the event and chat routes', async () => {
    await request(server).get('/api/agent/events').expect(401);
    await request(server).get('/api/agent/events/stream').expect(401);
    await request(server).post('/api/agent/chat').send({ message: 'hi' }).expect(401);
  });

  it('rejects invalid query values with a standard validation error', async () => {
    const { agent } = owner;
    for (const query of [
      'afterId=-1',
      'afterId=abc',
      'afterId=1.5',
      'afterId=99999999999999999999',
      'limit=x',
      'limit=-2',
      'taskId=a&taskId=b',
    ]) {
      const res = await agent.get(`/api/agent/events?${query}`);
      expect(res.status).toBe(400);
      expect((res.body as { code?: string }).code).toBe('VALIDATION');
    }
    const ok = await agent.get('/api/agent/events?afterId=0&limit=10&taskId=a');
    expect(ok.status).toBe(200);
  });

  it('chat is CSRF protected and validates the message', async () => {
    const { agent, csrfToken } = owner;

    const noCsrf = await agent
      .post('/api/agent/chat')
      .set('Origin', origin)
      .send({ message: 'hi' });
    expect(noCsrf.status).toBe(403);

    const empty = await agent
      .post('/api/agent/chat')
      .set('X-CSRF-Token', csrfToken)
      .set('Origin', origin)
      .send({});
    expect(empty.status).toBe(400);
    expect((empty.body as { code?: string }).code).toBe('VALIDATION');

    const long = await agent
      .post('/api/agent/chat')
      .set('X-CSRF-Token', csrfToken)
      .set('Origin', origin)
      .send({ message: 'x'.repeat(4001) });
    expect(long.status).toBe(400);

    const created = await agent
      .post('/api/agent/chat')
      .set('X-CSRF-Token', csrfToken)
      .set('Origin', origin)
      .send({ message: 'hello board' });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ type: 'owner', text: 'hello board', taskId: null });
  });

  it('marks a spoken chat message as coming from voice', async () => {
    const { agent, csrfToken } = owner;
    const created = await agent
      .post('/api/agent/chat')
      .set('X-CSRF-Token', csrfToken)
      .set('Origin', origin)
      .send({ message: 'spoken hello', via: 'voice' });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      type: 'owner',
      text: 'spoken hello',
      data: { via: 'voice' },
    });
  });

  it('lists events and honours afterId and taskId', async () => {
    const { agent } = owner;

    const before = await agent.get('/api/agent/events');
    const baseId = (before.body as AgentEvent[]).at(-1)?.id ?? 0;

    agentService.recordEvent('status', 'first', { taskId: 'a' });
    agentService.recordEvent('status', 'second', { taskId: 'b' });
    agentService.recordEvent('error', 'boom', { taskId: 'a' });

    const all = await agent.get(`/api/agent/events?afterId=${baseId}`);
    expect(all.status).toBe(200);
    expect((all.body as AgentEvent[]).map((e) => e.text)).toEqual(['first', 'second', 'boom']);

    const after = await agent.get(`/api/agent/events?afterId=${baseId + 1}`);
    expect((after.body as AgentEvent[]).map((e) => e.text)).toEqual(['second', 'boom']);

    const byTask = await agent.get('/api/agent/events?taskId=a');
    expect((byTask.body as AgentEvent[]).filter((e) => e.id > baseId).map((e) => e.text)).toEqual([
      'first',
      'boom',
    ]);
  });

  it('serves an SSE stream with framing and Last-Event-ID', async () => {
    const signin = await request(server)
      .post('/api/auth/signin')
      .set('Origin', origin)
      .send({ passphrase: TEST_PASSPHRASE });
    expect(signin.status).toBe(201);

    const seeded = agentService.recordEvent('assistant', 'streamed hello');
    const result = await collectStream({
      port: (server.address() as AddressInfo).port,
      cookie: sessionCookie(signin),
      until: 'streamed hello',
    });

    expect(result.status).toBe(200);
    expect(result.headers['content-type']).toContain('text/event-stream');
    expect(result.headers['cache-control']).toContain('no-cache');
    expect(result.body).toContain(`id: ${seeded.id}`);
    expect(result.body).toContain('event: agent');
    expect(result.body).toContain(`data: ${JSON.stringify(seeded)}`);
  });
});

describe('stopping the agent', () => {
  it('works without a session, from this app only, and reveals nothing', async () => {
    const stop = () => request(server).post('/api/agent/runner/stop');
    const ok = await stop().set('Origin', origin).send({});
    expect(ok.status).toBe(201);
    expect(ok.body).toEqual({ state: 'idle', taskId: null });
    expect((await stop().set('Origin', 'https://evil.example').send({})).status).toBe(403);
    expect((await stop().send({})).status).toBe(403);
    expect((await stop().set('Origin', origin).type('form').send('a=b')).status).toBe(403);
  });

  it('works with an expired session and an old token', async () => {
    const res = await request(server)
      .post('/api/agent/runner/stop')
      .set('Origin', origin)
      .set('Cookie', 'alter_ego_session=expired')
      .set('X-CSRF-Token', 'from-another-tab')
      .send({});
    expect(res.status).toBe(201);
  });

  it('starting and settling still need the owner', async () => {
    for (const path of ['runner/start', 'tasks/x/settle']) {
      const res = await request(server)
        .post(`/api/agent/${path}`)
        .set('Origin', origin)
        .send({ sent: false });
      expect(res.status).toBe(401);
    }
  });
});
