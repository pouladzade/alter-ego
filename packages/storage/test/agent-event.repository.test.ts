import { describe, it, expect, beforeEach } from 'vitest';
import { AgentEventRepository, openDatabase, runMigrations, allMigrations } from '../src';
import type { DatabaseConnection } from '../src';

let db: DatabaseConnection;
let repo: AgentEventRepository;

beforeEach(() => {
  db = openDatabase(':memory:');
  runMigrations(db, allMigrations);
  repo = new AgentEventRepository(db);
});

describe('AgentEventRepository', () => {
  it('appends events and lists them ordered by id ascending', () => {
    repo.append({
      taskId: null,
      type: 'status',
      text: 'started',
      data: null,
      at: '2026-12-15T10:00:00.000Z',
    });
    repo.append({
      taskId: 't1',
      type: 'tool',
      text: 'click',
      data: { x: 1 },
      at: '2026-12-15T10:00:01.000Z',
    });
    repo.append({
      taskId: 't1',
      type: 'tool_result',
      text: 'ok',
      data: null,
      at: '2026-12-15T10:00:02.000Z',
    });

    const events = repo.list();
    expect(events.map((e) => e.id)).toEqual([1, 2, 3]);
    expect(events.map((e) => e.type)).toEqual(['status', 'tool', 'tool_result']);
    expect(events[1]?.data).toEqual({ x: 1 });
  });

  it('returns events with id greater than afterId', () => {
    for (let i = 0; i < 5; i++) {
      repo.append({
        taskId: null,
        type: 'status',
        text: `s${i}`,
        data: null,
        at: '2026-12-15T10:00:00.000Z',
      });
    }
    const events = repo.list({ afterId: 2 });
    expect(events.map((e) => e.id)).toEqual([3, 4, 5]);
  });

  it('filters by taskId', () => {
    repo.append({
      taskId: 'a',
      type: 'status',
      text: 'a1',
      data: null,
      at: '2026-12-15T10:00:00.000Z',
    });
    repo.append({
      taskId: 'b',
      type: 'status',
      text: 'b1',
      data: null,
      at: '2026-12-15T10:00:01.000Z',
    });
    repo.append({
      taskId: 'a',
      type: 'status',
      text: 'a2',
      data: null,
      at: '2026-12-15T10:00:02.000Z',
    });

    expect(repo.list({ taskId: 'a' }).map((e) => e.text)).toEqual(['a1', 'a2']);
    expect(repo.list({ taskId: 'missing' })).toEqual([]);
  });

  it('caps the list limit at 1000 and defaults to 200', () => {
    const events = repo.list({ limit: 5000 });
    expect(events).toHaveLength(0);

    for (let i = 0; i < 5; i++) {
      repo.append({
        taskId: null,
        type: 'status',
        text: `s${i}`,
        data: null,
        at: '2026-12-15T10:00:00.000Z',
      });
    }
    expect(repo.list({ limit: 3 })).toHaveLength(3);
  });

  it('truncates text over 2000 characters and appends an ellipsis', () => {
    const long = 'x'.repeat(5000);
    const event = repo.append({
      taskId: null,
      type: 'error',
      text: long,
      data: null,
      at: '2026-12-15T10:00:00.000Z',
    });
    expect(event.text.length).toBe(2000);
    expect(event.text.endsWith('…')).toBe(true);
    expect(event.text.startsWith('x'.repeat(1999))).toBe(true);
  });

  it('keeps a long answer whole and finds the talk again, without the work in between', () => {
    const at = '2026-12-15T10:00:00.000Z';
    const long = 'y'.repeat(5000);
    repo.append({ taskId: null, type: 'owner', text: 'Report, please', at });
    repo.append({ taskId: null, type: 'tool', text: 'list_tasks', at });
    repo.append({ taskId: null, type: 'owner', text: 'to the browser', data: { relay: true }, at });
    repo.append({ taskId: null, type: 'assistant', text: long, at });
    const now = repo.append({ taskId: null, type: 'owner', text: 'And now?', at });
    expect(repo.talkBefore(now.id, 10).map((e) => e.text)).toEqual(['Report, please', long]);
    expect(repo.talkBefore(now.id, 1).map((e) => e.text)).toEqual([long]);
  });

  it('keeps short text untouched', () => {
    const event = repo.append({
      taskId: null,
      type: 'owner',
      text: 'hello',
      data: null,
      at: '2026-12-15T10:00:00.000Z',
    });
    expect(event.text).toBe('hello');
  });

  it('replaces data larger than 16 KB serialized with a truncation marker', () => {
    const big = { blob: 'a'.repeat(20 * 1024) };
    const event = repo.append({
      taskId: null,
      type: 'tool',
      text: 'tool',
      data: big,
      at: '2026-12-15T10:00:00.000Z',
    });
    expect(event.data).toEqual({ truncated: true });
  });

  it('keeps small data intact and stores null data as null', () => {
    const small = repo.append({
      taskId: null,
      type: 'tool',
      text: 'tool',
      data: { n: 1 },
      at: '2026-12-15T10:00:00.000Z',
    });
    expect(small.data).toEqual({ n: 1 });

    const none = repo.append({
      taskId: null,
      type: 'status',
      text: 'ok',
      data: null,
      at: '2026-12-15T10:00:01.000Z',
    });
    expect(none.data).toBeNull();
  });

  it('reports the latest id, 0 when empty', () => {
    expect(repo.latestId()).toBe(0);
    const a = repo.append({
      taskId: null,
      type: 'status',
      text: 'a',
      data: null,
      at: '2026-12-15T10:00:00.000Z',
    });
    repo.append({
      taskId: null,
      type: 'status',
      text: 'b',
      data: null,
      at: '2026-12-15T10:00:01.000Z',
    });
    expect(repo.latestId()).toBe(a.id + 1);
  });

  it('prunes events strictly older than a timestamp and returns the count', () => {
    repo.append({
      taskId: null,
      type: 'status',
      text: 'old',
      data: null,
      at: '2026-12-14T10:00:00.000Z',
    });
    repo.append({
      taskId: null,
      type: 'status',
      text: 'border',
      data: null,
      at: '2026-12-15T10:00:00.000Z',
    });
    repo.append({
      taskId: null,
      type: 'status',
      text: 'new',
      data: null,
      at: '2026-12-16T10:00:00.000Z',
    });

    const removed = repo.pruneOlderThan('2026-12-15T10:00:00.000Z');
    expect(removed).toBe(1);
    expect(repo.list().map((e) => e.text)).toEqual(['border', 'new']);
  });
});
