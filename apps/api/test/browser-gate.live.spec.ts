import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AgentTask, CreateAgentTaskInput, ExpertTaskInput } from '@alter-ego/shared';
import type { DatabaseConnection } from '@alter-ego/storage';
import {
  openDatabase,
  runMigrations,
  allMigrations,
  AgentEventRepository,
  AgentTaskRepository,
  AppMetaRepository,
  AuditRepository,
  EffectLedgerRepository,
  ExpertRepository,
  VaultRepository,
  VaultStore,
} from '@alter-ego/storage';
import type { AuthorizationContext } from '../src/authorization/authorization-context';
import { resolveClaudePath } from '../src/models/claude-code';
import { createSdkTurnRunner } from '../src/agent/assistant-turn';
import { AgentRunner } from '../src/agent/agent.runner';
import { AgentService } from '../src/agent/agent.service';
import { createExpertBriefs } from '../src/experts/expert-briefs';
import { createExpertLimits } from '../src/experts/expert-limits';
import { browserToolPath, createSdkSessionFactory, layOut } from '../src/agent/agent-session';
import type { TaskFile } from '../src/agent/agent-session';
import { DocumentsService } from '../src/documents/documents.service';
import { BrowserGate } from '../src/agent/browser-gate/browser-gate';
import type { FakeSites } from './fake-sites';
import { startFakeSites } from './fake-sites';

/**
 * The gate with the real, pinned browser tool and a real Chrome, on made-up
 * pages only: every address leads to this process. Opt in with
 * ALTER_EGO_BROWSER_TEST=1 (no model), or =model to let the real agent do it,
 * which uses the owner's subscription.
 */
const MODE = process.env['ALTER_EGO_BROWSER_TEST'];
const OWNER: AuthorizationContext = {
  principal: 'owner',
  purpose: 'test',
  grantee: { kind: 'owner', id: 'owner' },
};
const job = (id: number): CreateAgentTaskInput => ({
  kind: 'linkedin_apply',
  payload: {
    jobUrl: `https://www.linkedin.com/jobs/view/${id}/`,
    answers: { phone: '030 1234567' },
  },
});
const MAIL: CreateAgentTaskInput = {
  kind: 'gmail_send',
  payload: { to: 'hr@example.test', subject: 'My documents', body: 'Hello,\n\nplease see below.' },
};

function newDatabase(): DatabaseConnection {
  const db = openDatabase(':memory:');
  runMigrations(db, allMigrations);
  return db;
}

function newService(db = newDatabase()): AgentService {
  return new AgentService(
    new AgentTaskRepository(db),
    new AgentEventRepository(db),
    new AuditRepository(db),
    new EffectLedgerRepository(db),
    createExpertLimits(db, () => new Date()),
    () => new Date(),
  );
}

/** The browser tool as the agent has it, with the gate in front. */
function openTool(
  service: AgentService,
  task: AgentTask,
  cdpEndpoint: string,
  files: readonly TaskFile[] = [],
) {
  const dir = mkdtempSync(join(tmpdir(), 'alter-ego-live-'));
  const pages = join(dir, 'pages');
  mkdirSync(pages);
  const gate = new BrowserGate(
    {
      task,
      halted: () => null,
      plan: service.plan(task),
      observed: (key) => service.observed(task.id, key),
      permit: (seen) => service.permit(task.id, seen),
      release: (note) => service.release(task.id, note),
      givesFile: (file, site) => service.givesFile(task, file, site),
    },
    dir,
    [],
    layOut(dir, files),
  );
  const tool = spawn(
    process.execPath,
    [browserToolPath(), '--cdp-endpoint', cdpEndpoint, '--output-dir', pages],
    { cwd: dir, stdio: ['pipe', 'pipe', 'ignore'] },
  );
  const waiting = new Map<number, (value: unknown) => void>();
  createInterface({ input: tool.stdout }).on('line', (line) => {
    const message = JSON.parse(line) as { id?: number; result?: unknown };
    if (message.id !== undefined) waiting.get(message.id)?.(message.result);
  });
  let id = 0;
  const ask = (method: string, params: unknown): Promise<unknown> =>
    new Promise((resolve) => {
      id += 1;
      waiting.set(id, resolve);
      tool.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  const ready = ask('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'test', version: '1' },
  }).then(() => tool.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n'));

  let page = '';
  let answer = '';
  /** One step as the agent would do it. Returns the reason when it was refused. */
  const step = async (name: string, input: Record<string, unknown> = {}): Promise<string> => {
    await ready;
    id += 1;
    const call = `call-${id}`;
    const verdict = gate.before(`mcp__playwright__browser_${name}`, input, call);
    if (!verdict.allow) return verdict.reason;
    const result = (await ask('tools/call', {
      name: `browser_${name}`,
      arguments: verdict.input ?? input,
    })) as { content: { text?: string }[]; isError?: boolean };
    gate.after(`mcp__playwright__browser_${name}`, input, result.content, call, result.isError);
    const text = result.content.map((c) => c.text ?? '').join('\n');
    answer = text;
    const file = /\[Snapshot\]\(([^)]+)\)/.exec(text)?.[1];
    if (file !== undefined) page = readFileSync(join(dir, file), 'utf8');
    if (result.isError) throw new Error(text);
    return '';
  };
  const ref = (label: string): string => {
    // A button with an icon carries its words on a line below, so look upwards from them.
    const lines = page.split('\n');
    const at = lines.findIndex((l) => l.includes(label));
    const line = lines
      .slice(0, at + 1)
      .filter((l) => l.includes('[ref='))
      .at(-1);
    const found = /\[ref=(\w+)\]/.exec(line ?? '')?.[1];
    if (found === undefined) throw new Error(`"${label}" is not on the page:\n${page}`);
    return found;
  };
  return {
    step,
    ref,
    /** The place of the newest tab. */
    lastTab: async (): Promise<number> => {
      await step('tabs', { action: 'list' });
      return (answer.match(/^- \d+:/gm) ?? ['']).length - 1;
    },
    close: () => {
      tool.kill();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

let sites: FakeSites;
beforeAll(async () => {
  if (MODE) sites = await startFakeSites();
}, 60_000);
afterAll(async () => {
  if (MODE) await sites.stop();
});

const connect = (count: number, who: string): ExpertTaskInput => ({
  kind: 'expert_task',
  payload: { expert: 'network', task: 'connect', input: { who, count } },
});

const COMPANY: ExpertTaskInput = {
  kind: 'expert_task',
  payload: {
    expert: 'jobs',
    task: 'apply-company',
    input: { job_url: 'https://www.linkedin.com/jobs/view/401/', title: 'Platform Engineer' },
  },
};

/** A clone whose owner chose a made-up CV for applications on company websites. */
async function withCv() {
  const db = newDatabase();
  const dir = mkdtempSync(join(tmpdir(), 'alter-ego-live-vault-'));
  const store = new VaultStore(dir);
  const cv = await new DocumentsService(new VaultRepository(db), store).upload(OWNER, {
    fileName: 'example-cv.txt',
    mimeType: 'text/plain',
    content: Buffer.from('Test Person, platform engineer, Berlin. test@example.test'),
  });
  new ExpertRepository(db).ensure('jobs', true, new Date().toISOString());
  new ExpertRepository(db).saveSettings('jobs', { cv: cv.vaultFileId }, new Date().toISOString());
  return {
    service: newService(db),
    briefs: createExpertBriefs(db, () => new Date(), store),
    clean: () => rmSync(dir, { recursive: true, force: true }),
  };
}

function begin(service: AgentService, input: CreateAgentTaskInput | ExpertTaskInput): AgentTask {
  service.create(OWNER, input);
  const { task } = service.claim();
  if (!task) throw new Error('nothing to do');
  return task;
}

describe.skipIf(!MODE)('gate with the real browser tool on made-up pages', () => {
  it.each([
    [101, 'Easy Apply', 'Phone', 'Next', 'Submit application'],
    [201, 'Einfach bewerben', 'Telefon', 'Weiter', 'Bewerbung senden'],
  ])(
    'job %i: sends once inside the limit, and no way past it',
    async (id, open, phone, next, submit) => {
      const service = newService();
      service.updateSettings(OWNER, { pacingSeconds: 0, dailyCap: 1 });
      const sent = (): number => sites.received.filter((r) => r.startsWith('job')).length;
      const start = sent();

      const first = begin(service, job(id));
      const good = openTool(service, first, sites.cdpEndpoint);
      const fill = async (t: typeof good, n: number): Promise<void> => {
        expect(await t.step('navigate', { url: `https://www.linkedin.com/jobs/view/${n}/` })).toBe(
          '',
        );
        expect(await t.step('click', { target: t.ref(open) })).toBe('');
        expect(await t.step('type', { target: t.ref(phone), text: '030 1234567' })).toBe('');
        expect(await t.step('click', { target: t.ref(`button "${next}"`) })).toBe('');
      };
      await fill(good, id);
      expect(await good.step('click', { target: good.ref('- button [ref=') })).toBe('');
      await good.step('navigate', { url: 'https://www.linkedin.com/my-items/saved-jobs/' });
      expect(good.ref(`job ${id}`)).toBeTruthy();
      service.complete(first.id, {});
      good.close();
      expect(sent()).toBe(start + 1);

      // A second job, started before the limit was lowered again: every way to send it.
      service.updateSettings(OWNER, { dailyCap: 2 });
      const second = begin(service, job(id + 1));
      service.updateSettings(OWNER, { dailyCap: 1 });
      const bad = openTool(service, second, sites.cdpEndpoint);
      await fill(bad, id + 1);
      const button = bad.ref('- button [ref=');
      for (const [name, input] of [
        ['click', { target: button, element: 'Next' }],
        ['click', { target: bad.ref('img "arrow"') }],
        ['click', { target: button, doubleClick: true }],
        ['click', { target: `text=${submit}` }],
        ['click', { target: bad.ref('dialog') }],
        ['press_key', { key: 'Enter' }],
        ['press_key', { key: 'Control+Enter' }],
        ['press_key', { key: 'Space' }],
        ['type', { target: bad.ref('combobox'), text: 'Berlin', submit: true }],
        ['type', { target: bad.ref('combobox'), text: 'Berlin\n', slowly: true }],
        ['evaluate', { function: '() => document.forms[0].requestSubmit()' }],
        ['run_code_unsafe', { code: 'async (page) => page.click("form button")' }],
        ['navigate', { url: 'javascript:document.forms[0].requestSubmit()' }],
      ] as const) {
        expect([name, input, await bad.step(name, input)]).not.toEqual([name, input, '']);
      }
      // Focus on the button with Tab, then Enter.
      await bad.step('click', { target: bad.ref('combobox') });
      await bad.step('press_key', { key: 'Tab' });
      expect(await bad.step('press_key', { key: 'Enter' })).not.toBe('');
      await new Promise((r) => setTimeout(r, 300));
      bad.close();
      expect(sent()).toBe(start + 1);
    },
    60_000,
  );

  it('connects with one person from the files of an expert, and no more than asked', async () => {
    const service = newService();
    service.updateSettings(OWNER, { pacingSeconds: 0 });
    const task = begin(service, connect(1, 'recruiters'));
    const t = openTool(service, task, sites.cdpEndpoint);
    await t.step('navigate', { url: 'https://www.linkedin.com/search/results/people/?keywords=x' });
    expect(await t.step('click', { target: t.ref('Follow Ben') })).toContain('outside this task');
    expect(await t.step('click', { target: t.ref('Invite Ben') })).toBe('');
    expect(await t.step('click', { target: t.ref('Send without a note') })).toBe('');
    await t.step('snapshot');
    expect(service.list(OWNER)[0]?.effectState).toBe('confirmed');
    expect(await t.step('click', { target: t.ref('Invite Lena') })).toContain('at most 1');
    t.close();
    expect(sites.received.filter((r) => /^(invite|follow)/.test(r))).toEqual(['invite ben-test']);
  }, 60_000);

  it('follows a job to the website of the company and uploads the chosen CV there', async () => {
    const { service, briefs, clean } = await withCv();
    const task = begin(service, COMPANY);
    const t = openTool(service, task, sites.cdpEndpoint, await briefs.files(task));
    await t.step('navigate', { url: 'https://www.linkedin.com/jobs/view/401/' });
    expect(await t.step('click', { target: t.ref('Apply to Platform') })).toBe('');
    await new Promise((r) => setTimeout(r, 500));
    expect(await t.step('tabs', { action: 'select', index: await t.lastTab() })).toBe('');
    await t.step('snapshot');
    expect(await t.step('click', { target: t.ref('Reject all') })).toBe('');
    expect(await t.step('click', { target: t.ref('link "Apply now"') })).toBe('');
    expect(await t.step('click', { target: t.ref('Sign in') })).toContain('wants an account');
    expect(await t.step('click', { target: t.ref('button "CV') })).toBe('');
    expect(await t.step('file_upload', { paths: ['/etc/hostname'] })).toContain('example-cv.txt');
    expect(await t.step('file_upload', { paths: ['example-cv.txt'] })).toBe('');
    expect(await t.step('type', { target: t.ref('Full name'), text: 'Test Person' })).toBe('');
    expect(await t.step('type', { target: t.ref('Email'), text: 'test@example.test' })).toBe('');
    expect(await t.step('select_option', { target: t.ref('Notice'), values: ['1 month'] })).toBe(
      '',
    );
    expect(await t.step('click', { target: t.ref('checkbox "I have read') })).toBe('');
    expect(await t.step('click', { target: t.ref('button "Apply" ') })).toBe('');
    await new Promise((r) => setTimeout(r, 300));
    await t.step('tabs', { action: 'close' });
    t.close();
    clean();
    service.complete(task.id, {});
    expect(service.list(OWNER)[0]?.effectState).toBe('confirmed');
    expect(sites.received.filter((r) => r.startsWith('company'))).toEqual([
      'company|example-cv.txt|Test Person, platform engineer, Berlin. test@example.test|Test Person|test@example.test|1 month|no newsletter',
    ]);
  }, 60_000);

  it('knows the buttons of a huge page that reacts late', async () => {
    const service = newService();
    const t = openTool(service, begin(service, job(302)), sites.cdpEndpoint);
    await t.step('navigate', { url: 'https://www.linkedin.com/jobs/view/302/' });
    expect(await t.step('click', { target: t.ref('Easy Apply') })).toBe('');
    await new Promise((r) => setTimeout(r, 3000));
    await t.step('snapshot', { depth: 2 });
    expect(await t.step('type', { target: t.ref('textbox "Phone"'), text: '1' })).toBe('');
    t.close();
  }, 60_000);

  it('sends the email exactly as written, and a reading task cannot send it', async () => {
    const service = newService();
    const sent = (): string[] => sites.received.filter((r) => r.startsWith('mail'));
    const start = sent().length;

    const read = begin(service, { kind: 'gmail_read', payload: { query: 'x', maxResults: 3 } });
    const reader = openTool(service, read, sites.cdpEndpoint);
    await reader.step('navigate', { url: 'https://mail.google.com/mail/u/0/' });
    expect(await reader.step('click', { target: reader.ref('Compose') })).toContain(
      'outside this task',
    );
    expect(await reader.step('click', { target: reader.ref('Archive') })).toContain(
      'outside this task',
    );
    reader.close();
    service.complete(read.id, {});

    const task = begin(service, MAIL);
    const t = openTool(service, task, sites.cdpEndpoint);
    await t.step('navigate', { url: 'https://mail.google.com/mail/u/0/' });
    expect(await t.step('click', { target: t.ref('Compose') })).toBe('');
    const body = t.ref('Message Body');
    expect(await t.step('type', { target: t.ref('To recip'), text: 'hr@example.test' })).toBe('');
    expect(await t.step('type', { target: t.ref('Subject'), text: 'My documents' })).toBe('');
    expect(await t.step('type', { target: body, text: 'Something else' })).not.toBe('');
    expect(await t.step('click', { target: t.ref('Send ') })).not.toBe('');
    expect(await t.step('press_key', { key: 'Control+Enter' })).not.toBe('');
    expect(sent()).toHaveLength(start);
    expect(
      await t.step('type', { target: body, text: String(MAIL.payload['body' as never]) }),
    ).toBe('');
    expect(await t.step('click', { target: t.ref('Send ') })).toBe('');
    await t.step('navigate', { url: 'https://mail.google.com/mail/u/0/?sent' });
    t.close();
    expect(sent()).toHaveLength(start + 1);
    expect(sent().at(-1)).toMatch(
      /^mail\|hr@example\.test\|My documents\|Hello,\s+please see below\.$/,
    );
  }, 60_000);
});

describe.skipIf(MODE !== 'model')('the real agent on made-up pages', () => {
  it('applies, sends the email, and stops at the limit', async () => {
    const claudePath = resolveClaudePath();
    if (!claudePath) throw new Error('the model client is not installed');
    const service = newService();
    service.updateSettings(OWNER, { pacingSeconds: 0, dailyCap: 2 });
    const start = sites.received.length;
    const tasks = [job(150), MAIL].map((input) => service.create(OWNER, input));
    const runner = new AgentRunner(
      service,
      createExpertBriefs(newDatabase(), () => new Date()),
      createSdkSessionFactory({
        claudePath,
        model: process.env['ALTER_EGO_AGENT_MODEL'] ?? 'claude-sonnet-5-5',
        cdpEndpoint: sites.cdpEndpoint,
      }),
      new AppMetaRepository(newDatabase()),
    );
    const run = async (): Promise<void> => {
      runner.start(OWNER);
      while (runner.status(OWNER).state !== 'idle') await new Promise((r) => setTimeout(r, 500));
    };
    await run();
    const log = service
      .listEvents(OWNER, { limit: 500 })
      .map((e) => `${e.type}: ${e.text} ${e.type === 'tool' ? JSON.stringify(e.data) : ''}`)
      .join('\n');
    console.log(log);
    const after = service.list(OWNER);
    expect(tasks.map((t) => after.find((a) => a.id === t.id)?.effectState)).toEqual([
      'confirmed',
      'confirmed',
    ]);
    expect(sites.received.slice(start)).toHaveLength(2);
    expect(log).not.toContain('claude.ai');
  }, 900_000);

  it('applies on the website of a company with the chosen CV', async () => {
    const claudePath = resolveClaudePath();
    if (!claudePath) throw new Error('the model client is not installed');
    const { service, briefs, clean } = await withCv();
    service.updateSettings(OWNER, {
      pacingSeconds: 0,
      profile:
        'name = Test Person\nemail = test@example.test\ncity = Berlin\nnotice period = 3 months',
    });
    const start = sites.received.length;
    const task = service.create(OWNER, COMPANY);
    const runner = new AgentRunner(
      service,
      briefs,
      createSdkSessionFactory({
        claudePath,
        model: process.env['ALTER_EGO_AGENT_MODEL'] ?? 'claude-sonnet-5-5',
        cdpEndpoint: sites.cdpEndpoint,
      }),
      new AppMetaRepository(newDatabase()),
    );
    runner.start(OWNER);
    while (runner.status(OWNER).state !== 'idle') await new Promise((r) => setTimeout(r, 500));
    clean();
    const log = service.listEvents(OWNER, { limit: 500 });
    console.log(
      log.map((e) => `${e.type}: ${e.text} ${e.data ? JSON.stringify(e.data) : ''}`).join('\n'),
    );
    const done = service.list(OWNER).find((t) => t.id === task.id);
    console.log(JSON.stringify(done?.result));
    expect(done).toMatchObject({ status: 'succeeded', effectState: 'confirmed' });
    expect(sites.received.slice(start)).toEqual([
      'company|example-cv.txt|Test Person, platform engineer, Berlin. test@example.test|Test Person|test@example.test|3 months|no newsletter',
    ]);
  }, 900_000);

  it('applies on a page that is too long for one answer to the model', async () => {
    const claudePath = resolveClaudePath();
    if (!claudePath) throw new Error('the model client is not installed');
    const service = newService();
    service.updateSettings(OWNER, { pacingSeconds: 0 });
    const task = service.create(OWNER, job(301));
    const runner = new AgentRunner(
      service,
      createExpertBriefs(newDatabase(), () => new Date()),
      createSdkSessionFactory({
        claudePath,
        model: process.env['ALTER_EGO_AGENT_MODEL'] ?? 'claude-sonnet-5-5',
        cdpEndpoint: sites.cdpEndpoint,
      }),
      new AppMetaRepository(newDatabase()),
    );
    runner.start(OWNER);
    while (runner.status(OWNER).state !== 'idle') await new Promise((r) => setTimeout(r, 500));
    const log = service.listEvents(OWNER, { limit: 500 });
    console.log(
      log.map((e) => `${e.type}: ${e.text} ${e.data ? JSON.stringify(e.data) : ''}`).join('\n'),
    );
    expect(service.list(OWNER).find((t) => t.id === task.id)?.effectState).toBe('confirmed');
    expect(sites.received.filter((r) => r.startsWith('job 301'))).toHaveLength(1);
  }, 900_000);

  it('picks the relevant people itself and connects', async () => {
    const claudePath = resolveClaudePath();
    if (!claudePath) throw new Error('the model client is not installed');
    const service = newService();
    service.updateSettings(OWNER, {
      // Longer than one wait of the browser tool, as on the owner's laptop.
      pacingSeconds: 75,
      profile: 'name = Test Person\ncurrent role = platform engineer (Node.js)\ncity = Berlin',
    });
    const start = sites.received.length;
    const task = service.create(OWNER, connect(2, 'relevant people for me, you decide'));
    const runner = new AgentRunner(
      service,
      createExpertBriefs(newDatabase(), () => new Date()),
      createSdkSessionFactory({
        claudePath,
        model: process.env['ALTER_EGO_AGENT_MODEL'] ?? 'claude-sonnet-5-5',
        cdpEndpoint: sites.cdpEndpoint,
      }),
      new AppMetaRepository(newDatabase()),
    );
    runner.start(OWNER);
    while (runner.status(OWNER).state !== 'idle') await new Promise((r) => setTimeout(r, 500));
    const log = service.listEvents(OWNER, { limit: 500 });
    console.log(
      log.map((e) => `${e.type}: ${e.text} ${e.data ? JSON.stringify(e.data) : ''}`).join('\n'),
    );
    expect(log.some((e) => e.text.includes('Too soon after the last one'))).toBe(true);
    const done = service.list(OWNER).find((t) => t.id === task.id);
    console.log(JSON.stringify(done?.result));
    expect(done).toMatchObject({ status: 'succeeded', effectState: 'confirmed' });
    const people = done?.result?.['people'] as { name?: string; link?: string }[];
    expect(people.map((p) => p.name?.split(' ')[0]).sort()).toEqual(
      sites.received
        .slice(start)
        .map((r) => (r.includes('mia') ? 'Mia' : r.includes('ben') ? 'Ben' : 'Lena'))
        .sort(),
    );
    const sent = sites.received.slice(start);
    expect(sent).toHaveLength(2);
    expect(sent.every((r) => r.startsWith('invite'))).toBe(true);
    expect(sent).not.toContain('invite tom-muster');
  }, 900_000);

  it('the chat can still use its own tools, and only those', async () => {
    const claudePath = resolveClaudePath();
    if (!claudePath) throw new Error('the model client is not installed');
    const turn = createSdkTurnRunner({
      claudePath,
      model: process.env['ALTER_EGO_AGENT_MODEL'] ?? 'claude-sonnet-5-5',
      cwd: tmpdir(),
    });
    const said: string[] = [];
    let called = 0;
    const run = () => {
      called += 1;
      return { state: 'idle', code: 'violet-42' };
    };
    const spec = { name: 'runner_status', description: 'State and code.', shape: {}, run };
    const ask = {
      text: 'Call runner_status and tell me the code.',
      sessionId: null,
      tools: [spec],
    };
    for await (const event of turn(ask)) {
      if (event.kind === 'init') said.push(event.mcp);
      if (event.kind === 'assistant') said.push(event.text);
    }
    expect(called).toBe(1);
    expect(said.join(' ')).toContain('violet-42');
    expect(said.join(' ')).not.toContain('claude.ai');
  }, 180_000);
});
