import { describe, expect, it } from 'vitest';
import type { PageLogEntry } from '@alter-ego/shared';
import { PageLogger } from './pageLog';
import { requestEntry } from './log';

function setup() {
  const sent: PageLogEntry[][] = [];
  const server = { up: true };
  const planned: (() => void)[] = [];
  const log = new PageLogger({
    send: (entries) => {
      if (server.up) sent.push(entries);
      return Promise.resolve(server.up);
    },
    now: () => new Date('2026-12-17T10:00:00Z'),
    schedule: (run) => planned.push(run),
  });
  return { sent, server, planned, log };
}

describe('the log of the page', () => {
  it('sends together after a pause, and an error at once', async () => {
    const { sent, planned, log } = setup();
    log.write('info', 'page', 'Opened #/home');
    log.write('debug', 'voice', 'Listening', { ms: 12.6 });
    expect(sent).toEqual([]);
    expect(planned).toHaveLength(1);
    log.write('error', 'console', 'TypeError: x');
    await log.flush();
    expect(sent).toHaveLength(1);
    expect(sent[0]?.map((e) => e.message)).toEqual(['Opened #/home', 'Listening', 'TypeError: x']);
    expect(sent[0]?.[1]).toMatchObject({ ms: 13, at: '2026-12-17T10:00:00.000Z' });
  });

  it('keeps what the server did not take, and only the newest when it is away long', async () => {
    const { sent, server, planned, log } = setup();
    server.up = false;
    for (let i = 0; i < 450; i += 1) log.write('info', 'page', `entry ${i}`);
    await log.flush();
    expect(log.count).toBe(400);
    server.up = true;
    planned.at(-1)?.();
    await log.flush();
    expect(sent.map((part) => part.length)).toEqual([100, 100, 100, 100]);
    expect(sent[0]?.[0]?.message).toBe('entry 50');
    expect(log.count).toBe(0);
  });
});

describe('what of a call to the server is written down', () => {
  const done = {
    method: 'GET',
    path: '/api/agent/tasks',
    status: 200,
    ms: 30,
    request: 'abcd1234',
  };
  it('leaves out quick reads and keeps the rest with its number', () => {
    expect(requestEntry(done)).toBeNull();
    expect(requestEntry({ ...done, ms: 4000 })?.slice(0, 3)).toEqual([
      'warn',
      'http',
      'GET /api/agent/tasks was slow',
    ]);
    expect(requestEntry({ ...done, status: 500, error: 'request failed (500)' })).toEqual([
      'error',
      'http',
      'GET /api/agent/tasks failed: request failed (500)',
      { ms: 30, request: 'abcd1234', data: { status: 500 } },
    ]);
    expect(requestEntry({ ...done, status: 401 })?.[0]).toBe('info');
    expect(requestEntry({ ...done, method: 'POST' })?.[0]).toBe('debug');
    expect(
      requestEntry({ ...done, status: 0, request: null, error: 'AbortError: aborted' })?.[0],
    ).toBe('debug');
    expect(
      requestEntry({ ...done, status: 0, request: null, error: 'TypeError: Failed to fetch' })?.[0],
    ).toBe('warn');
  });
});
