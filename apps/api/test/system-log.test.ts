import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AgentEvent, LogQuery } from '@alter-ego/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { AgentLog } from '../src/logs/agent-log';
import { RequestLog, routeOf } from '../src/logs/request-log';
import { SystemLog, dayOf } from '../src/logs/system-log';

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));
function folder(): string {
  const dir = mkdtempSync(join(tmpdir(), 'alter-ego-log-'));
  dirs.push(dir);
  return dir;
}
const ALL: LogQuery = { level: 'debug', limit: 300 };

describe('the system log', () => {
  it('writes one line per entry into a file of the day that only the owner can read', () => {
    const data = folder();
    const log = new SystemLog({ dataDir: data, clock: () => new Date('2026-12-17T10:00:00') });
    log.info('server', 'app', 'Started', { ms: 12.4, data: { port: 3000 } });
    const file = join(data, 'logs', 'system', '2026-12-17.jsonl');
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
      at: new Date('2026-12-17T10:00:00').toISOString(),
      level: 'info',
      source: 'server',
      area: 'app',
      message: 'Started',
      ms: 12,
      data: { port: 3000 },
    });
  });

  it('takes out email addresses, keys, the home folder and what follows ? in addresses', () => {
    const log = new SystemLog({ dataDir: folder() });
    log.warn('page', 'http', `mail to someone@example.org from ${homedir()}/x`, {
      data: {
        url: 'https://site.example/jobs?token=abc',
        key: 'sk1234567890abcdef1234567890abcdef12',
      },
    });
    const [entry] = log.read(ALL).entries;
    expect(entry?.message).toBe('mail to [email] from ~/x');
    expect(entry?.data).toEqual({ url: 'https://site.example/jobs', key: '[key]' });
  });

  it('keeps large details short and never throws when it cannot write', () => {
    const data = folder();
    const log = new SystemLog({ dataDir: data });
    log.info('server', 'app', 'big', {
      data: {
        text: 'x'.repeat(900),
        more: 'y'.repeat(900),
        again: 'z'.repeat(900),
        last: 'w'.repeat(900),
        end: 'v'.repeat(900),
      },
    });
    expect(JSON.stringify(log.read(ALL).entries[0]?.data).length).toBeLessThan(4200);
    writeFileSync(join(data, 'blocked'), '');
    const broken = new SystemLog({ dataDir: join(data, 'blocked') });
    expect(() => broken.error('server', 'app', 'lost')).not.toThrow();
  });

  it('writes only warnings and errors once a day is full, and says so once', () => {
    const log = new SystemLog({ dataDir: folder(), maxDayBytes: 600 });
    for (let i = 0; i < 20; i += 1) log.info('server', 'http', `request ${i}`);
    log.error('server', 'app', 'still written');
    const messages = log.read(ALL).entries.map((e) => e.message);
    expect(messages[0]).toBe('still written');
    expect(messages.filter((m) => m.startsWith('The log is full'))).toHaveLength(1);
    expect(messages).not.toContain('request 19');
  });

  it('deletes days older than two weeks', () => {
    const data = folder();
    const dir = join(data, 'logs', 'system');
    mkdirSync(dir, { recursive: true });
    for (const day of ['2026-11-01', '2026-12-04', '2026-12-10'])
      writeFileSync(join(dir, `${day}.jsonl`), '');
    new SystemLog({ dataDir: data, clock: () => new Date('2026-12-17T12:00:00') }).info(
      'server',
      'app',
      'x',
    );
    expect(readdirSync(dir).sort()).toEqual([
      '2026-12-04.jsonl',
      '2026-12-10.jsonl',
      '2026-12-17.jsonl',
    ]);
  });

  it('reads newest first with the window log, filtered and in pages', () => {
    const data = folder();
    const windowDir = folder();
    let now = new Date('2026-12-16T09:00:00');
    const log = new SystemLog({ dataDir: data, windowDir, clock: () => now });
    log.debug('server', 'http', 'quick answers');
    log.error('agent', 'task', 'Tool browser_click failed', { task: 't1' });
    now = new Date('2026-12-17T09:00:00');
    log.info('page', 'page', 'Opened #/home');
    writeFileSync(
      join(windowDir, `${dayOf(now)}.jsonl`),
      `${JSON.stringify({ at: new Date('2026-12-17T08:00:00').toISOString(), level: 'error', source: 'window', area: 'crash', message: 'The window ended with code 133' })}\nnot json\n`,
    );

    expect(log.read(ALL).entries.map((e) => e.message)).toEqual([
      'Opened #/home',
      'The window ended with code 133',
      'Tool browser_click failed',
      'quick answers',
    ]);
    expect(log.read({ ...ALL, level: 'warn' }).entries.map((e) => e.source)).toEqual([
      'window',
      'agent',
    ]);
    expect(log.read({ ...ALL, source: ['agent', 'page'] }).entries).toHaveLength(2);
    expect(log.read({ ...ALL, q: 'CLICK failed' }).entries.map((e) => e.task)).toEqual(['t1']);
    expect(log.read({ ...ALL, task: 't1' }).entries).toHaveLength(1);
    const first = log.read({ ...ALL, limit: 2 });
    expect(first).toMatchObject({ more: true });
    const next = log.read({ ...ALL, limit: 2, before: first.entries[1]?.at });
    expect(next.entries.map((e) => e.message)).toEqual([
      'Tool browser_click failed',
      'quick answers',
    ]);
    expect(
      log.read({ ...ALL, since: new Date('2026-12-17T08:30:00').toISOString() }).entries,
    ).toHaveLength(1);
  });
});

describe('the log of requests', () => {
  it('gives every request a number, keeps changes and failures, and counts quick reads', () => {
    const log = new SystemLog({ dataDir: folder() });
    let clock = 0;
    const requests = new RequestLog(log, () => clock);
    const call = (method: string, url: string, status: number, ms: number): string => {
      const handlers = new Map<string, () => void>();
      const headers = new Map<string, string>();
      const res = {
        statusCode: status,
        writableFinished: true,
        setHeader: (name: string, value: string) => headers.set(name, value),
        once: (event: string, run: () => void) => handlers.set(event, run),
      };
      requests.handle({ method, originalUrl: url } as never, res as never, () => undefined);
      clock += ms;
      handlers.get('finish')?.();
      handlers.get('close')?.();
      return headers.get('X-Request-Id') ?? '';
    };
    const id = call('POST', '/api/agent/tasks?x=1', 201, 40);
    call('GET', '/api/agent/events?after=5', 200, 5);
    call('GET', '/api/agent/events', 200, 9);
    call('GET', '/api/agent/tasks/0b1c2d3e-aaaa/detail', 500, 30);
    call('GET', '/api/logs?level=info', 200, 3);
    call('GET', '/api/voice/settings', 404, 2);
    call('PUT', '/api/voice/speaking', 400, 2);
    call('GET', '/api/documents', 200, 2500);
    requests.flush();

    const entries = log.read(ALL).entries.reverse();
    expect(entries.map((e) => `${e.level} ${e.message}`)).toEqual([
      'info POST /api/agent/tasks',
      'error GET /api/agent/tasks/:id/detail failed with 500',
      'info GET /api/voice/settings answered 404',
      'warn PUT /api/voice/speaking refused with 400',
      'warn GET /api/documents was slow',
      'debug 2 quick answers to the pages',
    ]);
    expect(entries[0]).toMatchObject({ request: id, ms: 40 });
    expect(entries.at(-1)?.data).toEqual({
      routes: { 'GET /api/agent/events': { n: 2, maxMs: 9 } },
    });
  });

  it('names a route without its ids', () => {
    expect(routeOf('/api/agent/tasks/4f1b2c9a/events')).toBe('/api/agent/tasks/:id/events');
    expect(routeOf('/api/voice/speak')).toBe('/api/voice/speak');
  });
});

describe('the work of the experts in the log', () => {
  it('keeps what happened and how long tools took, not what was said', () => {
    const log = new SystemLog({ dataDir: folder() });
    const agent = new AgentLog(log);
    let id = 0;
    const event = (
      type: AgentEvent['type'],
      text: string,
      at: string,
      taskId: string | null = 't1',
      data: Record<string, unknown> | null = null,
    ): AgentEvent => ({ id: (id += 1), taskId, type, text, at: `2026-12-17T10:00:${at}Z`, data });
    agent.add(event('owner', 'Please apply to this job, my phone is 0170', '00', null));
    agent.add(event('status', 'Started Jobs.', '01'));
    agent.add(
      event('tool', 'playwright__browser_navigate', '02', 't1', {
        url: 'https://jobs.example/1?ref=x',
      }),
    );
    agent.add(event('tool_result', 'Page loaded', '04'));
    agent.add(event('tool', 'playwright__browser_click', '05'));
    agent.add(event('error', 'Element not found', '06'));
    agent.add(event('status', 'Agent finished.', '07', 't1', { costUsd: 0.12 }));

    const entries = log.read(ALL).entries.reverse();
    expect(
      entries.map((e) => `${e.level} ${e.message}${e.ms === undefined ? '' : ` ${e.ms}`}`),
    ).toEqual([
      'info The owner wrote (42 characters)',
      'info Started Jobs.',
      'debug Tool playwright__browser_navigate',
      'debug Tool playwright__browser_navigate done 2000',
      'debug Tool playwright__browser_click',
      'error Tool playwright__browser_click failed: Element not found 1000',
      'info Agent finished.',
    ]);
    expect(entries[2]?.data).toEqual({ input: { url: 'https://jobs.example/1' } });
    expect(entries[5]?.task).toBe('t1');
    expect(entries[6]?.data).toEqual({ costUsd: 0.12 });
  });
});
