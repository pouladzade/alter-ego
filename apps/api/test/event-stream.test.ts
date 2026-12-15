import { describe, it, expect, vi, afterEach } from 'vitest';
import type { AgentEvent } from '@alter-ego/shared';
import { EventStream } from '../src/agent/event-stream';

function event(id: number, text = `event ${id}`): AgentEvent {
  return {
    id,
    taskId: null,
    at: '2026-12-15T10:00:00.000Z',
    type: 'status',
    text,
    data: null,
  };
}

function frame(e: AgentEvent): string {
  return `id: ${e.id}\nevent: agent\ndata: ${JSON.stringify(e)}\n\n`;
}

/**
 * Wires the stream against an in-memory event list with real `setTimeout` so
 * fake timers drive the whole cadence; `sent` receives every framed chunk.
 */
function harness(startAfterId: number, options: { pollMs?: number; pingMs?: number } = {}) {
  const log: AgentEvent[] = [];
  const sent: string[] = [];
  const list = vi.fn((afterId: number) => log.filter((e) => e.id > afterId));
  const send = vi.fn((chunk: string) => {
    sent.push(chunk);
  });
  const schedule = vi.fn((fn: () => void, ms: number) => {
    const timer = setTimeout(fn, ms);
    return { clear: () => clearTimeout(timer) };
  });
  const close = vi.fn();
  const stream = new EventStream({ list, send, schedule, close }, { startAfterId, ...options });
  return { log, sent, list, send, close, stream };
}

describe('EventStream', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('sends every event after the start id immediately on start', () => {
    vi.useFakeTimers();
    const h = harness(0);
    h.log.push(event(1), event(2));
    h.stream.start();
    expect(h.sent).toEqual([frame(event(1)), frame(event(2))]);
    expect(h.list).toHaveBeenCalledWith(0);
  });

  it('honours startAfterId for the initial flush', () => {
    vi.useFakeTimers();
    const h = harness(1);
    h.log.push(event(1), event(2));
    h.stream.start();
    expect(h.sent).toEqual([frame(event(2))]);
  });

  it('polls every pollMs and sends only new events', () => {
    vi.useFakeTimers();
    const h = harness(0, { pollMs: 500 });
    h.log.push(event(1));
    h.stream.start();
    h.log.push(event(2));
    vi.advanceTimersByTime(500);
    expect(h.sent).toEqual([frame(event(1)), frame(event(2))]);
    vi.advanceTimersByTime(500);
    expect(h.sent).toHaveLength(2);
  });

  it('sends a ping comment line every pingMs', () => {
    vi.useFakeTimers();
    const h = harness(0, { pollMs: 500, pingMs: 1000 });
    h.stream.start();
    vi.advanceTimersByTime(999);
    expect(h.sent).not.toContain(': ping\n\n');
    vi.advanceTimersByTime(1);
    expect(h.sent).toContain(': ping\n\n');
  });

  it('keeps exactly one poll and one ping timer while running', () => {
    vi.useFakeTimers();
    const h = harness(0);
    h.stream.start();
    expect(vi.getTimerCount()).toBe(2);
    vi.advanceTimersByTime(10_000);
    expect(vi.getTimerCount()).toBe(2);
    h.stream.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stop clears all timers and suppresses late events and pings', () => {
    vi.useFakeTimers();
    const h = harness(0);
    h.stream.start();
    h.log.push(event(1));
    h.stream.stop();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(60_000);
    expect(vi.getTimerCount()).toBe(0);
    expect(h.sent).toEqual([]);
  });

  it('ends the stream and closes the response when a read fails', () => {
    vi.useFakeTimers();
    const h = harness(0);
    h.stream.start();
    h.list.mockImplementation(() => {
      throw new Error('database closed');
    });
    expect(() => vi.advanceTimersByTime(500)).not.toThrow();
    expect(h.sent.at(-1)).toContain('event: error');
    expect(h.close).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
