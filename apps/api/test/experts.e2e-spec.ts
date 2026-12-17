import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type {
  ScheduleView,
  AgentTask,
  ExpertCheck,
  ExpertFiles,
  ExpertPage,
  ExpertSummary,
  ExpertTaskItem,
  ReportData,
  TaskCheck,
} from '@alter-ego/shared';
import { AppModule } from '../src/app.module';
import { AgentService } from '../src/agent/agent.service';
import { EXPERT_SOURCES } from '../src/experts/expert-registry';
import { DATABASE } from '../src/storage/storage.module';
import type { DatabaseConnection } from '../src/storage/storage.module';
import { findBuiltinExpertsDir } from '../src/experts/expert-registry';
import { setupOwner } from './auth.helpers';

let app: INestApplication;
let server: Server;
let origin: string;
let db: DatabaseConnection;
let agentService: AgentService;
let owner: { agent: ReturnType<typeof request.agent>; csrfToken: string };
let dataDir: string;
let extraDir: string;

const BUILTIN = join(__dirname, '../../../experts');

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'alter-ego-experts-'));
  process.env.ALTER_EGO_DATA_DIR = dataDir;
  // The shopping fixture, with one more effect so the rule for signing can be tried.
  extraDir = mkdtempSync(join(tmpdir(), 'alter-ego-experts-src-'));
  cpSync(join(__dirname, 'fixtures/experts/shopping'), join(extraDir, 'shopping'), {
    recursive: true,
  });
  const manifestPath = join(extraDir, 'shopping/manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
    expert: { tasks: { id: string; effects: string[] }[] };
  };
  manifest.expert.tasks.find((t) => t.id === 'compare')?.effects.push('commit');
  writeFileSync(manifestPath, JSON.stringify(manifest));

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(EXPERT_SOURCES)
    .useValue([
      { dir: BUILTIN, builtin: true },
      { dir: extraDir, builtin: false },
    ])
    .compile();
  app = moduleRef.createNestApplication();
  app.setGlobalPrefix('api');
  await app.init();
  server = app.getHttpServer() as Server;
  await app.listen(0, '127.0.0.1');
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  db = app.get<DatabaseConnection>(DATABASE);
  agentService = app.get(AgentService);
  owner = await setupOwner(server, origin);
});

afterAll(async () => {
  await app.close();
  rmSync(dataDir, { recursive: true, force: true });
  rmSync(extraDir, { recursive: true, force: true });
  delete process.env.ALTER_EGO_DATA_DIR;
});

const get = (path: string) => owner.agent.get(`/api${path}`).set('Origin', origin);
const send = (method: 'post' | 'put' | 'patch' | 'delete', path: string, body?: unknown) => {
  const req = owner.agent[method](`/api${path}`)
    .set('Origin', origin)
    .set('X-CSRF-Token', owner.csrfToken);
  return body === undefined ? req : req.send(body as object);
};

function audits(action: string): number {
  return (
    db.prepare('SELECT COUNT(*) AS n FROM audit_log WHERE action = ?').get(action) as { n: number }
  ).n;
}

describe('experts routes', () => {
  it('finds the built-in folder from source', () => {
    expect(findBuiltinExpertsDir()).toBe(resolve(BUILTIN));
  });

  it('need the same sign-in and CSRF protection as the other routes', async () => {
    await request(server).get('/api/experts').expect(401);
    await owner.agent
      .patch('/api/experts/jobs')
      .set('Origin', origin)
      .send({ on: false })
      .expect(403);
    await owner.agent
      .put('/api/experts/jobs/limits/submit')
      .set('Origin', origin)
      .send({ mode: 'ask' })
      .expect(403);
  });

  it('lists the experts: built-in ones on, an installed one off', async () => {
    const res = await get('/experts').expect(200);
    const list = res.body as ExpertSummary[];
    expect(list.map((e) => [e.id, e.on])).toEqual([
      ['email', true],
      ['jobs', true],
      ['network', true],
      ['shopping', false],
    ]);
  });

  it('shows the page of the shopping fixture from its files', async () => {
    const page = (await get('/experts/shopping').expect(200)).body as ExpertPage;
    expect(page.expert.name).toBe('Shopping');
    expect(page.tasks.map((t) => t.id).sort()).toEqual(['buy', 'compare']);
    expect(page.tasks.find((t) => t.id === 'buy')?.input.properties?.['product_url']?.format).toBe(
      'uri',
    );
    expect(page.limits.map((l) => l.effect)).toEqual(['outgoing', 'observe', 'pay', 'commit']);
    expect(page.limits[0]?.rule).toMatchObject({ mode: 'alone', perDay: 20 });
    expect(page.limits[0]?.from).toBe('start');
    expect(page.limits.find((l) => l.effect === 'pay')?.controls).toEqual(['money', 'sites']);
    expect(page.settings?.values).toEqual({ used: false });
    expect(page.reports).toEqual([{ id: 'spending', title: 'Spending' }]);
    expect(page.permissions.sites).toEqual(['shop.example']);
    await get('/experts/nobody').expect(404);
  });

  it('cannot start the shopping tasks: no capability runs them, and says so', async () => {
    await send('patch', '/experts/shopping', { on: true }).expect(200);
    const input = { input: { product_url: 'https://shop.example/p/1', quantity: 1 } };
    const started = await send('post', '/experts/shopping/tasks/buy', input).expect(422);
    expect(JSON.stringify(started.body)).toContain('no capability');
    const check = (await send('post', '/experts/shopping/tasks/buy/check', input).expect(201))
      .body as TaskCheck;
    expect(check.decision).toBe('refuse');
    expect(check.sentence).toContain('no capability');
    await send('patch', '/experts/shopping', { on: false }).expect(200);
  });

  it('checks a form and reports the fields that are wrong', async () => {
    const check = (
      await send('post', '/experts/jobs/tasks/apply/check', {
        input: { job_url: 'not a link' },
      }).expect(201)
    ).body as TaskCheck;
    expect(check.decision).toBe('invalid');
    expect(check.errors['job_url']).toBeDefined();
    const unknown = (
      await send('post', '/experts/jobs/tasks/apply/check', {
        input: { job_url: 'https://www.linkedin.com/jobs/view/1/', colour: 'red' },
      }).expect(201)
    ).body as TaskCheck;
    expect(unknown.errors['colour']).toBeDefined();
    const wrongSite = (
      await send('post', '/experts/jobs/tasks/apply/check', {
        input: { job_url: 'https://example.com/jobs/1' },
      }).expect(201)
    ).body as TaskCheck;
    expect(wrongSite).toMatchObject({ decision: 'invalid' });
    expect(wrongSite.errors['job_url']).toBeDefined();
  });

  it('predicts the answer of the limits, and changes nothing', async () => {
    const before = agentService.list({
      principal: 'owner',
      purpose: 't',
      grantee: { kind: 'owner', id: 'owner' },
    }).length;
    const check = (
      await send('post', '/experts/email/tasks/send/check', {
        input: { to: 'a@b.example', subject: 's', body: 'b' },
      }).expect(201)
    ).body as TaskCheck;
    expect(check.decision).toBe('alone');
    const after = agentService.list({
      principal: 'owner',
      purpose: 't',
      grantee: { kind: 'owner', id: 'owner' },
    }).length;
    expect(after).toBe(before);
  });

  it('queues exactly the task that the agent route queues today', async () => {
    const viaAgent = (
      await send('post', '/agent/tasks', {
        kind: 'linkedin_search',
        payload: { keywords: 'engineer', location: 'Berlin' },
      }).expect(201)
    ).body as AgentTask;
    const viaExpert = (
      await send('post', '/experts/jobs/tasks/search', {
        input: { keywords: 'engineer', location: 'Berlin' },
      }).expect(201)
    ).body as AgentTask;
    expect(viaExpert.kind).toBe(viaAgent.kind);
    expect(viaExpert.status).toBe('queued');
    expect(viaExpert.payload).toEqual(viaAgent.payload);

    const apply = (
      await send('post', '/experts/jobs/tasks/apply', {
        input: {
          job_url: 'https://www.linkedin.com/jobs/view/111/',
          title: 'Engineer',
          answers: [{ question: 'Notice period', answer: '1 month' }],
        },
      }).expect(201)
    ).body as AgentTask;
    const sameViaAgent = (
      await send('post', '/agent/tasks', {
        kind: 'linkedin_apply',
        payload: {
          jobUrl: 'https://www.linkedin.com/jobs/view/112/',
          title: 'Engineer',
          answers: { 'Notice period': '1 month' },
        },
      }).expect(201)
    ).body as AgentTask;
    expect(apply.kind).toBe('linkedin_apply');
    expect(Object.keys(apply.payload).sort()).toEqual(Object.keys(sameViaAgent.payload).sort());
    expect(apply.payload['answers']).toEqual({ 'Notice period': '1 month' });

    const mail = (
      await send('post', '/experts/email/tasks/read', { input: { query: 'from:x' } }).expect(201)
    ).body as AgentTask;
    expect(mail.payload).toEqual({ query: 'from:x', maxResults: 10 });
    const sent = (
      await send('post', '/experts/email/tasks/send', {
        input: { to: 'a@b.example', subject: 's', body: 'b' },
      }).expect(201)
    ).body as AgentTask;
    expect(sent.payload).toEqual({ to: 'a@b.example', subject: 's', body: 'b' });
  });

  it('refuses the same application twice, as the agent route does', async () => {
    await send('post', '/experts/jobs/tasks/apply', {
      input: { job_url: 'https://www.linkedin.com/jobs/view/111/' },
    }).expect(409);
  });

  it('lists only the tasks of the expert, newest first', async () => {
    const mail = (await get('/experts/email/tasks').expect(200)).body as AgentTask[];
    expect(mail.map((t) => t.kind)).toEqual(['gmail_send', 'gmail_read']);
    const jobs = (await get('/experts/jobs/tasks').expect(200)).body as AgentTask[];
    expect(jobs.every((t) => t.kind.startsWith('linkedin'))).toBe(true);
    expect(jobs.length).toBe(4); // two through each route
    const summary = ((await get('/experts').expect(200)).body as ExpertSummary[]).find(
      (e) => e.id === 'jobs',
    );
    // Waiting means: waiting for the owner. Tasks that go by themselves do not count.
    expect(summary?.waiting).toBe(0);
    await send('put', '/experts/jobs/limits/submit', { mode: 'ask' }).expect(200);
    const asks = ((await get('/experts/jobs/tasks').expect(200)).body as ExpertTaskItem[]).filter(
      (t) => t.held?.kind === 'ask',
    );
    expect(asks.length).toBeGreaterThan(0);
    expect(asks.every((t) => t.task === 'apply')).toBe(true);
    const page = (await get('/experts/jobs').expect(200)).body as ExpertPage;
    expect(page.expert.waiting).toBe(asks.length);
    const allowed = await send('post', `/agent/tasks/${asks[0]?.id}/approve`).expect(201);
    expect((allowed.body as AgentTask).held).toBeUndefined();
    await owner.agent
      .post(`/api/agent/tasks/${asks[0]?.id}/approve`)
      .set('Origin', origin)
      .expect(403);
    await send('delete', '/experts/jobs/limits/submit').expect(200);
  });

  it('refuses new starts while an expert is off', async () => {
    await send('patch', '/experts/email', { on: false }).expect(200);
    const refused = await send('post', '/experts/email/tasks/read', {
      input: { query: 'x' },
    }).expect(409);
    expect(JSON.stringify(refused.body)).toContain('switched off');
    const check = (
      await send('post', '/experts/email/tasks/read/check', { input: { query: 'x' } }).expect(201)
    ).body as TaskCheck;
    expect(check.decision).toBe('refuse');
    await send('patch', '/experts/email', { on: true }).expect(200);
    await send('patch', '/experts/email', { on: 'yes' }).expect(400);
    expect(audits('expert.switched')).toBeGreaterThanOrEqual(2);
  });

  it('saves settings that fit the schema and refuses others', async () => {
    const page = (
      await send('put', '/experts/jobs/settings', {
        values: { work_model: 'Remote', avoid: ['Acme'] },
      }).expect(200)
    ).body as ExpertPage;
    expect(page.settings?.values).toEqual({ work_model: 'Remote', avoid: ['Acme'] });
    await send('put', '/experts/jobs/settings', { values: { work_model: 'Moon' } }).expect(400);
    await send('put', '/experts/jobs/settings', { values: { surprise: 1 } }).expect(400);
    await send('put', '/experts/email/settings', { values: {} }).expect(409);
    expect(audits('expert.settings')).toBe(1);
  });

  it('applies on company websites only with a CV the owner chose', async () => {
    const input = { job_url: 'https://careers.example-gmbh.com/jobs/7' };
    const task = '/experts/jobs/tasks/apply-company';
    const check = async (): Promise<TaskCheck> =>
      (await send('post', `${task}/check`, { input }).expect(201)).body as TaskCheck;
    expect(await check()).toMatchObject({
      decision: 'refuse',
      sentence: expect.stringContaining('No file is chosen for "Your CV"') as string,
    });
    const refused = await send('post', task, { input }).expect(409);
    expect(JSON.stringify(refused.body)).toContain('under Settings');
    const unknown = { values: { cv: 'not-a-document' } };
    await send('put', '/experts/jobs/settings', unknown).expect(400);

    const added = await owner.agent
      .post('/api/documents/upload')
      .set('Origin', origin)
      .set('X-CSRF-Token', owner.csrfToken)
      .attach('file', Buffer.from('Made-up CV'), {
        filename: 'example-cv.txt',
        contentType: 'text/plain',
      })
      .expect(201);
    const cv = (added.body as { vaultFileId: string }).vaultFileId;
    await send('put', '/experts/jobs/settings', { values: { cv } }).expect(200);
    expect((await check()).decision).toBe('alone');
  });

  describe('limits', () => {
    it('saves the owner’s rule, repeats it as a sentence and audits it', async () => {
      const before = audits('expert.limit.set');
      const money = {
        mode: 'alone',
        money: { currency: 'EUR', perAction: 3000, perMonth: 10000 },
        sites: ['shop.example'],
      };
      const page = (await send('put', '/experts/shopping/limits/pay', money).expect(200))
        .body as ExpertPage;
      const row = page.limits.find((l) => l.effect === 'pay');
      expect(row?.from).toBe('expert');
      expect(row?.rule).toEqual(money);
      expect(row?.sentence).toBe(
        'Spends money alone, up to 30.00 EUR each time, at most 100.00 EUR a month, only on shop.example. Otherwise it asks.',
      );
      expect(row?.used.money).toEqual({ today: 0, month: 0 });
      expect(audits('expert.limit.set')).toBe(before + 1);
    });

    it('goes back to the start', async () => {
      const before = audits('expert.limit.reset');
      const page = (await send('delete', '/experts/shopping/limits/pay').expect(200))
        .body as ExpertPage;
      const row = page.limits.find((l) => l.effect === 'pay');
      expect(row).toMatchObject({ from: 'start', rule: { mode: 'ask' } });
      expect(audits('expert.limit.reset')).toBe(before + 1);
    });

    it('refuses a control the effect does not have', async () => {
      await send('put', '/experts/shopping/limits/pay', { mode: 'alone', perDay: 3 }).expect(400);
      await send('put', '/experts/jobs/limits/submit', {
        mode: 'alone',
        money: { currency: 'EUR', perDay: 5 },
      }).expect(400);
      await send('put', '/experts/jobs/limits/outgoing', {
        mode: 'alone',
        sites: ['x.example'],
      }).expect(400);
      await send('put', '/experts/jobs/limits/submit', { mode: 'alone', surprise: true }).expect(
        400,
      );
    });

    it('refuses an effect the expert does not have, and an unknown one', async () => {
      await send('put', '/experts/shopping/limits/submit', { mode: 'ask' }).expect(404);
      await send('put', '/experts/shopping/limits/telepathy', { mode: 'ask' }).expect(404);
    });

    it('never lets signing or accepting be alone', async () => {
      await send('put', '/experts/shopping/limits/commit', { mode: 'alone' }).expect(400);
      const ok = (await send('put', '/experts/shopping/limits/commit', { mode: 'ask' }).expect(200))
        .body as ExpertPage;
      expect(ok.limits.find((l) => l.effect === 'commit')?.sentence).toBe(
        'Signs or accepts contracts: asks every time.',
      );
    });

    it('edits the one total for all experts through the row `outgoing`', async () => {
      const total = {
        mode: 'alone',
        perDay: 5,
        minSecondsBetween: 30,
        breakAfter: { count: 4, minutes: 10 },
      };
      await send('put', '/experts/shopping/limits/outgoing', { mode: 'alone', perDay: 5 }).expect(
        400,
      );
      await send('put', '/experts/shopping/limits/outgoing', { ...total, perDay: 501 }).expect(400);
      await send('put', '/experts/shopping/limits/outgoing', total).expect(200);
      // The Agent board shows the same numbers, and a change there shows up here.
      expect((await get('/agent/settings').expect(200)).body).toMatchObject({
        dailyCap: 5,
        pacingSeconds: 30,
        breakAfter: 4,
        breakMinutes: 10,
      });
      await send('patch', '/agent/settings', { dailyCap: 7 }).expect(200);
      const changed = (await get('/experts/email').expect(200)).body as ExpertPage;
      expect(changed.limits.find((l) => l.effect === 'outgoing')?.rule.perDay).toBe(7);
      await send('patch', '/agent/settings', { dailyCap: 5 }).expect(200);
      const jobs = (await get('/experts/jobs').expect(200)).body as ExpertPage;
      const row = jobs.limits.find((l) => l.effect === 'outgoing');
      expect(row).toMatchObject({ from: 'all', rule: total });
      expect(
        (
          db.prepare("SELECT COUNT(*) AS n FROM limit_rule WHERE effect = 'outgoing'").get() as {
            n: number;
          }
        ).n,
      ).toBe(1);
      const reset = (await send('delete', '/experts/jobs/limits/outgoing').expect(200))
        .body as ExpertPage;
      expect(reset.limits.find((l) => l.effect === 'outgoing')).toMatchObject({
        from: 'start',
        rule: { mode: 'alone', perDay: 20, minSecondsBetween: 60 },
      });
    });

    it('shows the suggestion of the expert until the owner sets a rule', async () => {
      const page = (await get('/experts/email').expect(200)).body as ExpertPage;
      const row = page.limits.find((l) => l.effect === 'communicate');
      expect(row?.suggestion).toEqual({ mode: 'alone', perDay: 10 });
      const after = (
        await send('put', '/experts/email/limits/communicate', {
          mode: 'alone',
          perDay: 50,
        }).expect(200)
      ).body as ExpertPage;
      expect(after.limits.find((l) => l.effect === 'communicate')?.suggestion).toBeNull();
      await send('delete', '/experts/email/limits/communicate').expect(200);
    });
  });

  describe('reports', () => {
    it('counts what the ledger confirmed, from this expert only', async () => {
      const task = agentService.claim().task as AgentTask;
      // The oldest queued task is the first one queued above.
      expect(task.kind).toBe('linkedin_search');
      agentService.complete(task.id, { summary: 'ok', found: 0 });
      // Run one application through the gate by hand: permit, then complete.
      db.prepare("UPDATE agent_task SET status = 'queued' WHERE id = ?").run(task.id);
      const applyId = (
        db.prepare("SELECT id FROM agent_task WHERE kind = 'linkedin_apply' LIMIT 1").get() as {
          id: string;
        }
      ).id;
      db.prepare(
        "UPDATE agent_task SET status = 'cancelled' WHERE id <> ? AND status = 'queued'",
      ).run(applyId);
      const claimed = agentService.claim().task as AgentTask;
      expect(claimed.id).toBe(applyId);
      expect(agentService.permit(applyId).ok).toBe(true);
      agentService.complete(applyId, {
        summary: 'applied',
        title: 'Engineer',
        company: 'Example Ltd',
        assumed: [{ question: 'Salary', answer: '60000' }],
      });

      const report = (await get('/experts/jobs/reports/applications').expect(200))
        .body as ReportData;
      expect(report.entries).toBe(2); // one confirmed row and one result
      expect(report.unclear).toBe(0);
      const first = report.blocks[0];
      expect(first).toMatchObject({
        type: 'number',
        label: 'Applications sent',
        value: 1,
        origin: 'app',
      });
      expect(report.blocks.find((b) => b.type === 'table')).toMatchObject({
        origin: 'expert',
        rows: [{ title: 'Engineer', company: 'Example Ltd' }],
      });
      const email = (await get('/experts/email/reports/messages').expect(200)).body as ReportData;
      expect(email.blocks[0]).toMatchObject({ type: 'number', value: 0 });
      expect(email.entries).toBe(0);
    });

    it('serves a standard report when an expert has no report files, and refuses bad requests', async () => {
      await get('/experts/shopping/reports/spending?month=2026-13').expect(400);
      await get('/experts/shopping/reports/other').expect(404);
      const data = (await get('/experts/shopping/reports/spending?month=2026-01').expect(200))
        .body as ReportData;
      expect(data.month).toBe('2026-01');
      expect(data.entries).toBe(0);
    });
  });
});

describe('roles and rules of the owner', () => {
  const role = {
    name: 'Recruiting contact',
    duty: 'Keeps in touch with hiring managers. Friendly and short.',
    sites: ['www.linkedin.com'],
    may: ['communicate'],
    mode: 'alone',
    perDay: 4,
  };

  it('makes a role with its own page, limits and task, and runs it like any expert', async () => {
    const page = (await send('post', '/experts', role).expect(201)).body as ExpertPage;
    expect(page.expert).toMatchObject({ id: 'recruiting-contact', on: true, version: '1.0.0' });
    expect(page.expert.summary).toBe('Keeps in touch with hiring managers.');
    expect(page.limits.find((l) => l.effect === 'communicate')?.rule).toEqual({
      mode: 'alone',
      perDay: 4,
    });
    const task = (
      await send('post', '/experts/recruiting-contact/tasks/work', {
        input: { what: 'Connect with two people', count: 2 },
      }).expect(201)
    ).body as AgentTask;
    expect(task).toMatchObject({ kind: 'expert_task', about: { expertName: role.name } });
    const tooMany = { input: { what: 'x', count: 500 } };
    await send('post', '/experts/recruiting-contact/tasks/work', tooMany).expect(400);

    // A limit set on the Limits page is not loosened by a change of the words.
    const strict = { mode: 'blocked', perDay: 1 };
    const limited = (
      await send('put', '/experts/recruiting-contact/limits/communicate', strict).expect(200)
    ).body as ExpertPage;
    const reworded = { ...limited.role, duty: 'Writes short messages.' };
    const kept = (await send('put', '/experts/recruiting-contact/role', reworded).expect(200))
      .body as ExpertPage;
    expect(kept.limits.find((l) => l.effect === 'communicate')?.rule).toEqual(strict);

    const changed = (
      await send('put', '/experts/recruiting-contact/role', {
        ...role,
        duty: 'Only looks.',
      }).expect(200)
    ).body as ExpertPage;
    expect(changed.expert).toMatchObject({ version: '1.2.0', summary: 'Only looks.' });

    await send('delete', '/experts/recruiting-contact/role').expect(200);
    await get('/experts/recruiting-contact').expect(404);
    const left = ((await get('/agent/tasks').expect(200)).body as AgentTask[]).find(
      (t) => t.id === task.id,
    );
    expect(left?.status).toBe('cancelled');
  });

  it('refuses a role without a website, and does not change experts that came with the app', async () => {
    await send('post', '/experts', { ...role, sites: ['not a host'] }).expect(400);
    await send('post', '/experts', { ...role, may: ['pay'] }).expect(400);
    await send('put', '/experts/jobs/role', role).expect(409);
    await send('delete', '/experts/jobs/role').expect(409);
  });

  it('keeps rules for one expert and for all', async () => {
    await send('put', '/rules', { rules: ['Be polite'] }).expect(200);
    const page = (
      await send('put', '/experts/jobs/rules', { rules: ['Never apply at Example GmbH'] }).expect(
        200,
      )
    ).body as ExpertPage;
    expect(page.rules).toEqual({ own: ['Never apply at Example GmbH'], general: ['Be polite'] });
    await send('put', '/rules', { rules: [''] }).expect(400);
    expect((await get('/rules').expect(200)).body).toEqual({ rules: ['Be polite'] });
    expect(audits('expert.rules')).toBe(2);
  });
});

describe('the expert file', () => {
  type Files = ExpertFiles['files'];
  const edit = (files: Files, path: string, change: (text: string) => string): Files =>
    files.map((f) => (f.path === path ? { path, text: change(f.text) } : f));
  const filesOf = async (id: string): Promise<ExpertFiles> =>
    (await get(`/experts/${id}/files`).expect(200)).body as ExpertFiles;

  it('shows the files of every expert, and only lets own ones be changed', async () => {
    const network = await filesOf('network');
    expect(network).toMatchObject({ origin: 'builtin', canGoBack: false });
    expect(network.files[0]?.path).toBe('manifest.json');
    const source = { files: network.files };
    await send('put', '/experts/network/files', { source }).expect(409);
    await send('delete', '/experts/network/files').expect(409);
    const check = (await send('post', '/experts/files/check', { source }).expect(200))
      .body as ExpertCheck;
    expect(check.problems[0]).toMatch(/already have/);
    await send('post', '/experts/files', { source }).expect(400);
    await request(server).get('/api/experts/network/files').expect(401);
  });

  it('goes the whole way: take along, install, change, go back, remove', async () => {
    const copied = (await send('post', '/experts/network/copy', { name: 'My people' }).expect(201))
      .body as ExpertPage;
    expect(copied).toMatchObject({ origin: 'own', expert: { id: 'my-people', on: false } });

    const packed = (
      await get('/experts/my-people/download')
        .buffer(true)
        .parse((res, done) => {
          const parts: Buffer[] = [];
          res.on('data', (part: Buffer) => parts.push(part));
          res.on('end', () => done(null, Buffer.concat(parts)));
        })
        .expect('Content-Disposition', /my-people\.expert/)
        .expect(200)
    ).body as Buffer;
    await send('delete', '/experts/my-people/files').expect(200);
    await get('/experts/my-people').expect(404);

    const source = { archive: packed.toString('base64') };
    const check = (await send('post', '/experts/files/check', { source }).expect(200))
      .body as ExpertCheck;
    expect(check).toMatchObject({ problems: [], replaces: null, about: { name: 'My people' } });
    expect(check.about?.asks).toContain('open www.linkedin.com');
    expect(audits('expert.installed')).toBe(0);
    const installed = (await send('post', '/experts/files', { source }).expect(201))
      .body as ExpertPage;
    expect(installed.expert.on).toBe(false);

    // A change that asks for nothing new is saved at once; more than that needs a yes.
    const { files } = await filesOf('my-people');
    const words = edit(files, 'content/instructions.md', (t) => `${t}\nBe brief.\n`);
    await send('put', '/experts/my-people/files', { source: { files: words } }).expect(200);
    const wider = edit(words, 'manifest.json', (t) =>
      t
        .replace('"www.linkedin.com"', '"www.linkedin.com", "www.example.org"')
        .replace('"perDay": 15', '"perDay": 90'),
    );
    const seen = (
      await send('post', '/experts/files/check', { source: { files: wider }, id: 'my-people' })
    ).body as ExpertCheck;
    expect(seen.newAsks).toEqual([
      'open www.example.org',
      'send messages more often or more freely than before',
    ]);
    await send('put', '/experts/my-people/files', { source: { files: wider } }).expect(409);
    await send('put', '/experts/my-people/files', {
      source: { files: wider },
      accept: true,
    }).expect(200);

    // Broken files and another id are refused, and nothing is lost.
    for (const broken of [
      edit(words, 'manifest.json', (t) => t.slice(0, 40)),
      edit(words, 'manifest.json', (t) => t.replace('"my-people"', '"other-people"')),
      [...words, { path: 'content/../../x', text: 'a' }],
    ]) {
      await send('put', '/experts/my-people/files', { source: { files: broken } }).expect(400);
    }
    const back = (await send('post', '/experts/my-people/back').expect(200)).body as ExpertPage;
    expect(back.permissions.sites).toEqual(['www.linkedin.com']);
    expect((await filesOf('my-people')).files).toEqual(words);

    await send('delete', '/experts/my-people/files').expect(200);
    await get('/experts/my-people/files').expect(404);
  });

  it('stays as it is while one of its tasks runs, and forgets limits and times of an earlier expert', async () => {
    await send('post', '/experts/network/copy', { name: 'Busy' }).expect(201);
    await send('patch', '/experts/busy', { on: true }).expect(200);
    const order = {
      expert: 'busy',
      task: 'find',
      input: { who: 'Recruiters' },
      when: { kind: 'weekly', days: ['mon'], time: '09:00' },
    };
    await request(server).get('/api/schedules').expect(401);
    await owner.agent.post('/api/schedules').set('Origin', origin).send(order).expect(403);
    await send('post', '/schedules', { ...order, when: { kind: 'weekly' } }).expect(400);
    const plan = (await send('post', '/schedules', order).expect(201)).body as ScheduleView;
    expect(plan.sentence).toBe('Every Monday at 09:00');
    await send('patch', `/schedules/${plan.id}`, { on: false }).expect(200);
    expect((await get('/schedules').expect(200)).body).toMatchObject([{ on: false }]);
    await send('put', '/experts/busy/limits/communicate', { mode: 'alone', perDay: 400 }).expect(
      200,
    );
    const task = (
      await send('post', '/experts/busy/tasks/find', { input: { who: 'Recruiters' } }).expect(201)
    ).body as AgentTask;
    db.prepare(`UPDATE agent_task SET status = 'running' WHERE id = ?`).run(task.id);
    const { files } = await filesOf('busy');
    const changed = edit(files, 'content/instructions.md', (t) => `${t}\nMore.\n`);
    await send('put', '/experts/busy/files', { source: { files: changed } }).expect(409);
    await send('delete', '/experts/busy/files').expect(409);
    db.prepare(`UPDATE agent_task SET status = 'cancelled' WHERE id = ?`).run(task.id);
    await send('delete', '/experts/busy/files').expect(200);
    const again = (await send('post', '/experts/files', { source: { files } }).expect(201))
      .body as ExpertPage;
    expect(again.limits.find((l) => l.effect === 'communicate')?.rule.perDay).not.toBe(400);
    expect((await get('/schedules').expect(200)).body).toEqual([]);
    await send('delete', '/experts/busy/files').expect(200);
  });
});
