import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { SystemLog } from './system-log';

/** Slower than this is worth a line of its own. */
const SLOW_MS = 2000;
/** The pages ask for news every few seconds; such answers are counted, not written one by one. */
const SUMMARY_MS = 5 * 60_000;

interface Count {
  n: number;
  maxMs: number;
}

/** `/api/agent/tasks/0b1c…/events` becomes `/api/agent/tasks/:id/events`. */
export function routeOf(path: string): string {
  return path
    .split('/')
    .map((part) => (/\d/.test(part) && part.length >= 6 ? ':id' : part))
    .join('/');
}

/**
 * Every request of the app: what was asked, the answer, and how long it took. The address
 * is kept without what follows `?`; what was sent is never kept.
 */
export class RequestLog {
  private counts = new Map<string, Count>();
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly log: SystemLog,
    private readonly now: () => number = () => performance.now(),
  ) {}

  readonly handle = (req: Request, res: Response, next: NextFunction): void => {
    const path = (req.originalUrl || req.url).split('?')[0] ?? '';
    // Reading the log is not written into it, or it would only describe itself.
    if (!path.startsWith('/api/') || path.startsWith('/api/logs')) {
      next();
      return;
    }
    const request = randomUUID().slice(0, 8);
    res.setHeader('X-Request-Id', request);
    const start = this.now();
    let done = false;
    const end = (): void => {
      if (done) return;
      done = true;
      this.record(req.method, path, res.writableFinished ? res.statusCode : 0, start, request);
    };
    res.once('finish', end);
    res.once('close', end);
    next();
  };

  /** Writes what is still counted, as when the app ends. */
  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.counts.size === 0) return;
    const routes = Object.fromEntries(
      [...this.counts].sort(([, a], [, b]) => b.n - a.n).slice(0, 40),
    );
    const total = [...this.counts.values()].reduce((sum, c) => sum + c.n, 0);
    this.counts = new Map();
    this.log.debug('server', 'http', `${total} quick answers to the pages`, { data: { routes } });
  }

  private record(method: string, path: string, status: number, start: number, id: string): void {
    const ms = this.now() - start;
    const route = routeOf(path);
    const more = { ms, request: id, data: { method, path: route, status } };
    const what = `${method} ${route}`;
    if (status === 0) {
      // The page went away before the answer, as an open event stream does.
      this.log.debug('server', 'http', `${what} ended by the page`, more);
    } else if (status >= 500) {
      this.log.error('server', 'http', `${what} failed with ${status}`, more);
    } else if (status === 401 || (status === 404 && method === 'GET')) {
      this.log.info('server', 'http', `${what} answered ${status}`, more);
    } else if (status >= 400) {
      this.log.warn('server', 'http', `${what} refused with ${status}`, more);
    } else if (ms > SLOW_MS && !path.endsWith('/stream')) {
      this.log.warn('server', 'http', `${what} was slow`, more);
    } else if (method !== 'GET' && method !== 'HEAD') {
      this.log.info('server', 'http', what, more);
    } else {
      this.count(what, ms);
    }
  }

  private count(what: string, ms: number): void {
    const count = this.counts.get(what) ?? { n: 0, maxMs: 0 };
    count.n += 1;
    count.maxMs = Math.max(count.maxMs, Math.round(ms));
    this.counts.set(what, count);
    if (!this.timer) {
      this.timer = setTimeout(() => this.flush(), SUMMARY_MS);
      this.timer.unref();
    }
  }
}
