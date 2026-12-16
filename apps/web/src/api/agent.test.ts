import { describe, it, expect, vi, afterEach } from 'vitest';
import { fetchAgentEvents, sendAgentChat } from './agent';

/**
 * UI integration: the agent event API client used by the board builds the
 * right requests (paths, methods, bodies) and parses responses.
 */
describe('agent API client', () => {
  const calls: Array<{ path: string; method: string; body: unknown }> = [];

  afterEach(() => {
    vi.unstubAllGlobals();
    calls.length = 0;
  });

  function stubFetch(response: unknown) {
    vi.stubGlobal(
      'fetch',
      vi.fn((path: string, init?: RequestInit) => {
        calls.push({
          path,
          method: init?.method ?? 'GET',
          body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
        });
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve(response),
        });
      }),
    );
  }

  it('fetches events, optionally after an id', async () => {
    stubFetch([]);
    await fetchAgentEvents();
    expect(calls[0]?.path).toBe('/api/agent/events');
    expect(calls[0]?.method).toBe('GET');

    stubFetch([]);
    await fetchAgentEvents(7);
    expect(calls[1]?.path).toBe('/api/agent/events?afterId=7');
  });

  it('filters events by task and limit', async () => {
    stubFetch([]);
    await fetchAgentEvents(0, { taskId: 'task-42', limit: 200 });
    expect(calls[0]?.path).toBe('/api/agent/events?afterId=0&taskId=task-42&limit=200');
  });

  it('posts a chat message and returns the created event', async () => {
    const event = {
      id: 1,
      taskId: null,
      at: '2026-12-15T10:00:00.000Z',
      type: 'owner',
      text: 'hi',
      data: null,
    };
    stubFetch(event);
    const result = await sendAgentChat('hi');
    expect(result).toEqual(event);
    expect(calls[0]?.path).toBe('/api/agent/chat');
    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.body).toEqual({ message: 'hi' });
  });
});
