import { appendFileSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { clean } from './clean';
import type { SystemLog } from '../logs/system-log';

export interface LoggedProblem {
  at: string;
  source: 'server' | 'page';
  message: string;
  detail: string | null;
  where: string | null;
}

/** When the file is this large it becomes the old one, and the one before that is gone. */
const MAX_BYTES = 1024 * 1024;

/**
 * Problems of the server and the page, one per line, in the data folder. A file
 * and not a table, because it must also work when the database does not.
 */
export class ProblemLog {
  readonly path: string;

  constructor(
    dataDir: string,
    private readonly clock: () => Date = () => new Date(),
    /** The system log gets every problem too, in its timeline. */
    private readonly mirror: ((problem: LoggedProblem) => void) | null = null,
  ) {
    this.path = join(dataDir, 'logs', 'problems.jsonl');
  }

  /** Never throws: a problem with writing problems must not become one more. */
  add(
    source: LoggedProblem['source'],
    problem: { message: string; detail?: string | undefined; where?: string | undefined },
  ): void {
    const entry: LoggedProblem = {
      at: this.clock().toISOString(),
      source,
      message: clean(problem.message, 1000),
      detail: problem.detail === undefined ? null : clean(problem.detail, 6000),
      where: problem.where === undefined ? null : clean(problem.where, 200),
    };
    this.mirror?.(entry);
    try {
      mkdirSync(join(this.path, '..'), { recursive: true, mode: 0o700 });
      this.rotate();
      appendFileSync(this.path, `${JSON.stringify(entry)}\n`, { mode: 0o600 });
    } catch {
      // The console is all that is left.
      console.error(entry.message);
    }
  }

  addError(error: unknown, where?: string): void {
    const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    const detail = error instanceof Error ? error.stack : undefined;
    this.add('server', { message, detail, where });
  }

  /** Everything that is kept, oldest first. A damaged line is left out. */
  read(): LoggedProblem[] {
    return [`${this.path}.old`, this.path].flatMap((file) => {
      let text: string;
      try {
        text = readFileSync(file, 'utf8');
      } catch {
        return [];
      }
      return text.split('\n').flatMap((line) => {
        try {
          return line === '' ? [] : [JSON.parse(line) as LoggedProblem];
        } catch {
          return [];
        }
      });
    });
  }

  private rotate(): void {
    const size = statSync(this.path, { throwIfNoEntry: false })?.size ?? 0;
    if (size > MAX_BYTES) renameSync(this.path, `${this.path}.old`);
  }
}

/** Hands a problem to the system log as an error of its source. */
export function toSystemLog(log: SystemLog): (problem: LoggedProblem) => void {
  return ({ at, source, message, detail, where }) =>
    log.write({
      at,
      level: 'error',
      source,
      area: source === 'page' ? 'problem' : (where ?? 'problem'),
      message,
      ...(detail === null && where === null ? {} : { data: { where, detail } }),
    });
}
