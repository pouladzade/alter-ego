import type { LogLevel, PageLogEntry } from '@alter-ego/shared';

/** Sent at least this often while something waits. */
const SEND_MS = 5000;
/** What waits when the server cannot take it (signed out, away); the oldest goes first. */
const MAX_WAITING = 400;
const MAX_PER_SEND = 100;

export interface PageLogOptions {
  /** True when the server has them. Never throws. */
  send: (entries: PageLogEntry[]) => Promise<boolean>;
  now?: () => Date;
  schedule?: (run: () => void, ms: number) => void;
}

/**
 * What this page did and noticed, for the system log. Collected here and sent together, so
 * that writing down never slows the page; an error is sent at once.
 */
export class PageLogger {
  private waiting: PageLogEntry[] = [];
  private sending: Promise<void> | null = null;
  private planned = false;
  private readonly now: () => Date;
  private readonly schedule: (run: () => void, ms: number) => void;

  constructor(private readonly options: PageLogOptions) {
    this.now = options.now ?? (() => new Date());
    this.schedule =
      options.schedule ??
      ((run, ms) => {
        setTimeout(run, ms);
      });
  }

  write(
    level: LogLevel,
    area: string,
    message: string,
    more: { data?: Record<string, unknown>; ms?: number; request?: string } = {},
  ): void {
    const entry: PageLogEntry = {
      at: this.now().toISOString(),
      level,
      area: area.slice(0, 60) || 'page',
      message: message.slice(0, 2000) || '(empty)',
      ...(more.data ? { data: more.data } : {}),
      ...(more.ms === undefined ? {} : { ms: Math.max(0, Math.round(more.ms)) }),
      ...(more.request ? { request: more.request.slice(0, 40) } : {}),
    };
    this.waiting = [...this.waiting, entry].slice(-MAX_WAITING);
    if (level === 'error') void this.flush();
    else this.plan();
  }

  /** Sends what waits; what the server did not take waits for the next time. */
  flush(): Promise<void> {
    this.sending ??= this.sendWaiting().finally(() => {
      this.sending = null;
    });
    return this.sending;
  }

  private async sendWaiting(): Promise<void> {
    while (this.waiting.length > 0) {
      const part = this.waiting.slice(0, MAX_PER_SEND);
      if (!(await this.options.send(part))) {
        this.plan();
        return;
      }
      this.waiting = this.waiting.filter((entry) => !part.includes(entry));
    }
  }

  get count(): number {
    return this.waiting.length;
  }

  private plan(): void {
    if (this.planned) return;
    this.planned = true;
    this.schedule(() => {
      this.planned = false;
      void this.flush();
    }, SEND_MS);
  }
}
