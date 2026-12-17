import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { AgentRunner, BROWSER_PREPARE } from '../src/agent/agent.runner';
import { AgentService } from '../src/agent/agent.service';
import type { SessionFactory } from '../src/agent/agent-session';
import { SESSION_FACTORY } from '../src/agent/agent-session';
import { AssistantService } from '../src/agent/assistant.service';
import type { AuthorizationContext } from '../src/authorization/authorization-context';
import { ReportsService } from '../src/reports/reports.service';

/**
 * The real chat model with made-up work: no browser is opened and no website is
 * reached. Opt in with ALTER_EGO_CHAT_TEST=1; it uses the owner's subscription.
 */
const ON = process.env['ALTER_EGO_CHAT_TEST'] === '1';
const OWNER: AuthorizationContext = {
  principal: 'owner',
  purpose: 'test',
  grantee: { kind: 'owner', id: 'owner' },
};
const JOBS = ['Node.js Developer', 'Rust Engineer', 'TypeScript Engineer', 'C# Developer'].map(
  (title, n) => ({
    title,
    company: `Made Up ${n + 1}`,
    link: `https://www.linkedin.com/jobs/view/${4000 + n}/`,
    url: `https://www.linkedin.com/jobs/view/${4000 + n}/`,
    easyApply: true,
  }),
);

/** Answers as if the browser had done it; a search takes a while, as a real one does. */
const pretend: SessionFactory = (request) => ({
  events: (async function* () {
    const search = /search/i.test(
      request.guard.task.kind + JSON.stringify(request.guard.task.payload),
    );
    if (search) await new Promise((r) => setTimeout(r, 15_000));
    request.onReport({
      ok: true,
      warning: false,
      summary: search ? `Found ${JOBS.length} jobs with Easy Apply.` : 'Applied and confirmed.',
      details: search ? { found: JOBS.length, jobs: JOBS } : {},
    });
    yield { kind: 'result', ok: true, text: 'done', costUsd: 0 } as const;
  })(),
  send: () => undefined,
  stop: () => Promise.resolve(),
});

describe.skipIf(!ON)('the real chat model', () => {
  let app: INestApplication;
  let dir: string;
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'alter-ego-chat-live-'));
    process.env.ALTER_EGO_DATA_DIR = dir;
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(SESSION_FACTORY)
      .useValue(pretend)
      .overrideProvider(BROWSER_PREPARE)
      .useValue(() => Promise.resolve())
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.init();
  });
  afterAll(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
    delete process.env.ALTER_EGO_DATA_DIR;
  });

  it('searches, applies to what fits without being asked again, and reports', async () => {
    const agent = app.get(AgentService);
    const assistant = app.get(AssistantService);
    agent.updateSettings(OWNER, {
      pacingSeconds: 0,
      profile: 'skills = TypeScript, Node.js, Rust\nnot matching = C#, Java\ncity = Berlin',
    });
    assistant.send(OWNER, 'Apply to 5 jobs for me in Berlin');
    const started = Date.now();
    const applied = () =>
      agent
        .list(OWNER)
        .filter(
          (t) => t.status === 'succeeded' && /\/jobs\/view\//.test(JSON.stringify(t.payload)),
        );
    let calm = 0;
    while (Date.now() - started < 240_000 && calm < 6) {
      await new Promise((r) => setTimeout(r, 1000));
      app.get(ReportsService).tick();
      const busy = assistant.busy || app.get(AgentRunner).status(OWNER).state !== 'idle';
      calm = !busy && applied().length > 0 ? calm + 1 : 0;
    }
    const log = agent
      .listEvents(OWNER, { limit: 500 })
      .map((e) => `${e.type}: ${e.text} ${e.type === 'tool' ? JSON.stringify(e.data) : ''}`)
      .join('\n');
    console.log(log);
    const links = applied().map((t) => JSON.stringify(t.payload));
    expect(links).toHaveLength(3);
    expect(links.join()).not.toContain('4003');
    expect(log).toContain('status: Goes on: ');
  }, 260_000);
});
