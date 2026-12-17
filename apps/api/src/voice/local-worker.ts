import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';

/*
 * A local program that stays running, because loading its model takes much longer than
 * one answer. It starts with the first request, answers one request at a time, and is
 * ended after a break so that it does not keep the graphics card's memory.
 *
 * It reads one JSON request per line and writes one JSON answer per line. The first
 * line it writes is {"ready": true}. {"error": "<kind>"} means that it failed.
 */

export interface LocalWorkerOptions {
  name: string;
  command: string;
  args: string[];
  env: NodeJS.ProcessEnv;
  startTimeoutMs?: number;
  answerTimeoutMs?: number;
  /** Ended after this long without a request. */
  idleMs?: number;
  /** Where its start, its answers and its failures are written down. */
  log?: WorkerLog | null;
}

export type WorkerLog = (
  level: 'debug' | 'info' | 'warn',
  message: string,
  more?: { ms?: number; data?: Record<string, unknown> },
) => void;

/** The last lines a program wrote about itself, kept for when it fails. */
const STDERR_LINES = 30;

type Answer = Record<string, unknown>;

interface Running {
  child: ChildProcessWithoutNullStreams;
  ready: Promise<void>;
  /** The one who waits for the next line. */
  waiting: { resolve: (answer: Answer) => void; reject: (error: Error) => void } | null;
  stderr: string[];
  startedAt: number;
}

const REASONS: Record<string, string> = {
  NoGraphicsCard: 'it needs an NVIDIA graphics card, and none answered',
  OutOfMemoryError: 'the graphics card has not enough free memory',
  ModuleNotFoundError: 'its program is not installed completely',
  FileNotFoundError: 'a file of its model is missing',
};

export class LocalWorker {
  private running: Running | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private idle: NodeJS.Timeout | undefined;
  private open = 0;

  constructor(private readonly options: LocalWorkerOptions) {}

  /** Loads the program ahead of the first request. */
  prepare(): Promise<void> {
    return this.inTurn(() => this.start().then(() => undefined));
  }

  /** The answer to one request. A request that was called off in the queue is never sent. */
  ask(request: object, signal?: AbortSignal): Promise<Answer> {
    return this.inTurn(async () => {
      signal?.throwIfAborted();
      const running = await this.start();
      // Called off while the program was loading.
      signal?.throwIfAborted();
      const { answerTimeoutMs = 60_000 } = this.options;
      const asked = performance.now();
      const answer = this.nextLine(running, answerTimeoutMs);
      running.child.stdin.write(`${JSON.stringify(request)}\n`);
      const result = await answer;
      this.log('debug', 'answered', { ms: performance.now() - asked });
      return result;
    });
  }

  stop(): void {
    clearTimeout(this.idle);
    if (this.running) this.log('info', 'ended to free the memory it held');
    this.end(new Error(`${this.options.name} was ended`));
  }

  private log(
    level: Parameters<WorkerLog>[0],
    what: string,
    more?: Parameters<WorkerLog>[2],
  ): void {
    this.options.log?.(level, `${this.options.name} ${what}`, more);
  }

  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    this.open += 1;
    clearTimeout(this.idle);
    const result = this.queue.then(work).finally(() => {
      this.open -= 1;
      if (this.open === 0 && this.running) {
        this.idle = setTimeout(() => this.stop(), this.options.idleMs ?? 600_000);
        this.idle.unref();
      }
    });
    this.queue = result.catch(() => undefined);
    return result;
  }

  private async start(): Promise<Running> {
    if (!this.running) {
      const { command, args, env, startTimeoutMs = 120_000 } = this.options;
      const child = spawn(command, args, { env, stdio: 'pipe' });
      const running: Running = {
        child,
        ready: Promise.resolve(),
        waiting: null,
        stderr: [],
        startedAt: performance.now(),
      };
      this.running = running;
      this.log('info', 'starting');
      // What it writes about itself can contain the spoken text, so only its last lines are
      // kept, in memory, and written down only when it fails.
      createInterface({ input: child.stderr }).on('line', (line) => {
        running.stderr.push(line.slice(0, 300));
        if (running.stderr.length > STDERR_LINES) running.stderr.shift();
      });
      // Writing to a program that just ended; its end is reported below.
      child.stdin.on('error', () => undefined);
      createInterface({ input: child.stdout }).on('line', (line) => this.receive(running, line));
      child.on('error', (error: NodeJS.ErrnoException) =>
        this.lost(running, error.code === 'ENOENT' ? 'its program was not found' : 'cannot start'),
      );
      child.on('exit', (code) => this.lost(running, `it ended by itself (${code ?? 'killed'})`));
      running.ready = this.nextLine(running, startTimeoutMs).then(() => {
        this.log('info', 'ready', { ms: performance.now() - running.startedAt });
      });
    }
    const running = this.running;
    await running.ready;
    return running;
  }

  private nextLine(running: Running, timeoutMs: number): Promise<Answer> {
    return new Promise<Answer>((resolve, reject) => {
      const timer = setTimeout(() => this.lost(running, 'it did not answer in time'), timeoutMs);
      const settled = (): void => {
        clearTimeout(timer);
        running.waiting = null;
      };
      running.waiting = {
        resolve: (answer) => {
          settled();
          resolve(answer);
        },
        reject: (error) => {
          settled();
          reject(error);
        },
      };
    });
  }

  private receive(running: Running, line: string): void {
    let answer: Answer;
    try {
      answer = JSON.parse(line) as Answer;
    } catch {
      this.lost(running, 'it gave an answer that cannot be read');
      return;
    }
    const kind = answer['error'];
    if (typeof kind === 'string') {
      // A clean start is safer than going on after a failure on the graphics card.
      this.lost(running, REASONS[kind] ?? `it reported ${kind}`);
      return;
    }
    running.waiting?.resolve(answer);
  }

  private lost(running: Running, reason: string): void {
    if (this.running !== running) return;
    this.log('warn', `failed: ${reason}`, {
      ms: performance.now() - running.startedAt,
      data: { lastLines: running.stderr.slice(-STDERR_LINES) },
    });
    this.end(new Error(`${this.options.name}: ${reason}`));
  }

  private end(error: Error): void {
    const running = this.running;
    if (!running) return;
    this.running = null;
    running.child.kill();
    running.waiting?.reject(error);
  }
}
