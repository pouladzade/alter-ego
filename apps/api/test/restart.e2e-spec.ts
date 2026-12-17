import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { AgentRunner, BROWSER_PREPARE } from '../src/agent/agent.runner';
import type { SessionFactory } from '../src/agent/agent-session';
import { SESSION_FACTORY } from '../src/agent/agent-session';
import { AgentService } from '../src/agent/agent.service';
import type { AuthorizationContext } from '../src/authorization/authorization-context';

const OWNER: AuthorizationContext = {
  principal: 'owner',
  purpose: 'test',
  grantee: { kind: 'owner', id: 'owner' },
};

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'alter-ego-restart-'));
  process.env.ALTER_EGO_DATA_DIR = dir;
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
  delete process.env.ALTER_EGO_DATA_DIR;
});

async function start(session: SessionFactory): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(SESSION_FACTORY)
    .useValue(session)
    .overrideProvider(BROWSER_PREPARE)
    .useValue(() => Promise.resolve())
    .compile();
  const app = moduleRef.createNestApplication({ logger: false });
  await app.init();
  return app;
}

/** Works until it is stopped. */
const endless: SessionFactory = () => {
  let end = (): void => undefined;
  const ended = new Promise<void>((resolve) => {
    end = resolve;
  });
  return {
    events: (async function* () {
      await ended;
      yield { kind: 'error', message: 'cut off' } as const;
    })(),
    send: () => undefined,
    stop: () => Promise.resolve(end()),
  };
};
const quick: SessionFactory = (request) => ({
  events: (async function* () {
    await Promise.resolve();
    request.onReport({ ok: true, summary: 'Read.', warning: false, details: {} });
    yield { kind: 'result', ok: true, text: 'done', costUsd: 0 } as const;
  })(),
  send: () => undefined,
  stop: () => Promise.resolve(),
});

async function until(check: () => boolean): Promise<void> {
  const end = Date.now() + 5000;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out waiting');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

it('does the rest of the queue after the app was restarted in the middle of it', async () => {
  const first = await start(endless);
  const agent = first.get(AgentService);
  for (const query of ['one', 'two', 'three']) {
    agent.create(OWNER, { kind: 'gmail_read', payload: { query, maxResults: 1 } });
  }
  first.get(AgentRunner).start(OWNER);
  await until(() => agent.list(OWNER).some((t) => t.status === 'running'));
  await first.close();

  const second = await start(quick);
  const list = () => second.get(AgentService).list(OWNER);
  await until(() => list().every((t) => t.status === 'succeeded'));
  expect(list()).toHaveLength(3);
  await second.close();

  const third = await start(endless);
  expect(third.get(AgentRunner).status(OWNER).state).toBe('idle');
  await third.close();
});
