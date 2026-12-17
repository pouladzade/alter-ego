import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentEvent } from '@alter-ego/shared';
import type { AgentEventFeedState, StreamHandle } from './useAgentEvents';
import {
  AgentEventFeed,
  MAX_EVENTS,
  POLL_MS,
  errorCount,
  isNearBottom,
  trimEvents,
} from './useAgentEvents';

/**
 * UI logic: the board's live event feed streams over SSE and falls back to
 * two-second polling when the stream fails. The window is capped at
 * MAX_EVENTS rows (oldest dropped). Tested as plain logic with faked
 * dependencies; no browser or DOM is required.
 */

function makeEvent(
  id: number,
  type: AgentEvent['type'] = 'status',
  text = `step ${id}`,
): AgentEvent {
  const seconds = String(id % 60).padStart(2, '0');
  return {
    id,
    taskId: null,
    at: `2026-12-15T10:00:${seconds}.000Z`,
    type,
    text,
    data: null,
  };
}

interface FakeStream extends StreamHandle {
  closed: boolean;
  fire(type: string, event: Event): void;
}

function fakeStream(): FakeStream {
  const listeners = new Map<string, Array<(event: Event) => void>>();
  return {
    closed: false,
    addEventListener(type, listener) {
      const list = listeners.get(type) ?? [];
      list.push(listener);
      listeners.set(type, list);
    },
    close() {
      this.closed = true;
    },
    fire(type, event) {
      for (const listener of listeners.get(type) ?? []) {
        listener(event);
      }
    },
  };
}

function frame(event: AgentEvent): Event {
  return { data: JSON.stringify(event) } as unknown as Event;
}

function realSchedule(fn: () => void, ms: number): { clear(): void } {
  const handle = setTimeout(fn, ms);
  return { clear: () => clearTimeout(handle) };
}

function freshFeed(stream: FakeStream, fetchEvents: (afterId: number) => Promise<AgentEvent[]>) {
  return new AgentEventFeed(
    {
      openStream: () => stream,
      fetchEvents,
      schedule: realSchedule,
    },
    { pollMs: 5 },
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('trimEvents', () => {
  it('caps the window at MAX_EVENTS and drops the oldest rows', () => {
    const events = Array.from({ length: 600 }, (_, i) => makeEvent(i + 1));
    const trimmed = trimEvents(events, MAX_EVENTS);
    expect(trimmed).toHaveLength(MAX_EVENTS);
    expect(trimmed[0]?.id).toBe(101);
    expect(trimmed[trimmed.length - 1]?.id).toBe(600);
  });

  it('keeps the conversation when a long task writes many steps', () => {
    const talk = [makeEvent(1, 'owner', 'Connect me'), makeEvent(2, 'assistant', 'I will.')];
    const work = Array.from({ length: 900 }, (_, i) => ({ ...makeEvent(i + 3), taskId: 't1' }));
    const trimmed = trimEvents([...talk, ...work], MAX_EVENTS);
    expect(trimmed.slice(0, 2)).toEqual(talk);
    expect(trimmed).toHaveLength(MAX_EVENTS + 2);
  });

  it('leaves a shorter window untouched', () => {
    const events = [makeEvent(1), makeEvent(2)];
    expect(trimEvents(events, MAX_EVENTS)).toEqual(events);
  });
});

describe('isNearBottom', () => {
  it('is true at the bottom edge and false when scrolled up', () => {
    expect(isNearBottom({ scrollHeight: 500, scrollTop: 300, clientHeight: 200 })).toBe(true);
    expect(isNearBottom({ scrollHeight: 500, scrollTop: 0, clientHeight: 200 })).toBe(false);
  });

  it('treats a small gap above the bottom as still at the bottom', () => {
    expect(isNearBottom({ scrollHeight: 500, scrollTop: 260, clientHeight: 200 })).toBe(true);
  });
});

describe('errorCount', () => {
  it('counts error rows in a window', () => {
    expect(errorCount([makeEvent(1, 'error'), makeEvent(2, 'status'), makeEvent(3, 'error')])).toBe(
      2,
    );
  });

  it('is zero for an empty window', () => {
    expect(errorCount([])).toBe(0);
  });
});

describe('AgentEventFeed', () => {
  it('appends streamed events in id order and ignores older or duplicate ids', () => {
    const stream = fakeStream();
    const feed = freshFeed(stream, () => Promise.resolve([]));
    const states: AgentEventFeedState[] = [];
    feed.subscribe((state) => states.push(state));
    feed.start();
    stream.fire('open', { data: '' } as unknown as Event);
    stream.fire('agent', frame(makeEvent(1, 'tool', 'navigate')));
    stream.fire('agent', frame(makeEvent(3, 'tool_result', 'page loaded')));
    stream.fire('agent', frame(makeEvent(2, 'status', 'claimed')));
    stream.fire('agent', frame(makeEvent(3, 'status', 'duplicate')));
    const ids = states[states.length - 1]?.events.map((e) => e.id);
    expect(ids).toEqual([1, 3]);
    expect(states[states.length - 1]?.streaming).toBe(true);
    feed.stop();
  });

  it('skips malformed frames and keeps the window capped while streaming', () => {
    const stream = fakeStream();
    const feed = freshFeed(stream, () => Promise.resolve([]));
    const states: AgentEventFeedState[] = [];
    feed.subscribe((state) => states.push(state));
    feed.start();
    stream.fire('agent', { data: 'not json' } as unknown as Event);
    stream.fire('agent', { data: JSON.stringify({ id: 9 }) } as unknown as Event);
    for (let i = 1; i <= 600; i += 1) {
      stream.fire('agent', frame(makeEvent(i)));
    }
    const events = states[states.length - 1]?.events ?? [];
    expect(events).toHaveLength(MAX_EVENTS);
    expect(events[0]?.id).toBe(101);
    expect(events[events.length - 1]?.id).toBe(600);
    feed.stop();
  });

  it('falls back to polling when the stream connection fails', async () => {
    const stream = fakeStream();
    const fetchEvents = vi
      .fn()
      .mockResolvedValueOnce([makeEvent(7)])
      .mockResolvedValue([makeEvent(8)]);
    const feed = freshFeed(stream, fetchEvents);
    const states: AgentEventFeedState[] = [];
    feed.subscribe((state) => states.push(state));
    feed.start();
    stream.fire('error', new Event('error'));
    expect(stream.closed).toBe(true);
    expect(states[states.length - 1]?.streaming).toBe(false);
    await vi.waitFor(() => expect(fetchEvents).toHaveBeenCalledWith(0));
    await vi.waitFor(() => {
      expect(states[states.length - 1]?.events.map((e) => e.id)).toEqual([7]);
    });
    await vi.waitFor(() => expect(fetchEvents).toHaveBeenCalledWith(7));
    feed.stop();
  });

  it('surfaces the server failure message when the stream reports an error', () => {
    const stream = fakeStream();
    const feed = freshFeed(stream, () => Promise.resolve([]));
    const states: AgentEventFeedState[] = [];
    feed.subscribe((state) => states.push(state));
    feed.start();
    stream.fire('error', {
      data: JSON.stringify({ message: 'event stream failed' }),
    } as unknown as Event);
    expect(stream.closed).toBe(true);
    expect(states[states.length - 1]?.streaming).toBe(false);
    expect(states[states.length - 1]?.error).toBe('event stream failed');
    feed.stop();
  });

  it('keeps the last seen id across polling rounds', async () => {
    const stream = fakeStream();
    const fetchEvents = vi
      .fn()
      .mockResolvedValueOnce([makeEvent(1), makeEvent(2)])
      .mockResolvedValueOnce([makeEvent(4)])
      .mockResolvedValue([]);
    const feed = freshFeed(stream, fetchEvents);
    const states: AgentEventFeedState[] = [];
    feed.subscribe((state) => states.push(state));
    feed.start();
    stream.fire('error', new Event('error'));
    await vi.waitFor(() => {
      expect(states[states.length - 1]?.events.map((e) => e.id)).toEqual([1, 2, 4]);
    });
    await vi.waitFor(() => expect(fetchEvents).toHaveBeenCalledWith(4));
    feed.stop();
  });

  it('closes the stream on stop', () => {
    const stream = fakeStream();
    const feed = freshFeed(stream, () => Promise.resolve([]));
    feed.start();
    feed.stop();
    expect(stream.closed).toBe(true);
  });

  it('polls every POLL_MS by default when a stream is unavailable', async () => {
    const stream = fakeStream();
    const fetchEvents = vi.fn().mockResolvedValue([]);
    const feed = new AgentEventFeed({
      openStream: () => stream,
      fetchEvents,
      schedule: realSchedule,
    });
    feed.start();
    stream.fire('error', new Event('error'));
    await vi.waitFor(() => expect(fetchEvents).toHaveBeenCalledTimes(1));
    const first = Date.now();
    await vi.waitFor(() => expect(fetchEvents).toHaveBeenCalledTimes(2), {
      timeout: POLL_MS + 1000,
    });
    expect(Date.now() - first).toBeGreaterThanOrEqual(POLL_MS - 100);
    feed.stop();
  });
});
