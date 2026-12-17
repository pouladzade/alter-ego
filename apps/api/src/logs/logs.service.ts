import { Inject, Injectable } from '@nestjs/common';
import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { LogPage, LogQuery, PageLog } from '@alter-ego/shared';
import { AgentEventRepository } from '@alter-ego/storage';
import type { AuthorizationContext } from '../authorization/authorization-context';
import { requireOwner } from '../authorization/authorization-context';
import { AgentLog } from './agent-log';
import { SystemLog } from './system-log';

/** How often the work of the experts is copied into the log. */
const FOLLOW_MS = 2000;
/** A page that writes in a loop must not fill the log. */
const MAX_FROM_PAGES_PER_MINUTE = 600;

/** The system log: reading it, and what the pages and the experts add to it. */
@Injectable()
export class LogsService implements OnModuleInit, OnModuleDestroy {
  private readonly agentLog: AgentLog;
  private lastEvent = 0;
  private timer: NodeJS.Timeout | null = null;
  private minute = { start: 0, count: 0 };

  constructor(
    @Inject(SystemLog) private readonly log: SystemLog,
    @Inject(AgentEventRepository) private readonly events: AgentEventRepository,
  ) {
    this.agentLog = new AgentLog(log);
  }

  onModuleInit(): void {
    this.lastEvent = this.events.latestId();
    this.timer = setInterval(() => this.follow(), FOLLOW_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.follow();
  }

  read(ctx: AuthorizationContext, query: LogQuery): LogPage {
    requireOwner(ctx);
    return this.log.read(query);
  }

  fromPage(ctx: AuthorizationContext, { page, kind, entries }: PageLog): void {
    requireOwner(ctx);
    const now = Date.now();
    if (now - this.minute.start > 60_000) this.minute = { start: now, count: 0 };
    for (const entry of entries) {
      this.minute.count += 1;
      if (this.minute.count > MAX_FROM_PAGES_PER_MINUTE) return;
      this.log.write({
        ...entry,
        source: 'page',
        data: { ...entry.data, page: `${kind} ${page}` },
      });
    }
  }

  /** Copies what the experts did since the last look. */
  follow(): void {
    try {
      for (let more = true; more;) {
        const events = this.events.list({ afterId: this.lastEvent, limit: 500 });
        for (const event of events) this.agentLog.add(event);
        this.lastEvent = events.at(-1)?.id ?? this.lastEvent;
        more = events.length === 500;
      }
    } catch {
      // The database is away; the next look tries again.
    }
  }
}
