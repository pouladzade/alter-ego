import { TALK_HASH } from '@alter-ego/shared';
import type { PageLog } from '@alter-ego/shared';
import { watchRequests } from '../api/client';
import type { RequestDone } from '../api/client';
import { sendLog } from '../api/logs';
import { desktop } from './desktop';
import { PageLogger } from './pageLog';

/** Slower than this, the page writes it down although the answer was right. */
const SLOW_MS = 3000;
/** The page was busy for this long without a pause: the owner felt it. */
const BUSY_MS = 300;

const page = (globalThis.crypto?.randomUUID?.() ?? String(Math.random())).slice(0, 8);
const kind: PageLog['kind'] =
  desktop === undefined
    ? 'browser'
    : typeof location !== 'undefined' && location.hash.startsWith(TALK_HASH)
      ? 'talk'
      : 'window';

/** The one log of this page. */
export const pageLog = new PageLogger({ send: (entries) => sendLog(page, kind, entries) });

/** What a finished call to the server is worth writing down. */
export function requestEntry(done: RequestDone): Parameters<PageLogger['write']> | null {
  const what = `${done.method} ${done.path}`;
  const more = {
    ms: done.ms,
    ...(done.request === null ? {} : { request: done.request }),
    data: { status: done.status },
  };
  if (done.status === 0) {
    return /abort/i.test(done.error ?? '')
      ? ['debug', 'http', `${what} called off`, more]
      : ['warn', 'http', `${what} got no answer: ${done.error ?? ''}`.trim(), more];
  }
  if (done.status >= 500)
    return ['error', 'http', `${what} failed: ${done.error ?? done.status}`, more];
  if (done.status === 401) return ['info', 'http', `${what}: signed out`, more];
  if (done.status >= 400)
    return ['warn', 'http', `${what} refused: ${done.error ?? done.status}`, more];
  if (done.ms > SLOW_MS) return ['warn', 'http', `${what} was slow`, more];
  // The server writes down every change; the page adds only how long it took here.
  if (done.method !== 'GET') return ['debug', 'http', what, more];
  return null;
}

function text(value: unknown): string {
  if (value instanceof Error) return `${value.name}: ${value.message}`;
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/** Starts writing down what this page does. Called once, before anything is shown. */
export function startPageLog(): void {
  const where = (): string => location.hash || '#/home';
  pageLog.write('info', 'page', `Opened ${where()}`, {
    data: {
      kind,
      size: `${innerWidth}x${innerHeight}`,
      browser: navigator.userAgent.slice(0, 160),
    },
  });
  addEventListener('load', () => {
    const [nav] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    if (nav) pageLog.write('info', 'page', 'Loaded', { ms: nav.loadEventStart });
  });

  watchRequests((done) => {
    const entry = requestEntry(done);
    if (entry) pageLog.write(...entry);
  });

  addEventListener('hashchange', () => pageLog.write('info', 'page', `Opened ${where()}`));
  addEventListener('online', () => pageLog.write('info', 'page', 'The network is back'));
  addEventListener('offline', () => pageLog.write('warn', 'page', 'The network is gone'));
  document.addEventListener('visibilitychange', () => {
    pageLog.write('debug', 'page', document.hidden ? 'Hidden' : 'Shown');
    // A hidden page can be closed any moment; what waits goes now.
    if (document.hidden) void pageLog.flush();
  });
  addEventListener('pagehide', () => void pageLog.flush());

  for (const level of ['error', 'warn'] as const) {
    const original = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      original(...args);
      pageLog.write(level, 'console', args.map(text).join(' '));
    };
  }

  try {
    new PerformanceObserver((list) => {
      for (const task of list.getEntries()) {
        if (task.duration >= BUSY_MS) {
          pageLog.write('warn', 'page', `Busy without a pause on ${where()}`, {
            ms: task.duration,
          });
        }
      }
    }).observe({ type: 'longtask', buffered: true });
  } catch {
    // Not every browser can tell.
  }
}
