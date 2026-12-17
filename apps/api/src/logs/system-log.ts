import { appendFileSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { LogEntry, LogLevel, LogQuery, LogSource, LogPage } from '@alter-ego/shared';
import { levelAtLeast } from '@alter-ego/shared';
import { clean } from '../problems/clean';

export interface SystemLogOptions {
  /** The data folder of the app; the log lies in `logs/system` there. */
  dataDir: string;
  /** Where the window writes its own log, read together with this one. */
  windowDir?: string | null;
  clock?: () => Date;
  /** After this much in one day, only warnings and errors are written until the next day. */
  maxDayBytes?: number;
  keepDays?: number;
}

/** What one call writes; the time and the cleaning are added. */
export type LogInput = Omit<LogEntry, 'at'>;

const DATA_CHARS = 4000;
const MESSAGE_CHARS = 2000;
const DAY_FILE = /^(\d{4}-\d{2}-\d{2})\.jsonl$/;

/** Where the window keeps its log, unless told otherwise. */
export function defaultWindowLogDir(env: NodeJS.ProcessEnv = process.env): string {
  const own =
    env['ALTER_EGO_WINDOW_DIR'] ??
    join(env['XDG_CONFIG_HOME'] ?? join(homedir(), '.config'), 'alter-ego-window');
  return join(own, 'logs');
}

/** The day of the owner's clock, so that one file is one of their days. */
export function dayOf(date: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * One file per day, one entry per line, readable by the owner only. A file and not a table:
 * it must also work when the database does not. Writing never throws.
 */
export class SystemLog {
  readonly dir: string;
  private readonly windowDir: string | null;
  private readonly clock: () => Date;
  private readonly maxDayBytes: number;
  private readonly keepDays: number;
  private day = '';
  private written = 0;
  private full = false;

  constructor(options: SystemLogOptions) {
    this.dir = join(options.dataDir, 'logs', 'system');
    this.windowDir = options.windowDir ?? null;
    this.clock = options.clock ?? (() => new Date());
    this.maxDayBytes = options.maxDayBytes ?? 50 * 1024 * 1024;
    this.keepDays = options.keepDays ?? 14;
  }

  debug(source: LogSource, area: string, message: string, more: Partial<LogInput> = {}): void {
    this.write({ ...more, level: 'debug', source, area, message });
  }

  info(source: LogSource, area: string, message: string, more: Partial<LogInput> = {}): void {
    this.write({ ...more, level: 'info', source, area, message });
  }

  warn(source: LogSource, area: string, message: string, more: Partial<LogInput> = {}): void {
    this.write({ ...more, level: 'warn', source, area, message });
  }

  error(source: LogSource, area: string, message: string, more: Partial<LogInput> = {}): void {
    this.write({ ...more, level: 'error', source, area, message });
  }

  write(input: LogInput & { at?: string }): void {
    try {
      const now = this.clock();
      this.turnDay(now);
      if (this.full && !levelAtLeast(input.level, 'warn')) return;
      let line = `${JSON.stringify(cleanEntry({ ...input, at: input.at ?? now.toISOString() }))}\n`;
      if (!this.full && this.written + line.length > this.maxDayBytes) {
        this.full = true;
        line += `${JSON.stringify({
          at: now.toISOString(),
          level: 'warn',
          source: 'server',
          area: 'log',
          message:
            'The log is full for today. Until midnight only warnings and errors are written.',
        } satisfies LogEntry)}\n`;
        if (!levelAtLeast(input.level, 'warn')) line = line.slice(line.indexOf('\n') + 1);
      }
      appendFileSync(join(this.dir, `${this.day}.jsonl`), line, { mode: 0o600 });
      this.written += Buffer.byteLength(line);
    } catch {
      // A log that cannot be written must not break what it describes.
    }
  }

  /** Newest first, from this log and the window's. A damaged line is left out. */
  read(query: LogQuery): LogPage {
    const words = (query.q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    const sources = query.source && query.source.length > 0 ? new Set(query.source) : null;
    const matches = (entry: LogEntry): boolean =>
      levelAtLeast(entry.level, query.level) &&
      (sources === null || sources.has(entry.source)) &&
      (query.since === undefined || entry.at > query.since) &&
      (query.before === undefined || entry.at < query.before) &&
      (query.task === undefined || entry.task === query.task) &&
      (words.length === 0 || words.every((w) => JSON.stringify(entry).toLowerCase().includes(w)));

    const firstDay = query.since === undefined ? '' : dayOf(new Date(query.since));
    const lastDay = query.before === undefined ? '9' : dayOf(new Date(query.before));
    const days = [...new Set([...this.days(this.dir), ...this.days(this.windowDir)])]
      .filter((day) => day >= firstDay && day <= lastDay)
      .sort()
      .reverse();

    const found: LogEntry[] = [];
    for (const day of days) {
      const ofDay = [this.dir, this.windowDir]
        .flatMap((dir) => (dir === null ? [] : readDay(join(dir, `${day}.jsonl`))))
        .filter(matches)
        // Written in the same millisecond: the later line is the newer one.
        .reverse()
        .sort((a, b) => b.at.localeCompare(a.at));
      found.push(...ofDay);
      if (found.length > query.limit) break;
    }
    return { entries: found.slice(0, query.limit), more: found.length > query.limit };
  }

  private turnDay(now: Date): void {
    const day = dayOf(now);
    if (day === this.day) return;
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    this.day = day;
    this.written = statSync(join(this.dir, `${day}.jsonl`), { throwIfNoEntry: false })?.size ?? 0;
    this.full = this.written >= this.maxDayBytes;
    this.removeOld(now);
  }

  private removeOld(now: Date): void {
    const oldest = dayOf(new Date(now.getTime() - this.keepDays * 86_400_000));
    for (const day of this.days(this.dir)) {
      if (day < oldest) rmSync(join(this.dir, `${day}.jsonl`), { force: true });
    }
  }

  private days(dir: string | null): string[] {
    if (dir === null) return [];
    try {
      return readdirSync(dir).flatMap((name) => DAY_FILE.exec(name)?.[1] ?? []);
    } catch {
      return [];
    }
  }
}

function readDay(path: string): LogEntry[] {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return [];
  }
  return text.split('\n').flatMap((line) => {
    if (line === '') return [];
    try {
      const entry = JSON.parse(line) as LogEntry;
      return typeof entry.at === 'string' && typeof entry.level === 'string' ? [entry] : [];
    } catch {
      return [];
    }
  });
}

/** Takes out what must not be kept (see `clean`) and keeps each entry small. */
export function cleanEntry(entry: LogEntry): LogEntry {
  const out: LogEntry = {
    at: entry.at,
    level: entry.level,
    source: entry.source,
    area: clean(entry.area, 60),
    message: clean(entry.message, MESSAGE_CHARS),
  };
  if (entry.ms !== undefined) out.ms = Math.round(entry.ms);
  if (entry.request !== undefined) out.request = entry.request.slice(0, 40);
  if (entry.task !== undefined) out.task = entry.task.slice(0, 80);
  if (entry.data !== undefined) out.data = cleanData(entry.data);
  return out;
}

function cleanData(data: Record<string, unknown>): Record<string, unknown> {
  let json: string;
  try {
    json = JSON.stringify(data, (_key, value: unknown) =>
      typeof value === 'string' ? clean(value, 1000) : value,
    );
  } catch {
    return { unreadable: true };
  }
  return json.length <= DATA_CHARS
    ? (JSON.parse(json) as Record<string, unknown>)
    : { cut: `${json.slice(0, DATA_CHARS)}…` };
}

export type { LogLevel };
