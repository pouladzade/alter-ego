import { useEffect, useState } from 'react';
import type { AgentEvent } from '@alter-ego/shared';
import { agentEventSchema } from '@alter-ego/shared';
import { fetchAgentEvents } from '../api/agent';
import { isTalk } from './conversation';

/** Upper bound for steps held in memory, and for messages; the oldest are dropped first. */
export const MAX_EVENTS = 500;

/** Poll cadence used when the live stream is unavailable. */
export const POLL_MS = 2000;

/** Cancels a scheduled callback. */
export interface TimerHandle {
  clear(): void;
}

/** Minimal shape of an open EventSource connection. */
export interface StreamHandle {
  addEventListener(type: string, listener: (event: Event) => void): void;
  close(): void;
}

export interface AgentEventFeedDeps {
  /** Opens the Server-Sent Events stream for the agent event log. */
  openStream(url: string): StreamHandle;
  /** Fetches events with `id > afterId`; used when the stream is unavailable. */
  fetchEvents(afterId: number): Promise<AgentEvent[]>;
  /** Schedules `fn` to run `ms` from now and returns a cancel handle. */
  schedule(fn: () => void, ms: number): TimerHandle;
}

export interface AgentEventFeedState {
  events: AgentEvent[];
  /** True while the live stream is connected; false once polling fallback is active. */
  streaming: boolean;
  /** Readable failure message from the server; cleared when events flow again. */
  error: string | null;
}

/**
 * Keeps at most `max` steps and `max` messages, dropping the oldest. They are counted apart, so
 * a long task never pushes the conversation off the page.
 */
export function trimEvents(events: readonly AgentEvent[], max: number): AgentEvent[] {
  if (events.length <= max) {
    return [...events];
  }
  const room = { talk: max, work: max };
  return events
    .slice()
    .reverse()
    .filter((event) => (isTalk(event) ? room.talk-- : room.work--) > 0)
    .reverse();
}

/** True when the scrolled element is at (or near) its bottom edge. */
export function isNearBottom(
  el: Pick<HTMLElement, 'scrollHeight' | 'scrollTop' | 'clientHeight'>,
  threshold = 48,
): boolean {
  return el.scrollHeight - el.scrollTop - el.clientHeight <= threshold;
}

/** Number of error rows in the given window. */
export function errorCount(events: readonly AgentEvent[]): number {
  return events.reduce((count, event) => (event.type === 'error' ? count + 1 : count), 0);
}

/** A streamed frame carries string data; connection events carry none. */
function messageData(event: Event): string | null {
  const data = (event as unknown as { data?: unknown }).data;
  return typeof data === 'string' ? data : null;
}

/** Extracts the readable message from a server-sent error frame. */
function streamErrorMessage(data: string): string {
  try {
    const parsed: unknown = JSON.parse(data);
    if (parsed !== null && typeof parsed === 'object' && 'message' in parsed) {
      const message = parsed.message;
      if (typeof message === 'string') {
        return message;
      }
    }
  } catch {
    // fall through to the default wording
  }
  return 'The live stream failed. Showing updates by polling instead.';
}

/**
 * Drives the agent event timeline. Opens the live SSE stream first; if the
 * connection fails (or the server reports a stream failure), it closes the
 * stream and falls back to polling `fetchAgentEvents` every two seconds.
 * Events are kept in id order, capped by `trimEvents`.
 * Injectable dependencies make the logic testable without a browser.
 */
export class AgentEventFeed {
  private readonly pollMs: number;
  private events: AgentEvent[] = [];
  private streaming = true;
  private error: string | null = null;
  private readonly listeners = new Set<(state: AgentEventFeedState) => void>();
  private stream: StreamHandle | null = null;
  private pollTimer: TimerHandle | null = null;
  private lastId = 0;
  private started = false;

  constructor(
    private readonly deps: AgentEventFeedDeps,
    options: { pollMs?: number } = {},
  ) {
    this.pollMs = options.pollMs ?? POLL_MS;
  }

  start(): void {
    if (this.started) {
      return;
    }
    this.started = true;
    this.openStream();
  }

  /** Closes the stream and clears pending timers; safe to call repeatedly. */
  stop(): void {
    this.started = false;
    this.stream?.close();
    this.stream = null;
    this.pollTimer?.clear();
    this.pollTimer = null;
  }

  /** Registers a listener that receives the current state immediately. */
  subscribe(listener: (state: AgentEventFeedState) => void): () => void {
    this.listeners.add(listener);
    listener(this.snapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private snapshot(): AgentEventFeedState {
    return { events: this.events, streaming: this.streaming, error: this.error };
  }

  private emit(): void {
    const state = this.snapshot();
    for (const listener of this.listeners) {
      listener(state);
    }
  }

  private openStream(): void {
    this.stream = this.deps.openStream('/api/agent/events/stream');
    this.stream.addEventListener('open', () => this.onOpen());
    this.stream.addEventListener('agent', (event) => this.onAgentMessage(event));
    this.stream.addEventListener('error', (event) => this.onStreamError(event));
  }

  private onOpen(): void {
    if (!this.started) {
      return;
    }
    this.streaming = true;
    this.error = null;
    this.emit();
  }

  private onAgentMessage(event: Event): void {
    const data = messageData(event);
    if (data === null) {
      return;
    }
    try {
      const parsed = agentEventSchema.safeParse(JSON.parse(data) as unknown);
      if (parsed.success) {
        this.record(parsed.data);
      }
    } catch {
      // A malformed frame is skipped; the stream continues.
    }
  }

  private onStreamError(event: Event): void {
    if (!this.started) {
      return;
    }
    const data = messageData(event);
    if (data !== null) {
      this.error = streamErrorMessage(data);
    }
    this.stream?.close();
    this.stream = null;
    this.streaming = false;
    this.emit();
    this.startPolling();
  }

  private record(event: AgentEvent): void {
    if (event.id <= this.lastId) {
      return;
    }
    this.lastId = event.id;
    this.events = trimEvents([...this.events, event], MAX_EVENTS);
    this.error = null;
    this.emit();
  }

  private startPolling(): void {
    if (!this.started || this.stream !== null || this.pollTimer !== null) {
      return;
    }
    void this.pollOnce();
  }

  private async pollOnce(): Promise<void> {
    if (!this.started || this.stream !== null) {
      return;
    }
    try {
      const fresh = await this.deps.fetchEvents(this.lastId);
      for (const event of fresh) {
        this.record(event);
      }
    } catch (err) {
      this.error = err instanceof Error ? err.message : 'event polling failed';
      this.emit();
    }
    if (this.started && this.stream === null && this.pollTimer === null) {
      this.pollTimer = this.deps.schedule(() => {
        this.pollTimer = null;
        void this.pollOnce();
      }, this.pollMs);
    }
  }
}

/**
 * Live agent events for the board: SSE streaming with a two-second polling
 * fallback. The feed is torn down (stream closed, timers cleared) on unmount.
 */
export function useAgentEvents(): AgentEventFeedState {
  const [state, setState] = useState<AgentEventFeedState>(() => ({
    events: [],
    streaming: true,
    error: null,
  }));

  useEffect(() => {
    const feed = new AgentEventFeed({
      openStream: (url) => new EventSource(url),
      fetchEvents: (afterId) => fetchAgentEvents(afterId),
      schedule: (fn, ms) => {
        const handle = setTimeout(fn, ms);
        return { clear: () => clearTimeout(handle) };
      },
    });
    const unsubscribe = feed.subscribe(setState);
    feed.start();
    return () => {
      unsubscribe();
      feed.stop();
    };
  }, []);

  return state;
}
