import type { AgentEvent } from '@alter-ego/shared';

/** Cancels a scheduled callback. */
export interface TimerHandle {
  clear(): void;
}

export interface EventStreamDeps {
  /** Returns events with `id > afterId`, ascending by id. */
  list(afterId: number): AgentEvent[];
  /** Writes one fully framed SSE chunk to the response. */
  send(chunk: string): void;
  /** Schedules `fn` to run `ms` from now and returns a cancel handle. */
  schedule(fn: () => void, ms: number): TimerHandle;
  /** Ends the response; called when the stream stops itself after a read failure. */
  close(): void;
}

export interface EventStreamOptions {
  /** Only events with `id > startAfterId` are sent. */
  startAfterId: number;
  /** New-event polling cadence. */
  pollMs?: number;
  /** Keepalive comment cadence. */
  pingMs?: number;
}

const DEFAULT_POLL_MS = 500;
const DEFAULT_PING_MS = 15_000;

/** Frames one event as `id: <id>\nevent: agent\ndata: <json>\n\n`. */
function frame(event: AgentEvent): string {
  return `id: ${event.id}\nevent: agent\ndata: ${JSON.stringify(event)}\n\n`;
}

/**
 * Server-Sent Events pump for the agent event log. Owns its two timers: while
 * running, exactly one poll timer and one ping timer are pending; after
 * `stop()` none are, and any callback that was already queued does nothing.
 */
export class EventStream {
  private readonly pollMs: number;
  private readonly pingMs: number;
  private pollTimer: TimerHandle | null = null;
  private pingTimer: TimerHandle | null = null;
  private stopped = false;
  private lastId: number;

  constructor(
    private readonly deps: EventStreamDeps,
    options: EventStreamOptions,
  ) {
    this.pollMs = options.pollMs ?? DEFAULT_POLL_MS;
    this.pingMs = options.pingMs ?? DEFAULT_PING_MS;
    this.lastId = options.startAfterId;
  }

  /** Flushes everything after the start id immediately, then polls and pings. */
  start(): void {
    if (this.stopped) {
      return;
    }
    this.poll();
    this.pollTimer = this.schedulePoll();
    this.pingTimer = this.schedulePing();
  }

  /** Stops all activity and clears pending timers; safe to call repeatedly. */
  stop(): void {
    this.stopped = true;
    this.pollTimer?.clear();
    this.pingTimer?.clear();
    this.pollTimer = null;
    this.pingTimer = null;
  }

  private schedulePoll(): TimerHandle {
    return this.deps.schedule(() => {
      if (this.stopped) {
        return;
      }
      this.poll();
      if (!this.stopped) {
        this.pollTimer = this.schedulePoll();
      }
    }, this.pollMs);
  }

  private schedulePing(): TimerHandle {
    return this.deps.schedule(() => {
      if (this.stopped) {
        return;
      }
      this.deps.send(': ping\n\n');
      this.pingTimer = this.schedulePing();
    }, this.pingMs);
  }

  /** Sends every event after the last seen id and advances `lastId`. */
  private poll(): void {
    try {
      for (const event of this.deps.list(this.lastId)) {
        this.lastId = event.id;
        this.deps.send(frame(event));
      }
    } catch {
      // A failed read must not escape a timer callback (it would crash the
      // process). Tell the client and end the stream; EventSource reconnects
      // with Last-Event-ID.
      this.deps.send('event: error\ndata: {"message":"event stream failed"}\n\n');
      this.stop();
      this.deps.close();
    }
  }
}
