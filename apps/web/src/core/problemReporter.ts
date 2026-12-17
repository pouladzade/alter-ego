import type { PageProblem } from '@alter-ego/shared';

const MAX_WAITING = 20;
const MAX_PER_LOAD = 50;

/** Noise of the browser that is not a fault of the page. */
const HARMLESS = /ResizeObserver loop|^Script error\.?$|^AbortError/;

/**
 * Collects what goes wrong in the page and hands it to the server. What cannot
 * be sent yet (signed out, server away) waits for the next chance.
 */
export class ProblemReporter {
  private waiting: PageProblem[] = [];
  private readonly known = new Set<string>();
  private sending = false;

  constructor(
    private readonly send: (problem: PageProblem) => Promise<boolean>,
    private readonly where: () => string,
  ) {}

  report(error: unknown, note?: string): void {
    const isError = error instanceof Error;
    const message = (isError ? `${error.name}: ${error.message}` : String(error)).slice(0, 2000);
    // The same fault in a loop is told once per page load and place.
    const key = `${this.where()} ${message}`;
    if (HARMLESS.test(message) || this.known.has(key) || this.known.size >= MAX_PER_LOAD) return;
    this.known.add(key);
    const detail = [isError ? error.stack : undefined, note].filter(Boolean).join('\n');
    this.waiting = [
      ...this.waiting,
      {
        message: message || 'Unknown problem',
        where: this.where().slice(0, 200),
        ...(detail === '' ? {} : { detail: detail.slice(0, 8000) }),
      },
    ].slice(-MAX_WAITING);
    void this.flush();
  }

  async flush(): Promise<void> {
    if (this.sending) return;
    this.sending = true;
    try {
      for (let next = this.waiting[0]; next; next = this.waiting[0]) {
        if (!(await this.send(next))) return;
        this.waiting = this.waiting.filter((problem) => problem !== next);
      }
    } finally {
      this.sending = false;
    }
  }
}
